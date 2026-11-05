/**
 * Supabase (Postgres) Store. Uses the service-role key; see supabase/migrations.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { NewSignal, Signal } from '../domain.js';
import type {
  PipelineRun, ProcessedArticle, RecentStory, RunStatus, RunTrigger, SignalPatch, SignalQuery, Store,
} from './types.js';

type Row = Record<string, any>;

/** Table names (prefixed so the schema can share a Supabase project). */
const T = { signals: 'ai_pulse_signals', processed: 'ai_pulse_processed_articles', runs: 'ai_pulse_runs' } as const;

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
  publishedAt: new Date(r.published_at).toISOString(),
  isMajor: r.is_major,
  isHidden: r.is_hidden,
  isPinned: r.is_pinned,
  editedByAdmin: r.edited_by_admin,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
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

const toRun = (r: Row): PipelineRun => ({
  id: r.id, trigger: r.trigger, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at, stats: r.stats ?? {}, error: r.error,
});

function fail(what: string, error: { message: string; code?: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? 'unknown error'}${error?.code ? ` (${error.code})` : ''}`);
}

export class SupabaseStore implements Store {
  readonly kind = 'supabase' as const;
  private db: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async listSignals(q: SignalQuery) {
    let query = this.db.from(T.signals).select('*', { count: 'exact' });
    if (q.onlyHidden) query = query.eq('is_hidden', true);
    else if (!q.includeHidden) query = query.eq('is_hidden', false);
    if (q.sinceHours) query = query.gte('published_at', new Date(Date.now() - q.sinceHours * 3_600_000).toISOString());
    if (q.minImpact) query = query.or(`impact_score.gte.${Math.round(q.minImpact)},is_pinned.eq.true`);
    if (q.company) query = query.eq('company', q.company);
    if (q.category) query = query.eq('category', q.category);
    if (q.search) {
      const term = q.search.replace(/[^\p{L}\p{N}\s.-]/gu, ' ').trim().slice(0, 80);
      if (term) query = query.or(`headline.ilike.%${term}%,original_title.ilike.%${term}%,source_name.ilike.%${term}%`);
    }
    query = query.order('is_pinned', { ascending: false });
    if (q.sort === 'impact') query = query.order('impact_score', { ascending: false });
    query = query.order('published_at', { ascending: false });
    const offset = q.offset ?? 0;
    const { data, error, count } = await query.range(offset, offset + q.limit - 1);
    if (error) fail('listSignals', error);
    return { items: (data ?? []).map(toSignal), total: count ?? 0 };
  }

  async getSignal(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const { data, error } = await this.db.from(T.signals).select('*').eq('id', id).maybeSingle();
    if (error) fail('getSignal', error);
    return data ? toSignal(data) : null;
  }

  async insertSignal(n: NewSignal) {
    const { data, error } = await this.db
      .from(T.signals)
      .insert({
        article_key: n.articleKey,
        original_title: n.originalTitle,
        headline: n.headline,
        summary: n.summary,
        why_it_matters: n.whyItMatters,
        take: n.take,
        company: n.company,
        category: n.category,
        impact_score: n.impactScore,
        relevance_score: n.relevanceScore,
        importance: n.importance,
        trend: n.trend,
        audiences: n.audiences,
        source_id: n.sourceId,
        source_name: n.sourceName,
        source_url: n.sourceUrl,
        published_at: n.publishedAt,
        is_major: n.isMajor,
      })
      .select('*')
      .single();
    if (error) {
      if (error.code === '23505') return null;
      fail('insertSignal', error);
    }
    return toSignal(data);
  }

  async updateSignal(id: string, patch: SignalPatch) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const row: Row = {};
    for (const [k, v] of Object.entries(patch)) {
      const col = PATCH_COLUMNS[k as keyof SignalPatch];
      if (col && v !== undefined) row[col] = v;
    }
    if (Object.keys(patch).some((k) => CONTENT_FIELDS.has(k))) row.edited_by_admin = true;
    if (Object.keys(row).length === 0) return this.getSignal(id);
    const { data, error } = await this.db.from(T.signals).update(row).eq('id', id).select('*').maybeSingle();
    if (error) fail('updateSignal', error);
    return data ? toSignal(data) : null;
  }

  async deleteSignal(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const { data, error } = await this.db.from(T.signals).delete().eq('id', id).select('id');
    if (error) fail('deleteSignal', error);
    return (data ?? []).length > 0;
  }

  async recentStories(sinceHours: number): Promise<RecentStory[]> {
    const { data, error } = await this.db
      .from(T.signals)
      .select('original_title, headline, company, published_at')
      .gte('published_at', new Date(Date.now() - sinceHours * 3_600_000).toISOString())
      .limit(1000);
    if (error) fail('recentStories', error);
    return (data ?? []).map((r: Row) => ({
      originalTitle: r.original_title, headline: r.headline, company: r.company, publishedAt: r.published_at,
    }));
  }

  async getProcessed(keys: string[]) {
    const out = new Map<string, ProcessedArticle>();
    for (let i = 0; i < keys.length; i += 150) {
      const chunk = keys.slice(i, i + 150);
      const { data, error } = await this.db.from(T.processed).select('*').in('article_key', chunk);
      if (error) fail('getProcessed', error);
      for (const r of data ?? []) {
        out.set(r.article_key, {
          articleKey: r.article_key, url: r.url, title: r.title, sourceId: r.source_id, status: r.status,
          attempts: r.attempts, lastError: r.last_error, signalId: r.signal_id, relevanceScore: r.relevance_score,
        });
      }
    }
    return out;
  }

  async upsertProcessed(rows: ProcessedArticle[]) {
    if (!rows.length) return;
    const { error } = await this.db.from(T.processed).upsert(
      rows.map((r) => ({
        article_key: r.articleKey, url: r.url, title: r.title.slice(0, 500), source_id: r.sourceId, status: r.status,
        attempts: r.attempts, last_error: r.lastError?.slice(0, 1000) ?? null, signal_id: r.signalId, relevance_score: r.relevanceScore,
      })),
      { onConflict: 'article_key' }
    );
    if (error) fail('upsertProcessed', error);
  }

  async pruneProcessed(olderThanDays: number) {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
    const { data, error } = await this.db.from(T.processed).delete().lt('updated_at', cutoff).select('article_key');
    if (error) fail('pruneProcessed', error);
    return (data ?? []).length;
  }

  async startRun(trigger: RunTrigger, staleAfterMinutes: number) {
    const staleBefore = new Date(Date.now() - staleAfterMinutes * 60_000).toISOString();
    await this.db
      .from(T.runs)
      .update({ status: 'failed', finished_at: new Date().toISOString(), error: 'Marked stale (process likely crashed)' })
      .eq('status', 'running')
      .lt('started_at', staleBefore);

    const { data, error } = await this.db.from(T.runs).insert({ trigger, status: 'running' }).select('*').single();
    if (error) {
      if (error.code === '23505') return null; // another run holds the lock
      fail('startRun', error);
    }
    return toRun(data);
  }

  async finishRun(id: string, status: RunStatus, stats: Record<string, unknown>, error: string | null = null) {
    const { error: e } = await this.db
      .from(T.runs)
      .update({ status, stats, error, finished_at: new Date().toISOString() })
      .eq('id', id);
    if (e) fail('finishRun', e);
  }

  async listRuns(limit: number) {
    const { data, error } = await this.db.from(T.runs).select('*').order('started_at', { ascending: false }).limit(limit);
    if (error) fail('listRuns', error);
    return (data ?? []).map(toRun);
  }

  /** Readiness: every table must exist. (HEAD requests swallow "table not found", so use real selects.) */
  async ping() {
    for (const table of Object.values(T)) {
      const { error } = await this.db.from(table).select('*').limit(1);
      if (error) fail(`Supabase ping (${table})`, error);
    }
  }
}
