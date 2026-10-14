import type { Config } from '../config.js';
import { log } from '../logger.js';
import { MemoryStore } from './memory.js';
import { SupabaseStore } from './supabase.js';
import { seedSampleSignals } from './seed.js';
import type { Store } from './types.js';

export async function createStore(config: Config): Promise<Store> {
  if (config.store === 'supabase') {
    return new SupabaseStore(config.SUPABASE_URL!, config.SUPABASE_SERVICE_ROLE_KEY!);
  }
  log.warn('Using in-memory store: data is lost on restart. Set STORE=supabase for real use.');
  const store = new MemoryStore();
  if (config.SEED_SAMPLE_DATA) {
    const n = await seedSampleSignals(store);
    log.info('Seeded sample signals', { count: n });
  }
  return store;
}

export type { Store } from './types.js';
