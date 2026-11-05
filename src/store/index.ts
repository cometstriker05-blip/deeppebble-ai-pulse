import type { Config } from '../config.js';
import { log } from '../logger.js';
import { MemoryStore } from './memory.js';
import { PostgresStore } from './postgres.js';
import { seedSampleSignals } from './seed.js';
import type { Store } from './types.js';

export async function createStore(config: Config): Promise<Store> {
  if (config.store === 'postgres') {
    const store = new PostgresStore(config.DATABASE_URL!);
    // Create tables on a new/wiped database. If the DB is briefly unreachable, keep
    // booting: every query retries ensureSchema() before it runs.
    await store.ensureSchema().catch((err) => log.warn('could not apply database schema at startup; will retry', {}, err));
    return store;
  }
  log.warn('Using in-memory store: data is lost on restart. Set DATABASE_URL for real use.');
  const store = new MemoryStore();
  if (config.SEED_SAMPLE_DATA) {
    const n = await seedSampleSignals(store);
    log.info('Seeded sample signals', { count: n });
  }
  return store;
}

export type { Store } from './types.js';
