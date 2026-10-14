/**
 * Wires config → store → analyzer → pipeline runner. One instance per process.
 */

import type { Config } from './config.js';
import { createStore, type Store } from './store/index.js';
import { GeminiAnalyzer, MockAnalyzer, type Analyzer } from './ingest/analyzer.js';
import { runPipeline, type PipelineOutcome } from './ingest/pipeline.js';
import { enabledSources, SOURCES, type NewsSource } from './sources.js';
import type { RunTrigger } from './store/types.js';
import { log } from './logger.js';

export interface AppContext {
  config: Config;
  store: Store;
  analyzer: Analyzer;
  sources: NewsSource[];
  /** Runs the pipeline; resolves when finished. */
  runPipeline(trigger: RunTrigger): Promise<PipelineOutcome>;
  /** True while this process is running the pipeline. */
  isRunning(): boolean;
  /** Called after data changes (pipeline finished, admin edit). */
  onDataChanged(fn: () => void): void;
  notifyDataChanged(): void;
}

export function createAnalyzer(config: Config): Analyzer {
  if (config.GEMINI_API_KEY) return new GeminiAnalyzer(config.GEMINI_API_KEY, config.GEMINI_MODEL, config.GEMINI_BACKEND);
  log.warn('GEMINI_API_KEY not set: using the offline mock analyzer (placeholder text).');
  return new MockAnalyzer();
}

export async function createContext(
  config: Config,
  overrides: Partial<Pick<AppContext, 'store' | 'analyzer' | 'sources'>> = {}
): Promise<AppContext> {
  const store = overrides.store ?? (await createStore(config));
  const analyzer = overrides.analyzer ?? createAnalyzer(config);
  const sources = overrides.sources ?? enabledSources(SOURCES);
  const listeners: (() => void)[] = [];
  let running = false;

  const ctx: AppContext = {
    config,
    store,
    analyzer,
    sources,
    isRunning: () => running,
    onDataChanged: (fn) => listeners.push(fn),
    notifyDataChanged: () => listeners.forEach((fn) => fn()),
    async runPipeline(trigger) {
      running = true;
      try {
        const outcome = await runPipeline({
          store,
          analyzer,
          sources,
          trigger,
          maxAnalyses: config.MAX_ANALYSES_PER_RUN,
          minRelevance: config.MIN_RELEVANCE_SCORE,
          maxAgeHours: config.MAX_ARTICLE_AGE_HOURS,
          concurrency: config.GEMINI_CONCURRENCY,
        });
        if (outcome.started) ctx.notifyDataChanged();
        return outcome;
      } finally {
        running = false;
      }
    },
  };
  return ctx;
}
