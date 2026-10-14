/**
 * The news pipeline:
 *   lock → fetch → keyword filter → skip already-processed → de-duplicate
 *   (incl. against recently stored stories) → cap → analyse (concurrent) → relevance gate → save
 *
 * Every article that reaches a decision is recorded in processed_articles, so it
 * is never sent to the model twice. Failed analyses are retried on later runs
 * (up to MAX_ATTEMPTS).
 */

import type { NewsSource } from '../sources.js';
import type { Store } from '../store/types.js';
import type { ProcessedArticle, RunStatus, RunTrigger } from '../store/types.js';
import type { RawArticle } from './article.js';
import { fetchAllSources, type FetchFn, type SourceResult } from './fetcher.js';
import { keywordFilter } from './filter.js';
import { deduplicate, isDuplicateStory, type StoryRef } from './dedup.js';
import { QuotaExceededError, type Analyzer } from './analyzer.js';
import { log } from '../logger.js';

export const MAX_ATTEMPTS = 3;
const RUN_STALE_MINUTES = 45;
const DEDUP_LOOKBACK_HOURS = 96;
const PROCESSED_RETENTION_DAYS = 30;
const RECENT_HEADLINES_FOR_MODEL = 60;

export interface PipelineOptions {
  store: Store;
  analyzer: Analyzer;
  sources: NewsSource[];
  trigger: RunTrigger;
  maxAnalyses: number;
  minRelevance: number;
  maxAgeHours: number;
  concurrency: number;
  fetchFn?: FetchFn;
}

export interface PipelineStats {
  analyzer: string;
  sourcesChecked: number;
  sourcesFailed: number;
  sourceResults: SourceResult[];
  articlesFetched: number;
  afterKeywordFilter: number;
  alreadyProcessed: number;
  duplicates: number;
  deferredByCap: number;
  analyzed: number;
  analysisFailed: number;
  rejectedByRelevance: number;
  saved: number;
  quotaExhausted: boolean;
  durationMs: number;
}

export type PipelineOutcome =
  | { started: false; reason: 'already-running' }
  | { started: true; runId: string; status: RunStatus; stats: PipelineStats };

/** Run fn over items with at most `limit` in flight. Stops scheduling when shouldStop() is true. */
async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>, shouldStop: () => boolean) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !shouldStop()) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

function record(a: RawArticle, status: ProcessedArticle['status'], prev: ProcessedArticle | undefined, extra: Partial<ProcessedArticle> = {}): ProcessedArticle {
  return {
    articleKey: a.key,
    url: a.url,
    title: a.title,
    sourceId: a.sourceId,
    status,
    attempts: (prev?.attempts ?? 0) + (status === 'duplicate' ? 0 : 1),
    lastError: null,
    signalId: null,
    relevanceScore: null,
    ...extra,
  };
}

