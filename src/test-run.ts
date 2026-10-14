/**
 * AI Pulse — Manual Test Runner
 * Run: npm run ai-pulse:test
 * Executes one full pipeline run and prints stats.
 */

import 'dotenv/config';
import { runPipeline } from './pipeline';
import { log, logError } from './logger';

(async () => {
  log('[AI Pulse] Manual test run starting...');
  try {
    const stats = await runPipeline();
    console.log('\n── AI Pulse Test Run Complete ──────────────────────');
    console.log(`Sources checked:      ${stats.sourcesChecked}`);
    console.log(`Sources failed:       ${stats.sourcesFailed.join(', ') || 'none'}`);
    console.log(`Articles fetched:     ${stats.articlesFetched}`);
    console.log(`After keyword filter: ${stats.afterKeywordFilter}`);
    console.log(`Known removed:        ${stats.knownRemoved}`);
    console.log(`Duplicates removed:   ${stats.duplicatesRemoved}`);
    console.log(`Analyzed by Gemini:   ${stats.articlesAnalyzed}`);
    console.log(`Rejected relevance:   ${stats.rejectedByRelevance}`);
    console.log(`Signals saved:        ${stats.signalsSaved}`);
    console.log('────────────────────────────────────────────────────\n');
    process.exit(0);
  } catch (err) {
    logError('Manual test run failed', err);
    process.exit(1);
  }
})();
