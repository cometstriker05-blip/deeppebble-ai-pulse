/**
 * PostgresStore against a real Postgres engine (PGlite = Postgres compiled to
 * WASM, served over the wire protocol so the normal `pg` driver connects to it).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PostgresStore } from '../src/store/postgres.js';
import { runPipeline } from '../src/ingest/pipeline.js';
import { MockAnalyzer } from '../src/ingest/analyzer.js';
import type { NewSignal } from '../src/domain.js';
import { fakeFetch, rss, source } from './helpers.js';

let db: PGlite;
let server: PGLiteSocketServer;
let store: PostgresStore;

beforeAll(async () => {
  db = await PGlite.create();
  const port = 15432 + Math.floor(Math.random() * 1000);
  server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 10 });
  await server.start();
  store = new PostgresStore(`postgresql://postgres:postgres@127.0.0.1:${port}/postgres`);
}, 60_000);

afterAll(async () => {
  await store?.close();
  await server?.stop();
  await db?.close();
});

const signal = (over: Partial<NewSignal> & { articleKey: string }): NewSignal => ({
  originalTitle: 'Original',
  headline: 'Headline',
  summary: 'A summary that is long enough.',
  whyItMatters: 'Because.',
  take: 'A take.',
  company: 'openai',
  category: 'Models',
  impactScore: 60,
  relevanceScore: 90,
  importance: 'medium',
  trend: 'stable',
  audiences: ['Developers'],
  sourceId: 'src',
  sourceName: 'Source',
  sourceUrl: 'https://example.com/a',
  publishedAt: new Date().toISOString(),
  isMajor: false,
  ...over,
});

describe('PostgresStore (real Postgres via PGlite)', () => {
  it('applies the schema idempotently', async () => {
    await store.ensureSchema(true);
    await store.ensureSchema(true);
    await store.ping();
  });

  it('inserts, dedupes on article key, filters, searches and sorts', async () => {
    const a = await store.insertSignal(signal({ articleKey: 'k1', headline: 'Gemini 4 launches', impactScore: 80, company: 'google', audiences: ['Developers', 'Investors'] }));
    expect(a).toMatchObject({ headline: 'Gemini 4 launches', audiences: ['Developers', 'Investors'], isHidden: false });
    expect(await store.insertSignal(signal({ articleKey: 'k1' }))).toBeNull();
    await store.insertSignal(signal({ articleKey: 'k2', headline: 'Minor 50%_update', impactScore: 30 }));
    await store.insertSignal(signal({ articleKey: 'k3', headline: 'Old news', publishedAt: new Date(Date.now() - 5 * 86_400_000).toISOString() }));

    expect((await store.listSignals({ limit: 10 })).total).toBe(3);
    expect((await store.listSignals({ limit: 10, sinceHours: 24 })).total).toBe(2);
    expect((await store.listSignals({ limit: 10, minImpact: 45 })).items.map((s) => s.articleKey).sort()).toEqual(['k1', 'k3']);
    expect((await store.listSignals({ limit: 10, company: 'google' })).items.map((s) => s.articleKey)).toEqual(['k1']);
    expect((await store.listSignals({ limit: 10, search: '50%_' })).items.map((s) => s.articleKey)).toEqual(['k2']);
    // LIKE wildcards are escaped: '_' matches only a literal underscore, not every row
    expect((await store.listSignals({ limit: 10, search: '_' })).items.map((s) => s.articleKey)).toEqual(['k2']);
    expect((await store.listSignals({ limit: 10, sort: 'impact' })).items[0]!.articleKey).toBe('k1');

    const page2 = await store.listSignals({ limit: 2, offset: 2 });
    expect(page2).toMatchObject({ total: 3 });
    expect(page2.items).toHaveLength(1);
    expect((await store.listSignals({ limit: 2, offset: 10 })).total).toBe(3);
  });

  it('pins, hides, edits and deletes', async () => {
    const low = (await store.listSignals({ limit: 10, search: 'Minor' })).items[0]!;
    const pinned = await store.updateSignal(low.id, { isPinned: true });
    expect(pinned).toMatchObject({ isPinned: true, editedByAdmin: false });
    // pinned signals survive the public impact threshold and sort first
    expect((await store.listSignals({ limit: 10, minImpact: 45 })).items[0]!.id).toBe(low.id);

    const edited = await store.updateSignal(low.id, { headline: 'Edited', isHidden: true });
    expect(edited).toMatchObject({ headline: 'Edited', isHidden: true, editedByAdmin: true });
    expect(Date.parse(edited!.updatedAt)).toBeGreaterThanOrEqual(Date.parse(low.updatedAt));
    expect((await store.listSignals({ limit: 10 })).items.some((s) => s.id === low.id)).toBe(false);
    expect((await store.listSignals({ limit: 10, onlyHidden: true })).items.map((s) => s.id)).toEqual([low.id]);

    expect(await store.getSignal('not-a-uuid')).toBeNull();
    expect(await store.updateSignal('not-a-uuid', { isPinned: true })).toBeNull();
    expect(await store.deleteSignal(low.id)).toBe(true);
    expect(await store.deleteSignal(low.id)).toBe(false);
  });

  it('upserts, reads and prunes the processed-article ledger', async () => {
    const row = { articleKey: 'p1', url: 'https://x/1', title: 'T', sourceId: 's', status: 'failed' as const, attempts: 1, lastError: 'boom', signalId: null, relevanceScore: null };
    await store.upsertProcessed([row, { ...row, articleKey: 'p2', status: 'rejected', relevanceScore: 12, lastError: null }]);
    await store.upsertProcessed([{ ...row, attempts: 2 }]);
    const got = await store.getProcessed(['p1', 'p2', 'nope']);
    expect(got.get('p1')).toMatchObject({ status: 'failed', attempts: 2, lastError: 'boom' });
    expect(got.get('p2')).toMatchObject({ status: 'rejected', relevanceScore: 12 });
    expect(got.has('nope')).toBe(false);
    expect((await store.getProcessed([])).size).toBe(0);
    expect(await store.pruneProcessed(30)).toBe(0);
  });

  it('enforces a single running pipeline and records results', async () => {
    const run = await store.startRun('cli', 45);
    expect(run).toMatchObject({ status: 'running', trigger: 'cli' });
    expect(await store.startRun('http', 45)).toBeNull();
    await store.finishRun(run!.id, 'succeeded', { saved: 3 });
    const [latest] = await store.listRuns(1);
    expect(latest).toMatchObject({ id: run!.id, status: 'succeeded', stats: { saved: 3 } });
    expect(latest!.finishedAt).not.toBeNull();
  });

  it('heals itself when the tables are dropped behind its back', async () => {
    await db.exec('drop table ai_pulse_processed_articles; drop table ai_pulse_signals; drop table ai_pulse_runs;');
    expect((await store.listSignals({ limit: 5 })).total).toBe(0); // recreated on the fly
    await store.ping();
  });

  it('runs the full pipeline end to end', async () => {
    const src = source({ id: 'feed' });
    const feed = rss([
      { title: 'OpenAI launches new reasoning model', link: 'https://openai.com/a' },
      { title: 'Gemini gets better at long video understanding', link: 'https://google.com/b' },
    ]);
    const opts = {
      store, analyzer: new MockAnalyzer(), sources: [src], trigger: 'cli' as const, maxAnalyses: 10, minRelevance: 60,
      maxAgeHours: 48, concurrency: 2, fetchFn: fakeFetch({ [src.url]: feed }) as never,
    };
    const first = await runPipeline(opts);
    expect(first.started && first.stats.saved).toBe(2);
    const second = await runPipeline(opts);
    expect(second.started && second.stats.alreadyProcessed).toBe(2);
    expect((await store.listRuns(5)).map((r) => r.status)).toEqual(['succeeded', 'succeeded']);
  });
});
