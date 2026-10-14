/**
 * AI Pulse — Core Pipeline
 * Orchestrates the full news processing workflow:
 * Fetch → Filter → Remove Known → Deduplicate → Analyze → Save
 */

import 'dotenv/config';
import { fetchAllSources } from './fetcher';
import { keywordFilter } from './filter';
import { deduplicateArticles, removeKnownArticles } from './dedup';
import { analyzeArticle } from './gemini';
import { getKnownUrlsAndHashes, saveSignal } from './db';
import { log, logError } from './logger';

export interface PipelineStats {
  sourcesChecked: number;
  sourcesFailed: string[];
  articlesFetched: number;
  afterKeywordFilter: number;
  knownRemoved: number;
  duplicatesRemoved: number;
  articlesAnalyzed: number;
  rejectedByRelevance: number;
  signalsSaved: number;
}

const MIN_RELEVANCE_SCORE = 70;

export async function runPipeline(): Promise<PipelineStats> {
  log('[AI Pulse] Job started');

  const stats: PipelineStats = {
    sourcesChecked: 0,
    sourcesFailed: [],
    articlesFetched: 0,
    afterKeywordFilter: 0,
    knownRemoved: 0,
    duplicatesRemoved: 0,
    articlesAnalyzed: 0,
    rejectedByRelevance: 0,
    signalsSaved: 0,
  };

  // Step 1: Fetch
  const { articles, sourcesFailed, sourcesChecked } = await fetchAllSources();
  stats.sourcesChecked = sourcesChecked;
  stats.sourcesFailed = sourcesFailed;
  stats.articlesFetched = articles.length;

  if (articles.length === 0) {
    log('[AI Pulse] No articles fetched. Job complete.');
    return stats;
  }

  // Step 2: Keyword filter (cuts Gemini cost)
  const keywordPassed = keywordFilter(articles);
  stats.afterKeywordFilter = keywordPassed.length;
  log(`[AI Pulse] Keyword filter: ${articles.length} → ${keywordPassed.length}`);

  // Step 3: Remove already-processed articles (DB lookup)
  let toProcess = keywordPassed;
  try {
    const { urls, hashes } = await getKnownUrlsAndHashes();
    const afterKnown = removeKnownArticles(keywordPassed, urls, hashes);
    stats.knownRemoved = keywordPassed.length - afterKnown.length;
    log(`[AI Pulse] Existing articles removed: ${stats.knownRemoved}`);
    toProcess = afterKnown;
  } catch (err) {
    logError('Could not fetch known URLs from DB — proceeding without this filter', err);
  }

  // Step 4: Deduplicate
  const deduped = deduplicateArticles(toProcess);
  stats.duplicatesRemoved = toProcess.length - deduped.length;
  log(`[AI Pulse] Duplicate stories removed: ${stats.duplicatesRemoved}`);
  log(`[AI Pulse] Gemini analyzing: ${deduped.length}`);

  // Step 5: Analyze + Save
  for (const article of deduped) {
    stats.articlesAnalyzed++;

    try {
      const signal = await analyzeArticle(article);

      if (!signal) {
        logError(`Skipping "${article.title}" — Gemini returned null`);
        continue;
      }

      // Relevance gate
      if (signal.relevanceScore < MIN_RELEVANCE_SCORE) {
        stats.rejectedByRelevance++;
        log(`[AI Pulse] Rejected by relevance (${signal.relevanceScore}): "${article.title}"`);
        continue;
      }

      const saved = await saveSignal(article, signal);
      if (saved) stats.signalsSaved++;
    } catch (err) {
      logError(`Unexpected error processing "${article.title}"`, err);
      // Continue — never crash the whole job
    }
  }

  log(`[AI Pulse] Rejected by relevance: ${stats.rejectedByRelevance}`);
  log(`[AI Pulse] Saved: ${stats.signalsSaved} signals`);
  log('[AI Pulse] Job complete');

  return stats;
}
