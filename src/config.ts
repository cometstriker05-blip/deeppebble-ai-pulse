/**
 * Typed, validated environment configuration.
 * Everything that reads process.env goes through here.
 */

import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const int = (def: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number(v)))
    .pipe(z.number().int().min(min).max(max));

const csv = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean)
  );

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: int(3001, 1, 65535),
  PUBLIC_BASE_URL: z.string().optional(),
  ALLOWED_ORIGINS: csv,

  STORE: z.enum(['supabase', 'memory']).optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SEED_SAMPLE_DATA: bool,

  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  /** auto: Google Cloud keys ("AQ.") use Vertex AI, AI Studio keys ("AIza") use the Gemini API. */
  GEMINI_BACKEND: z.enum(['auto', 'gemini-api', 'vertex']).default('auto'),
  GEMINI_CONCURRENCY: int(2, 1, 8),

  MAX_ANALYSES_PER_RUN: int(40, 1, 500),
  MIN_RELEVANCE_SCORE: int(65, 0, 100),
  /** Signals below this impact are stored (visible in admin) but not shown publicly, unless pinned. */
  MIN_PUBLIC_IMPACT: int(45, 0, 100),
  MAX_ARTICLE_AGE_HOURS: int(48, 1, 24 * 14),

  ENABLE_INTERNAL_CRON: bool,
  CRON_SCHEDULE: z.string().default('0 */4 * * *'),
  CRON_SECRET: z.string().optional(),

  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_SESSION_SECRET: z.string().optional(),
});

export type Config = z.infer<typeof schema> & {
  store: 'supabase' | 'memory';
  isProd: boolean;
};

/**
 * role "web" (default) validates everything the HTTP server needs.
 * role "job" (cron/CLI pipeline run) only needs storage + the model.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, role: 'web' | 'job' = 'web'): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const c = parsed.data;
  const isProd = c.NODE_ENV === 'production';
  const hasSupabase = Boolean(c.SUPABASE_URL && c.SUPABASE_SERVICE_ROLE_KEY);
  const store = c.STORE ?? (hasSupabase ? 'supabase' : 'memory');

  const problems: string[] = [];
  if (store === 'supabase' && !hasSupabase) {
    problems.push('STORE=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  }
  if (isProd) {
    if (store !== 'supabase') problems.push('production requires STORE=supabase');
    if (!c.GEMINI_API_KEY) problems.push('production requires GEMINI_API_KEY');
  }
  if (isProd && role === 'web') {
    if (!c.CRON_SECRET || c.CRON_SECRET.length < 24) {
      problems.push('production requires CRON_SECRET (24+ chars)');
    }
    if (!c.ADMIN_PASSWORD || c.ADMIN_PASSWORD.length < 12) {
      problems.push('production requires ADMIN_PASSWORD (12+ chars)');
    }
    if (!c.ADMIN_SESSION_SECRET || c.ADMIN_SESSION_SECRET.length < 32) {
      problems.push('production requires ADMIN_SESSION_SECRET (32+ chars)');
    }
    if (c.ALLOWED_ORIGINS.length === 0) {
      problems.push('production requires ALLOWED_ORIGINS');
    }
  }
  if (problems.length) {
    throw new Error(`Invalid environment configuration:\n${problems.map((p) => '  - ' + p).join('\n')}`);
  }

  return { ...c, store, isProd };
}
