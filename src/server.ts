/**
 * Web process entry: HTTP server + optional in-process scheduler.
 */

import 'dotenv/config';
import cron from 'node-cron';
import { loadConfig } from './config.js';
import { createContext } from './context.js';
import { createApp } from './api/app.js';
import { log } from './logger.js';

async function main() {
  const config = loadConfig();
  const ctx = await createContext(config);
  const app = createApp(ctx);

  const server = app.listen(config.PORT, () => {
    log.info('AI Pulse server listening', {
      port: config.PORT, env: config.NODE_ENV, store: ctx.store.kind, analyzer: ctx.analyzer.name, sources: ctx.sources.length,
    });
  });

  let task: { stop: () => void } | undefined;
  if (config.ENABLE_INTERNAL_CRON) {
    if (!cron.validate(config.CRON_SCHEDULE)) throw new Error(`Invalid CRON_SCHEDULE: ${config.CRON_SCHEDULE}`);
    task = cron.schedule(
      config.CRON_SCHEDULE,
      () => {
        if (ctx.isRunning()) return log.info('cron tick skipped: pipeline already running');
        void ctx.runPipeline('internal-cron').catch((e) => log.error('cron pipeline crashed', e));
      },
      { timezone: 'UTC' }
    );
    log.info('internal scheduler enabled', { schedule: config.CRON_SCHEDULE, timezone: 'UTC' });
  }

  const shutdown = (signal: string) => {
    log.info('shutting down', { signal });
    task?.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  log.error('fatal startup error', err);
  process.exit(1);
});
