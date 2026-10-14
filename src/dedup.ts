/**
 * AI Pulse — Duplicate Detection
 * Multi-strategy deduplication before sending articles to Gemini.
 *
 * Strategies:
 * 1. Exact URL match
 * 2. Content hash (title + pub date normalized)
 * 3. Normalized title similarity (Jaccard)
 * 4. Same company + publish time within 6h window
 *
 * When duplicates are found, prefer the official source (priority 1 > 2 > 3).
 */

import crypto from 'crypto';
import { RawArticle } from './fetcher';

// ── helpers ─────────────────────────────────────────────────────────────────

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokens(title: string): Set<string> {
  return new Set(normalizeTitle(title).split(' ').filter((t) => t.length > 2));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  const intersection = [...a].filter((x) => b.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

export function contentHash(title: string, publishedAt: Date): string {
  const day = publishedAt.toISOString().slice(0, 10); // YYYY-MM-DD
  return crypto
    .createHash('sha256')
    .update(normalizeTitle(title) + '|' + day)
    .digest('hex');
}

// ── main dedup ───────────────────────────────────────────────────────────────

const JACCARD_THRESHOLD = 0.55;
const TIME_WINDOW_MS = 6 * 60 * 60 * 1000; // 6 hours

export function deduplicateArticles(articles: RawArticle[]): RawArticle[] {
  // Sort: lowest priority number (official) first so we keep the best source
  const sorted = [...articles].sort((a, b) => a.priority - b.priority);

  const kept: RawArticle[] = [];
  const seenUrls = new Set<string>();
  const seenHashes = new Set<string>();

  for (const article of sorted) {
    // 1. URL exact match
    const normalUrl = article.url.split('?')[0].toLowerCase().replace(/\/$/, '');
    if (seenUrls.has(normalUrl)) continue;

    // 2. Content hash
    const hash = contentHash(article.title, article.publishedAt);
    if (seenHashes.has(hash)) continue;

    // 3. Jaccard title similarity + 4. same company + time window
    const tokensA = titleTokens(article.title);
    let isDuplicate = false;

    for (const existing of kept) {
      const tokensB = titleTokens(existing.title);
      const sim = jaccardSimilarity(tokensA, tokensB);

      if (sim >= JACCARD_THRESHOLD) {
        isDuplicate = true;
        break;
      }

      // Same company + published within 6h of each other
      if (
        article.company === existing.company &&
        Math.abs(
          article.publishedAt.getTime() - existing.publishedAt.getTime()
        ) <= TIME_WINDOW_MS &&
        sim >= 0.35
      ) {
        isDuplicate = true;
        break;
      }
    }

    if (isDuplicate) continue;

    // Not a duplicate — keep it
    seenUrls.add(normalUrl);
    seenHashes.add(hash);
    kept.push(article);
  }

  return kept;
}

/**
 * Remove articles whose URLs already exist in the DB.
 * The set of known URLs is passed in from the DB layer.
 */
export function removeKnownArticles(
  articles: RawArticle[],
  knownUrls: Set<string>,
  knownHashes: Set<string>
): RawArticle[] {
  return articles.filter((a) => {
    const normalUrl = a.url.split('?')[0].toLowerCase().replace(/\/$/, '');
    const hash = contentHash(a.title, a.publishedAt);
    return !knownUrls.has(normalUrl) && !knownHashes.has(hash);
  });
}