export async function runPipeline(opts: PipelineOptions): Promise<PipelineOutcome> {
  const { store, analyzer } = opts;
  const t0 = Date.now();

  const run = await store.startRun(opts.trigger, RUN_STALE_MINUTES);
  if (!run) {
    log.info('pipeline skipped: another run is in progress', { trigger: opts.trigger });
    return { started: false, reason: 'already-running' };
  }
  log.info('pipeline started', { runId: run.id, trigger: opts.trigger, analyzer: analyzer.name });

  const stats: PipelineStats = {
    analyzer: analyzer.name,
    sourcesChecked: opts.sources.length,
    sourcesFailed: 0,
    sourceResults: [],
    articlesFetched: 0,
    afterKeywordFilter: 0,
    alreadyProcessed: 0,
    duplicates: 0,
    deferredByCap: 0,
    analyzed: 0,
    analysisFailed: 0,
    rejectedByRelevance: 0,
    saved: 0,
    quotaExhausted: false,
    durationMs: 0,
  };
  const pending: ProcessedArticle[] = [];

  try {
    // 1. Fetch
    const fetched = await fetchAllSources(opts.sources, { maxAgeHours: opts.maxAgeHours, fetchFn: opts.fetchFn });
    stats.sourceResults = fetched.sources;
    stats.sourcesFailed = fetched.sources.filter((s) => !s.ok).length;
    stats.articlesFetched = fetched.articles.length;

    // 2. Keyword filter (general-purpose feeds only)
    const aiFocused = new Set(opts.sources.filter((s) => s.aiFocused).map((s) => s.id));
    const relevant = keywordFilter(fetched.articles, aiFocused);
    stats.afterKeywordFilter = relevant.length;

    // 3. Skip anything already decided
    const known = await store.getProcessed([...new Set(relevant.map((a) => a.key))]);
    const fresh = relevant.filter((a) => {
      const p = known.get(a.key);
      return !p || (p.status === 'failed' && p.attempts < MAX_ATTEMPTS);
    });
    stats.alreadyProcessed = relevant.length - fresh.length;

    // 4. De-duplicate within the batch and against recently stored stories
    const recent = await store.recentStories(DEDUP_LOOKBACK_HOURS);
    const { kept, duplicates } = deduplicate(
      fresh,
      recent.map((r) => ({ titles: [r.originalTitle, r.headline], company: r.company, publishedAt: new Date(r.publishedAt) }))
    );
    stats.duplicates = duplicates.length;
    for (const d of duplicates) pending.push(record(d, 'duplicate', known.get(d.key)));

    // 5. Cap analyses per run: official sources first, then newest
    const queue = kept
      .sort((a, b) => a.priority - b.priority || b.publishedAt.getTime() - a.publishedAt.getTime())
      .slice(0, opts.maxAnalyses);
    stats.deferredByCap = kept.length - queue.length;

    // 6. Analyse + save. Model-written headlines normalise wording, so a second
    //    dedup pass on them catches same-story posts the raw titles missed.
    const savedStories: StoryRef[] = recent.map((r) => ({
      titles: [r.headline], company: r.company, publishedAt: new Date(r.publishedAt),
    }));
    await mapLimit(
      queue,
      opts.concurrency,
      async (a) => {
        const prev = known.get(a.key);
        try {
          // Most recent first, capped to keep the prompt small
          const recentHeadlines = savedStories.slice(-RECENT_HEADLINES_FOR_MODEL).reverse().map((s) => s.titles[0]!);
          const { duplicateOf, ...analysis } = await analyzer.analyze(a, { recentHeadlines });
          stats.analyzed++;
          if (analysis.relevanceScore < opts.minRelevance) {
            stats.rejectedByRelevance++;
            pending.push(record(a, 'rejected', prev, { relevanceScore: analysis.relevanceScore }));
            return;
          }
          const story: StoryRef = { titles: [analysis.headline], company: analysis.company, publishedAt: a.publishedAt };
          if (duplicateOf > 0 || isDuplicateStory(story, savedStories)) {
            stats.duplicates++;
            pending.push(record(a, 'duplicate', prev, { relevanceScore: analysis.relevanceScore }));
            log.info('duplicate story after analysis', {
              headline: analysis.headline,
              of: duplicateOf > 0 ? recentHeadlines[duplicateOf - 1] : 'headline match',
            });
            return;
          }
          savedStories.push(story); // claim synchronously, before awaiting the insert
          const saved = await store.insertSignal({
            articleKey: a.key,
            originalTitle: a.title,
            sourceId: a.sourceId,
            sourceName: a.sourceName,
            sourceUrl: a.url,
            publishedAt: a.publishedAt.toISOString(),
            ...analysis,
          });
          if (saved) {
            stats.saved++;
            pending.push(record(a, 'saved', prev, { signalId: saved.id, relevanceScore: analysis.relevanceScore }));
            log.info('signal saved', { headline: saved.headline, company: saved.company, impact: saved.impactScore });
          } else {
            pending.push(record(a, 'duplicate', prev));
          }
        } catch (err) {
          if (err instanceof QuotaExceededError) {
            stats.quotaExhausted = true; // leave unrecorded; retried next run
            log.warn('model quota exhausted; stopping analysis for this run', {}, err);
            return;
          }
          stats.analysisFailed++;
          const msg = err instanceof Error ? err.message : String(err);
          pending.push(record(a, 'failed', prev, { lastError: msg }));
          log.warn('analysis failed', { title: a.title.slice(0, 80) }, err);
        }
      },
      () => stats.quotaExhausted
    );

    await store.upsertProcessed(pending);
    pending.length = 0;
    await store.pruneProcessed(PROCESSED_RETENTION_DAYS).catch((e) => log.warn('prune failed', {}, e));

    stats.durationMs = Date.now() - t0;
    const status: RunStatus =
      stats.quotaExhausted || stats.analysisFailed > 0 || stats.sourcesFailed > 0 ? 'partial' : 'succeeded';
    await store.finishRun(run.id, status, { ...stats });
    log.info('pipeline finished', { runId: run.id, status, saved: stats.saved, analyzed: stats.analyzed, ms: stats.durationMs });
    return { started: true, runId: run.id, status, stats };
  } catch (err) {
    stats.durationMs = Date.now() - t0;
    const msg = err instanceof Error ? err.message : String(err);
    log.error('pipeline failed', err, { runId: run.id });
    await store.upsertProcessed(pending).catch(() => {});
    await store.finishRun(run.id, 'failed', { ...stats }, msg).catch((e) => log.error('could not record run failure', e));
    return { started: true, runId: run.id, status: 'failed', stats };
  }
}
