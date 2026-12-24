/**
 * One-shot pipeline run. Used by GitHub Actions, the Render cron job and manual runs:
 *   npm run pipeline:once        (dev, TypeScript)
 *   npm run job:pipeline         (production, built JS)
 * Set PULSE_FILE to also save the public news response (GET /api/v1/pulse) to that path.
 * Exit codes: 0 ok/partial/skipped, 1 failed.
 */

import 'dotenv/config';
import fs from 'node:fs';
import { buildPulse } from '../api/pulse.js';
import { loadConfig } from '../config.js';
import { createContext } from '../context.js';
import { log } from '../logger.js';

async function main() {
  const config = loadConfig(process.env, 'job');
  const ctx = await createContext(config);
  const outcome = await ctx.runPipeline(process.env.RENDER || process.env.GITHUB_ACTIONS ? 'cron' : 'cli');

  if (!outcome.started) {
    log.info('nothing to do: another run is in progress');
    return 0;
  }
  const s = outcome.stats;
  const rows: [string, unknown][] = [
    ['Status', outcome.status],
    ['Analyzer', s.analyzer],
    ['Sources checked / failed', `${s.sourcesChecked} / ${s.sourcesFailed}`],
    ['Articles fetched (fresh)', s.articlesFetched],
    ['After keyword filter', s.afterKeywordFilter],
    ['Already processed', s.alreadyProcessed],
    ['Duplicate stories', s.duplicates],
    ['Deferred by per-run cap', s.deferredByCap],
    ['Analysed', s.analyzed],
    ['Analysis failed', s.analysisFailed],
    ['Rejected (low relevance)', s.rejectedByRelevance],
    ['Signals saved', s.saved],
    ['Quota exhausted', s.quotaExhausted],
    ['Duration', `${(s.durationMs / 1000).toFixed(1)}s`],
  ];
  console.log('\n── AI Pulse run ─────────────────────────────');
  for (const [k, v] of rows) console.log(`${k.padEnd(26)} ${v}`);
  const failed = s.sourceResults.filter((r) => !r.ok);
  if (failed.length) {
    console.log('\nFailed sources:');
    for (const f of failed) console.log(`  - ${f.name}: ${f.error}`);
  }
  console.log('─────────────────────────────────────────────\n');
  if (outcome.status === 'failed') return 1;
  if (process.env.PULSE_FILE) {
    fs.writeFileSync(process.env.PULSE_FILE, JSON.stringify(await buildPulse(ctx.store, config.MIN_PUBLIC_IMPACT)));
  }
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    log.error('pipeline job crashed', err);
    process.exit(1);
  });
