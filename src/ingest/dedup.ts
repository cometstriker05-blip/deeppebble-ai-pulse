/**
 * Story-level de-duplication.
 *
 * 1. Same canonical URL (article key).
 * 2. Near-identical titles (Jaccard on word tokens >= 0.6).
 * 3. Same company, published within 12h, moderately similar titles (>= 0.4).
 *
 * Candidates are compared against each other AND against recently stored
 * signals, so a TechCrunch write-up of yesterday's OpenAI post is dropped.
 * When two candidates collide, the lower priority number (official source) wins.
 */

import type { RawArticle } from './article.js';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'its', 'are', 'was', 'has', 'have',
  'new', 'now', 'how', 'why', 'what', 'will', 'can', 'our', 'your', 'you', 'their', 'about', 'more',
  'says', 'say', 'just', 'over', 'out', 'than', 'after', 'amid', 'announces', 'introducing', 'launches',
]);

export function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[‘’']/g, '')
      .replace(/[^a-z0-9.\s-]/g, ' ')
      .split(/[\s-]+/)
      .map((t) => t.replace(/^\.+|\.+$/g, ''))
      .filter((t) => t.length > 2 && !STOPWORDS.has(t))
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export const STRONG_SIMILARITY = 0.6;
export const COMPANY_SIMILARITY = 0.4;
export const COMPANY_WINDOW_MS = 12 * 3_600_000;

export interface StoryRef {
  titles: string[];
  company: string;
  publishedAt: Date;
}

interface Indexed {
  tokens: Set<string>[];
  company: string;
  time: number;
}

function index(ref: StoryRef): Indexed {
  return { tokens: ref.titles.map(titleTokens), company: ref.company, time: ref.publishedAt.getTime() };
}

function isSameStory(a: Indexed, b: Indexed): boolean {
  for (const ta of a.tokens) {
    for (const tb of b.tokens) {
      const sim = jaccard(ta, tb);
      if (sim >= STRONG_SIMILARITY) return true;
      if (
        sim >= COMPANY_SIMILARITY &&
        a.company === b.company &&
        a.company !== 'industry' &&
        Math.abs(a.time - b.time) <= COMPANY_WINDOW_MS
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Post-analysis check on model-written headlines. Only the strong-similarity rule
 * applies: headlines share a lot of boilerplate ("Google DeepMind introduces…"),
 * so the looser same-company rule would merge distinct stories.
 */
export function isDuplicateStory(story: StoryRef, pool: StoryRef[]): boolean {
  const mine = story.titles.map(titleTokens);
  return pool.some((p) => p.titles.some((t) => {
    const theirs = titleTokens(t);
    return mine.some((m) => jaccard(m, theirs) >= STRONG_SIMILARITY);
  }));
}

export interface DedupResult {
  kept: RawArticle[];
  duplicates: RawArticle[];
}

export function deduplicate(candidates: RawArticle[], existing: StoryRef[] = []): DedupResult {
  const sorted = [...candidates].sort(
    (a, b) => a.priority - b.priority || b.publishedAt.getTime() - a.publishedAt.getTime()
  );
  const seenKeys = new Set<string>();
  const pool: Indexed[] = existing.map(index);
  const kept: RawArticle[] = [];
  const duplicates: RawArticle[] = [];

  for (const a of sorted) {
    if (seenKeys.has(a.key)) {
      duplicates.push(a);
      continue;
    }
    const me = index({ titles: [a.title], company: a.company, publishedAt: a.publishedAt });
    if (pool.some((p) => isSameStory(me, p))) {
      duplicates.push(a);
      continue;
    }
    seenKeys.add(a.key);
    pool.push(me);
    kept.push(a);
  }
  return { kept, duplicates };
}
