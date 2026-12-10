/**
 * Postgres Store (any Postgres: Neon, Supabase, self-hosted).
 * Connects with DATABASE_URL and applies the schema itself (see schema.ts), so a
 * new or wiped database heals on the next startup or pipeline run.
 */

import pg from 'pg';
import type { NewSignal, Signal } from '../domain.js';
import { SCHEMA_SQL } from './schema.js';
import type {
  PipelineRun, ProcessedArticle, RecentStory, RunStatus, RunTrigger, SignalPatch, SignalQuery, Store,
} from './types.js';
import { log } from '../logger.js';

type Row = Record<string, any>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : new Date(String(v)).toISOString());

const toSignal = (r: Row): Signal => ({
  id: r.id,
  articleKey: r.article_key,
  originalTitle: r.original_title,
  headline: r.headline,
  summary: r.summary,
  whyItMatters: r.why_it_matters,
  take: r.take,
  company: r.company,
  category: r.category,
  impactScore: r.impact_score,
  relevanceScore: r.relevance_score,
  importance: r.importance,
  trend: r.trend,
  audiences: r.audiences ?? [],
  sourceId: r.source_id,
  sourceName: r.source_name,
  sourceUrl: r.source_url,
  publishedAt: iso(r.published_at)!,
  isMajor: r.is_major,
  isHidden: r.is_hidden,
  isPinned: r.is_pinned,
  editedByAdmin: r.edited_by_admin,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
});

const toRun = (r: Row): PipelineRun => ({
  id: r.id,
  trigger: r.trigger,
  status: r.status,
  startedAt: iso(r.started_at)!,
  finishedAt: iso(r.finished_at),
  stats: r.stats ?? {},
  error: r.error,
});

const PATCH_COLUMNS: Record<keyof SignalPatch, string> = {
  headline: 'headline',
  summary: 'summary',
  whyItMatters: 'why_it_matters',
  take: 'take',
  company: 'company',
  category: 'category',
  impactScore: 'impact_score',
  isHidden: 'is_hidden',
  isPinned: 'is_pinned',
};
const CONTENT_FIELDS = new Set(['headline', 'summary', 'whyItMatters', 'take', 'company', 'category', 'impactScore']);

