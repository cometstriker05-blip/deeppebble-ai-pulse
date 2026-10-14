/**
 * AI Pulse — RSS Fetcher
 * Fetches articles from all enabled sources, ignores items older than 48h.
 */

import Parser from 'rss-parser';
import { NewsSource, enabledSources } from './sources';
import { log } from './logger';

export interface RawArticle {
  title: string;
  description: string;
  url: string;
  sourceName: string;
  sourceId: string;
  company: string;
  priority: number;
  publishedAt: Date;
  author?: string;
  content?: string;
}

const parser = new Parser({
  customFields: {
    item: [
      ['media:content', 'mediaContent'],
      ['content:encoded', 'contentEncoded'],
    ],
  },
  timeout: 15000,
  headers: {
    'User-Agent':
      'DeepPebble-AI-Pulse/1.0 (https://deeppebble.tech; AI news aggregator)',
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
  },
});

const MAX_AGE_HOURS = 48;

function isWithinAge(pubDate: Date): boolean {
  const ageMs = Date.now() - pubDate.getTime();
  return ageMs <= MAX_AGE_HOURS * 60 * 60 * 1000;
}

function cleanText(text: string | undefined): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, ' ')   // strip HTML tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchSource(source: NewsSource): Promise<RawArticle[]> {
  const feed = await parser.parseURL(source.feedUrl);
  const articles: RawArticle[] = [];

  for (const item of feed.items || []) {
    // Skip empty titles
    if (!item.title?.trim()) continue;

    // Parse publication date
    const pubDate = item.pubDate
      ? new Date(item.pubDate)
      : item.isoDate
      ? new Date(item.isoDate)
      : null;

    if (!pubDate || isNaN(pubDate.getTime())) continue;

    // Skip articles older than 48h
    if (!isWithinAge(pubDate)) continue;

    // Skip missing URLs
    const url = item.link?.trim();
    if (!url) continue;

    const title = cleanText(item.title);
    const description = cleanText(
      item.contentSnippet ||
      item.summary ||
      (item as any).contentEncoded ||
      item.content ||
      ''
    );

    const content = cleanText(
      (item as any).contentEncoded ||
      item.content ||
      item.contentSnippet ||
      ''
    );

    articles.push({
      title,
      description: description.slice(0, 1000), // cap for API efficiency
      url,
      sourceName: source.name,
      sourceId: source.id,
      company: source.company,
      priority: source.priority,
      publishedAt: pubDate,
      author: (item as any).creator || (item as any).author || undefined,
      content: content.slice(0, 2000),
    });
  }

  return articles;
}

export interface FetchResult {
  articles: RawArticle[];
  sourcesFailed: string[];
  sourcesChecked: number;
}

export async function fetchAllSources(): Promise<FetchResult> {
  const sources = enabledSources();
  const allArticles: RawArticle[] = [];
  const sourcesFailed: string[] = [];

  for (const source of sources) {
    try {
      const articles = await fetchSource(source);
      log(`[AI Pulse] ${source.name}: ${articles.length} fetched`);
      allArticles.push(...articles);
    } catch (err: any) {
      log(`[AI Pulse] ${source.name}: FAILED — ${err.message}`);
      sourcesFailed.push(source.name);
      // Continue — do not abort the whole job
    }
  }

  log(`[AI Pulse] Total fetched: ${allArticles.length}`);

  return {
    articles: allArticles,
    sourcesFailed,
    sourcesChecked: sources.length,
  };
}
