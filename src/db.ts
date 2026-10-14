/**
 * AI Pulse — Supabase Database Layer
 * All DB reads and writes for the ai_news table.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { GeminiSignal } from './gemini';
import { RawArticle } from './fetcher';
import { contentHash } from './dedup';
import { COMPANY_ID_MAP, FRONTEND_COMPANY_MAP, CompanyId } from './sources';
import { log, logError } from './logger';

let _client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (!_client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
    }
    _client = createClient(url, key, {
      auth: { persistSession: false },
    });
  }
  return _client;
}

export interface DbSignal {
  id: string;
  original_title: string;
  headline: string;
  summary: string;
  why_it_matters: string;
  deep_pebble_take: string;
  company: string;
  category: string;
  impact_score: number;
  relevance_score: number;
  importance: string;
  trend: string;
  affected_groups: string[];
  source_name: string;
  source_url: string;
  published_at: string;
  is_major: boolean;
  is_hidden: boolean;
  is_pinned: boolean;
  content_hash: string;
  created_at: string;
  updated_at: string;
}

// ── read helpers ─────────────────────────────────────────────────────────────

export async function getKnownUrlsAndHashes(): Promise<{
  urls: Set<string>;
  hashes: Set<string>;
}> {
  const client = getClient();
  const { data, error } = await client
    .from('ai_news')
    .select('source_url, content_hash')
    .order('created_at', { ascending: false })
    .limit(2000);

  if (error) {
    logError('Failed to fetch known URLs', error);
    return { urls: new Set(), hashes: new Set() };
  }

  const urls = new Set<string>(
    (data || []).map((r: any) =>
      r.source_url.split('?')[0].toLowerCase().replace(/\/$/, '')
    )
  );
  const hashes = new Set<string>(
    (data || []).map((r: any) => r.content_hash).filter(Boolean)
  );

  return { urls, hashes };
}

export async function getTodaySignals(
  date?: string
): Promise<DbSignal[]> {
  const client = getClient();
  const targetDate = date ?? new Date().toISOString().slice(0, 10);
  const start = `${targetDate}T00:00:00.000Z`;
  const end = `${targetDate}T23:59:59.999Z`;

  const { data, error } = await client
    .from('ai_news')
    .select('*')
    .eq('is_hidden', false)
    .gte('published_at', start)
    .lte('published_at', end)
    .order('is_pinned', { ascending: false })
    .order('is_major', { ascending: false })
    .order('impact_score', { ascending: false })
    .order('published_at', { ascending: false });

  if (error) {
    logError('Failed to fetch today signals', error);
    return [];
  }
  return (data as DbSignal[]) || [];
}

export async function getLatestSignals(limit = 50): Promise<DbSignal[]> {
  const client = getClient();
  const { data, error } = await client
    .from('ai_news')
    .select('*')
    .eq('is_hidden', false)
    .order('is_pinned', { ascending: false })
    .order('is_major', { ascending: false })
    .order('impact_score', { ascending: false })
    .order('published_at', { ascending: false })
    .limit(limit);

  if (error) {
    logError('Failed to fetch latest signals', error);
    return [];
  }
  return (data as DbSignal[]) || [];
}

export async function getSignalsByCompany(
  company: string,
  limit = 20
): Promise<DbSignal[]> {
  const client = getClient();
  const { data, error } = await client
    .from('ai_news')
    .select('*')
    .eq('is_hidden', false)
    .eq('company', company)
    .order('impact_score', { ascending: false })
    .order('published_at', { ascending: false })
    .limit(limit);

  if (error) {
    logError('Failed to fetch signals by company', error);
    return [];
  }
  return (data as DbSignal[]) || [];
}

export async function getSignalById(id: string): Promise<DbSignal | null> {
  const client = getClient();
  const { data, error } = await client
    .from('ai_news')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    logError('Failed to fetch signal by id', error);
    return null;
  }
  return data as DbSignal;
}

export async function getCompanyCounts(date?: string): Promise<Record<string, number>> {
  const client = getClient();
  const targetDate = date ?? new Date().toISOString().slice(0, 10);
  const start = `${targetDate}T00:00:00.000Z`;
  const end = `${targetDate}T23:59:59.999Z`;

  const { data, error } = await client
    .from('ai_news')
    .select('company')
    .eq('is_hidden', false)
    .gte('published_at', start)
    .lte('published_at', end);

  if (error) {
    logError('Failed to fetch company counts', error);
    return {};
  }

  const counts: Record<string, number> = {};
  for (const row of data || []) {
    counts[row.company] = (counts[row.company] || 0) + 1;
  }
  return counts;
}

// ── write helpers ─────────────────────────────────────────────────────────────

/**
 * Map Gemini company name to the frontend company id.
 */
function mapCompany(geminiCompany: string, articleCompany: string): string {
  // First try Gemini's company classification
  const mapped = COMPANY_ID_MAP[geminiCompany];
  if (mapped) {
    return FRONTEND_COMPANY_MAP[mapped] ?? 'other';
  }
  // Fallback to source company
  const fallback = FRONTEND_COMPANY_MAP[articleCompany as CompanyId];
  return fallback ?? 'other';
}

export async function saveSignal(
  article: RawArticle,
  signal: GeminiSignal
): Promise<boolean> {
  const client = getClient();

  const hash = contentHash(article.title, article.publishedAt);
  const company = mapCompany(signal.company, article.company);

  const record = {
    original_title: article.title,
    headline: signal.headline,
    summary: signal.summary,
    why_it_matters: signal.whyItMatters,
    deep_pebble_take: signal.deepPebbleTake,
    company,
    category: signal.category,
    impact_score: signal.impactScore,
    relevance_score: signal.relevanceScore,
    importance: signal.importance,
    trend: signal.trend,
    affected_groups: signal.affectedGroups,
    source_name: article.sourceName,
    source_url: article.url,
    published_at: article.publishedAt.toISOString(),
    is_major: signal.isMajor,
    is_hidden: false,
    is_pinned: false,
    content_hash: hash,
  };

  const { error } = await client
    .from('ai_news')
    .insert(record);

  if (error) {
    // Duplicate content hash — expected and safe to ignore
    if (error.code === '23505') {
      log(`[AI Pulse] Skipped duplicate: "${article.title}"`);
      return false;
    }
    logError(`Failed to save signal "${article.title}"`, error);
    return false;
  }

  log(`[AI Pulse] Saved: "${signal.headline}" [${company}] impact=${signal.impactScore}`);
  return true;
}
