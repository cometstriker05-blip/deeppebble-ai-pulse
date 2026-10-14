import { describe, expect, it } from 'vitest';
import { runPipeline, MAX_ATTEMPTS } from '../src/ingest/pipeline.js';
import { MockAnalyzer, QuotaExceededError, type Analyzer } from '../src/ingest/analyzer.js';
import { MemoryStore } from '../src/store/memory.js';
import { fakeFetch, rss, source } from './helpers.js';

const src = source({ id: 'feed' });
const feed = rss([
  { title: 'OpenAI launches new reasoning model', link: 'https://openai.com/a' },
  { title: 'Gemini gets better at long video understanding', link: 'https://google.com/b' },
  { title: 'Hugging Face releases open robotics dataset', link: 'https://hf.co/c' },
]);

function opts(store: MemoryStore, analyzer: Analyzer, extra: Record<string, unknown> = {}) {
  return {
    store, analyzer, sources: [src], trigger: 'cli' as const, maxAnalyses: 10, minRelevance: 60, maxAgeHours: 48,
    concurrency: 2, fetchFn: fakeFetch({ [src.url]: feed }) as never, ...extra,
  };
}

describe('pipeline', () => {
  it('saves signals and never re-analyses processed articles', async () => {
    const store = new MemoryStore();
    let calls = 0;
    const analyzer: Analyzer = { name: 'count', analyze: (a) => { calls++; return new MockAnalyzer().analyze(a); } };

    const first = await runPipeline(opts(store, analyzer));
    expect(first.started && first.stats.saved).toBe(3);
    expect(calls).toBe(3);

    const second = await runPipeline(opts(store, analyzer));
    expect(second.started && second.stats.alreadyProcessed).toBe(3);
    expect(calls).toBe(3);
    expect((await store.listRuns(5)).map((r) => r.status)).toEqual(['succeeded', 'succeeded']);
  });

  it('records low-relevance rejections so they are not re-sent', async () => {
    const store = new MemoryStore();
    let calls = 0;
    const analyzer: Analyzer = {
      name: 'low',
      analyze: async (a) => { calls++; return { ...(await new MockAnalyzer().analyze(a)), relevanceScore: 10 }; },
    };
    const r = await runPipeline(opts(store, analyzer));
    expect(r.started && r.stats.rejectedByRelevance).toBe(3);
    await runPipeline(opts(store, analyzer));
    expect(calls).toBe(3);
    expect((await store.listSignals({ limit: 10 })).total).toBe(0);
  });

  it('retries failed analyses on later runs up to MAX_ATTEMPTS', async () => {
    const store = new MemoryStore();
    let calls = 0;
    const analyzer: Analyzer = { name: 'broken', analyze: async () => { calls++; throw new Error('boom'); } };
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) await runPipeline(opts(store, analyzer));
    expect(calls).toBe(3 * MAX_ATTEMPTS);
    const statuses = (await store.listRuns(10)).map((r) => r.status).reverse();
    // runs with failures are "partial"; once attempts are exhausted there's nothing left to do
    expect(statuses).toEqual([...Array(MAX_ATTEMPTS).fill('partial'), 'succeeded', 'succeeded']);
  });

  it('stops on quota exhaustion and leaves the rest for the next run', async () => {
    const store = new MemoryStore();
    const analyzer: Analyzer = { name: 'quota', analyze: async () => { throw new QuotaExceededError('429'); } };
    const r = await runPipeline(opts(store, analyzer, { concurrency: 1 }));
    expect(r.started && r.stats.quotaExhausted).toBe(true);
    expect((await store.getProcessed([])).size).toBe(0);
    const again = await runPipeline(opts(store, new MockAnalyzer()));
    expect(again.started && again.stats.saved).toBe(3);
  });

  it('drops same-story posts whose model-written headlines match', async () => {
    const store = new MemoryStore();
    const analyzer: Analyzer = {
      name: 'same-headline',
      analyze: async (a) => ({ ...(await new MockAnalyzer().analyze(a)), company: 'google', headline: 'Google DeepMind Introduces Gemini 4 Argon Model' }),
    };
    const r = await runPipeline(opts(store, analyzer, { concurrency: 3 }));
    expect(r.started && r.stats).toMatchObject({ saved: 1, duplicates: 2 });
  });

  it('drops stories the model flags as the same event as a recent signal', async () => {
    const store = new MemoryStore();
    const seen: string[][] = [];
    const analyzer: Analyzer = {
      name: 'flags-dupes',
      analyze: async (a, ctx) => {
        seen.push(ctx?.recentHeadlines ?? []);
        const base = await new MockAnalyzer().analyze(a);
        return { ...base, duplicateOf: ctx?.recentHeadlines?.length ? 1 : 0 };
      },
    };
    const r = await runPipeline(opts(store, analyzer, { concurrency: 1 }));
    expect(r.started && r.stats).toMatchObject({ saved: 1, duplicates: 2 });
    expect(seen[0]).toEqual([]);
    expect(seen[1]).toHaveLength(1);
  });

  it('respects the per-run cap', async () => {
    const store = new MemoryStore();
    const r = await runPipeline(opts(store, new MockAnalyzer(), { maxAnalyses: 1 }));
    expect(r.started && r.stats).toMatchObject({ analyzed: 1, deferredByCap: 2 });
  });

  it('refuses to start while another run holds the lock', async () => {
    const store = new MemoryStore();
    await store.startRun('cli', 45);
    const r = await runPipeline(opts(store, new MockAnalyzer()));
    expect(r).toEqual({ started: false, reason: 'already-running' });
  });
});