/** Escape LIKE wildcards in user search input. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  private pool: pg.Pool;
  private schemaReady: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({
      // pg already treats require/prefer/verify-ca as verify-full; say so explicitly
      // so behaviour stays strict when pg v9 adopts libpq semantics (and to silence its warning).
      connectionString: connectionString.replace(/([?&]sslmode=)(require|prefer|verify-ca)\b/, '$1verify-full'),
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 20_000, // serverless Postgres (Neon) may need a moment to wake
    });
    this.pool.on('error', (err) => log.warn('postgres pool error', {}, err));
  }

  /**
   * Create/upgrade the schema. Idempotent; serialised with an advisory lock so
   * concurrent processes (web + job) don't race on DDL.
   */
  ensureSchema(force = false): Promise<void> {
    if (this.schemaReady && !force) return this.schemaReady;
    this.schemaReady = (async () => {
      const client = await this.pool.connect();
      try {
        await client.query('select pg_advisory_lock(hashtext($1))', ['ai_pulse_schema']);
        try {
          await client.query(SCHEMA_SQL);
        } finally {
          await client.query('select pg_advisory_unlock(hashtext($1))', ['ai_pulse_schema']);
        }
      } finally {
        client.release();
      }
    })().catch((err) => {
      this.schemaReady = null; // retry next time
      throw err;
    });
    return this.schemaReady;
  }

  private async q<T extends Row = Row>(text: string, values: unknown[] = []): Promise<T[]> {
    await this.ensureSchema();
    try {
      return (await this.pool.query(text, values)).rows as T[];
    } catch (err) {
      // 42P01 = undefined table: the schema was dropped behind our back. Heal and retry once.
      if ((err as { code?: string }).code === '42P01') {
        log.warn('ai_pulse tables missing; recreating schema');
        await this.ensureSchema(true);
        return (await this.pool.query(text, values)).rows as T[];
      }
      throw err;
    }
  }

  async listSignals(q: SignalQuery) {
    const where: string[] = [];
    const vals: unknown[] = [];
    const p = (v: unknown) => {
      vals.push(v);
      return `$${vals.length}`;
    };
    if (q.onlyHidden) where.push('is_hidden = true');
    else if (!q.includeHidden) where.push('is_hidden = false');
    if (q.sinceHours) where.push(`published_at >= now() - (${p(q.sinceHours)} * interval '1 hour')`);
    if (q.minImpact) where.push(`(impact_score >= ${p(Math.round(q.minImpact))} or is_pinned)`);
    if (q.company) where.push(`company = ${p(q.company)}`);
    if (q.category) where.push(`category = ${p(q.category)}`);
    const term = q.search?.trim().slice(0, 80);
    if (term) {
      const t = p(`%${likeEscape(term)}%`);
      where.push(`(headline ilike ${t} or original_title ilike ${t} or source_name ilike ${t})`);
    }
    const order = ['is_pinned desc', ...(q.sort === 'impact' ? ['impact_score desc'] : []), 'published_at desc'].join(', ');
    const rows = await this.q(
      `select *, count(*) over() as total_count from ai_pulse_signals
       ${where.length ? 'where ' + where.join(' and ') : ''}
       order by ${order} limit ${p(q.limit)} offset ${p(q.offset ?? 0)}`,
      vals
    );
    let total = rows.length ? Number(rows[0]!.total_count) : 0;
    if (!rows.length && (q.offset ?? 0) > 0) {
      // Past the last page: count separately so pagination still knows the total
      const [c] = await this.q(
        `select count(*)::int as n from ai_pulse_signals ${where.length ? 'where ' + where.join(' and ') : ''}`,
        vals.slice(0, vals.length - 2)
      );
      total = c?.n ?? 0;
    }
    return { items: rows.map(toSignal), total };
  }

  async getSignal(id: string) {
    if (!UUID.test(id)) return null;
    const [row] = await this.q('select * from ai_pulse_signals where id = $1', [id]);
    return row ? toSignal(row) : null;
  }

  async insertSignal(n: NewSignal) {
    const [row] = await this.q(
      `insert into ai_pulse_signals (
         article_key, original_title, headline, summary, why_it_matters, take, company, category,
         impact_score, relevance_score, importance, trend, audiences, source_id, source_name, source_url,
         published_at, is_major)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       on conflict (article_key) do nothing
       returning *`,
      [
        n.articleKey, n.originalTitle, n.headline, n.summary, n.whyItMatters, n.take, n.company, n.category,
        n.impactScore, n.relevanceScore, n.importance, n.trend, n.audiences, n.sourceId, n.sourceName, n.sourceUrl,
        n.publishedAt, n.isMajor,
      ]
    );
    return row ? toSignal(row) : null;
  }

  async updateSignal(id: string, patch: SignalPatch) {
    if (!UUID.test(id)) return null;
    const sets: string[] = [];
    const vals: unknown[] = [id];
    for (const [k, v] of Object.entries(patch)) {
      const col = PATCH_COLUMNS[k as keyof SignalPatch];
      if (!col || v === undefined) continue;
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    }
    if (Object.keys(patch).some((k) => CONTENT_FIELDS.has(k))) sets.push('edited_by_admin = true');
    if (!sets.length) return this.getSignal(id);
    const [row] = await this.q(`update ai_pulse_signals set ${sets.join(', ')} where id = $1 returning *`, vals);
    return row ? toSignal(row) : null;
  }

  async deleteSignal(id: string) {
    if (!UUID.test(id)) return false;
    return (await this.q('delete from ai_pulse_signals where id = $1 returning id', [id])).length > 0;
  }

  async recentStories(sinceHours: number): Promise<RecentStory[]> {
    const rows = await this.q(
      `select original_title, headline, company, published_at from ai_pulse_signals
       where published_at >= now() - ($1 * interval '1 hour') order by published_at limit 1000`,
      [sinceHours]
    );
    return rows.map((r) => ({
      originalTitle: r.original_title, headline: r.headline, company: r.company, publishedAt: iso(r.published_at)!,
    }));
  }

  async getProcessed(keys: string[]) {
    const out = new Map<string, ProcessedArticle>();
    if (!keys.length) return out;
    const rows = await this.q('select * from ai_pulse_processed_articles where article_key = any($1::text[])', [keys]);
    for (const r of rows) {
      out.set(r.article_key, {
        articleKey: r.article_key, url: r.url, title: r.title, sourceId: r.source_id, status: r.status,
        attempts: r.attempts, lastError: r.last_error, signalId: r.signal_id, relevanceScore: r.relevance_score,
      });
    }
    return out;
  }

  async upsertProcessed(rows: ProcessedArticle[]) {
    if (!rows.length) return;
    // Last write wins if the same key appears twice in one batch
    const unique = [...new Map(rows.map((r) => [r.articleKey, r])).values()];
    await this.q(
      `insert into ai_pulse_processed_articles
         (article_key, url, title, source_id, status, attempts, last_error, signal_id, relevance_score)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::smallint[], $7::text[], $8::uuid[], $9::smallint[])
       on conflict (article_key) do update set
         url = excluded.url, title = excluded.title, source_id = excluded.source_id, status = excluded.status,
         attempts = excluded.attempts, last_error = excluded.last_error, signal_id = excluded.signal_id,
         relevance_score = excluded.relevance_score`,
      [
        unique.map((r) => r.articleKey),
        unique.map((r) => r.url),
        unique.map((r) => r.title.slice(0, 500)),
        unique.map((r) => r.sourceId),
        unique.map((r) => r.status),
        unique.map((r) => r.attempts),
        unique.map((r) => r.lastError?.slice(0, 1000) ?? null),
        unique.map((r) => r.signalId),
        unique.map((r) => r.relevanceScore),
      ]
    );
  }

  async pruneProcessed(olderThanDays: number) {
    const rows = await this.q(
      `delete from ai_pulse_processed_articles where updated_at < now() - ($1 * interval '1 day') returning article_key`,
      [olderThanDays]
    );
    return rows.length;
  }

  async startRun(trigger: RunTrigger, staleAfterMinutes: number) {
    await this.q(
      `update ai_pulse_runs set status = 'failed', finished_at = now(), error = 'Marked stale (process likely crashed)'
       where status = 'running' and started_at < now() - ($1 * interval '1 minute')`,
      [staleAfterMinutes]
    );
    try {
      const [row] = await this.q(`insert into ai_pulse_runs (trigger, status) values ($1, 'running') returning *`, [trigger]);
      return toRun(row!);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return null; // another run holds the lock
      throw err;
    }
  }

  async finishRun(id: string, status: RunStatus, stats: Record<string, unknown>, error: string | null = null) {
    await this.q(
      `update ai_pulse_runs set status = $2, stats = $3::jsonb, error = $4, finished_at = now() where id = $1`,
      [id, status, JSON.stringify(stats), error]
    );
  }

  async listRuns(limit: number) {
    return (await this.q('select * from ai_pulse_runs order by started_at desc limit $1', [limit])).map(toRun);
  }

  /** Readiness: schema applied and every table queryable. */
  async ping() {
    await this.ensureSchema();
    for (const t of ['ai_pulse_signals', 'ai_pulse_processed_articles', 'ai_pulse_runs']) {
      await this.q(`select 1 from ${t} limit 1`);
    }
  }

  async close() {
    await this.pool.end();
  }
}
