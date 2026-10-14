/**
 * Fetches every enabled source in parallel. One failing source never aborts the run.
 * Uses native fetch (handles gzip/brotli, timeouts) and hands the body to rss-parser.
 */

import Parser from 'rss-parser';
import type { NewsSource } from '../sources.js';
import { articleKey, cleanText, type RawArticle } from './article.js';
import { log } from '../logger.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; DeepPebble-AI-Pulse/2.0; +https://deeppebbletech.in)';
const TIMEOUT_MS = 15_000;

const parser = new Parser({
  customFields: { item: [['content:encoded', 'contentEncoded'], ['dc:creator', 'creator']] },
});

export interface SourceResult {
  sourceId: string;
  name: string;
  ok: boolean;
  fetched: number;
  error?: string;
}

export interface FetchResult {
  articles: RawArticle[];
  sources: SourceResult[];
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function httpGet(url: string, accept: string, fetchFn: FetchFn): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchFn(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: accept },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'follow',
      });
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status}`);
      // 4xx other than 429 won't fix itself on retry
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastErr = err;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function parseDate(...candidates: (string | undefined)[]): Date | null {
  for (const c of candidates) {
    if (!c) continue;
    const d = new Date(c);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

function build(source: NewsSource, f: {
  title: string; url: string; description: string; content: string; publishedAt: Date; rank?: number;
}): RawArticle {
  // Clamp future dates (some feeds publish scheduled posts with future timestamps)
  const now = Date.now();
  const publishedAt = f.publishedAt.getTime() > now ? new Date(now) : f.publishedAt;
  return {
    key: articleKey(f.url),
    title: f.title,
    url: f.url,
    description: f.description.slice(0, 1200),
    content: f.content.slice(0, 4000),
    sourceId: source.id,
    sourceName: source.name,
    company: source.company,
    priority: source.priority,
    publishedAt,
    rank: f.rank,
  };
}

export async function parseRss(source: NewsSource, xml: string): Promise<RawArticle[]> {
  const feed = await parser.parseString(xml);
  const out: RawArticle[] = [];
  for (const item of feed.items ?? []) {
    const title = cleanText(item.title);
    const url = item.link?.trim();
    const publishedAt = parseDate(item.isoDate, item.pubDate);
    if (!title || !url || !publishedAt || !/^https?:\/\//i.test(url)) continue;
    const encoded: string | undefined = item.contentEncoded;
    const description = cleanText(item.contentSnippet || item.summary || encoded || item.content);
    const content = cleanText(encoded || item.content || item.contentSnippet);
    out.push(build(source, { title, url, description, content, publishedAt }));
  }
  return out;
}

interface HfDailyPaper {
  paper?: { id?: string; title?: string; summary?: string; upvotes?: number; publishedAt?: string };
  title?: string;
  summary?: string;
  publishedAt?: string;
  submittedOnDailyAt?: string;
}

export function parseHfDailyPapers(source: NewsSource, body: string): RawArticle[] {
  const data = JSON.parse(body) as HfDailyPaper[];
  if (!Array.isArray(data)) throw new Error('Unexpected Hugging Face response');
  const out: RawArticle[] = [];
  for (const entry of data) {
    const p = entry.paper ?? {};
    const id = p.id;
    const title = cleanText(p.title ?? entry.title);
    // Date it became "news" = when it hit the daily list, not the arXiv date
    const publishedAt = parseDate(entry.submittedOnDailyAt, entry.publishedAt, p.publishedAt);
    if (!id || !title || !publishedAt) continue;
    const summary = cleanText(p.summary ?? entry.summary);
    out.push(build(source, {
      title,
      url: `https://huggingface.co/papers/${id}`,
      description: summary,
      content: summary,
      publishedAt,
      rank: p.upvotes ?? 0,
    }));
  }
  return out;
}

export async function fetchSource(source: NewsSource, fetchFn: FetchFn = fetch): Promise<RawArticle[]> {
  if (source.kind === 'hf-daily-papers') {
    return parseHfDailyPapers(source, await httpGet(source.url, 'application/json', fetchFn));
  }
  const xml = await httpGet(source.url, 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5', fetchFn);
  return parseRss(source, xml);
}

/**
 * Fetch all sources, then keep only items within the age window, capped per source.
 */
export async function fetchAllSources(
  sources: NewsSource[],
  opts: { maxAgeHours: number; fetchFn?: FetchFn; now?: Date }
): Promise<FetchResult> {
  const now = (opts.now ?? new Date()).getTime();
  const cutoff = now - opts.maxAgeHours * 3_600_000;

  const settled = await Promise.allSettled(sources.map((s) => fetchSource(s, opts.fetchFn)));
  const articles: RawArticle[] = [];
  const results: SourceResult[] = [];

  settled.forEach((r, i) => {
    const source = sources[i]!;
    if (r.status === 'rejected') {
      const error = r.reason instanceof Error ? r.reason.message : String(r.reason);
      log.warn('source failed', { source: source.id }, r.reason);
      results.push({ sourceId: source.id, name: source.name, ok: false, fetched: 0, error });
      return;
    }
    const fresh = r.value
      .filter((a) => a.publishedAt.getTime() >= cutoff)
      .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || b.publishedAt.getTime() - a.publishedAt.getTime())
      .slice(0, source.maxItems);
    articles.push(...fresh);
    results.push({ sourceId: source.id, name: source.name, ok: true, fetched: fresh.length });
  });

  log.info('fetch complete', {
    sources: sources.length,
    failed: results.filter((r) => !r.ok).length,
    articles: articles.length,
  });
  return { articles, sources: results };
}
