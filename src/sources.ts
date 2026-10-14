/**
 * News sources. Add, tune or disable sources here; nothing else needs to change.
 *
 * priority   1 = official lab/company channel, 2 = trusted press, 3 = research.
 *            When two sources cover the same story, the lower number wins.
 * aiFocused  true = every item is AI news, so the keyword pre-filter is skipped.
 * maxItems   newest N items considered per run (cost control).
 *
 * Feed health was last checked on 2026-10-15. Dead/blocked feeds are kept with
 * enabled:false and a note so they're easy to revisit.
 */

import type { CompanyId } from './domain.js';

export type SourceKind = 'rss' | 'hf-daily-papers';

export interface NewsSource {
  id: string;
  name: string;
  company: CompanyId;
  url: string;
  kind: SourceKind;
  priority: 1 | 2 | 3;
  aiFocused: boolean;
  maxItems: number;
  enabled: boolean;
  note?: string;
}

export const SOURCES: NewsSource[] = [
  // ── Priority 1: official channels ──────────────────────────────────────────
  { id: 'openai-news', name: 'OpenAI', company: 'openai', url: 'https://openai.com/blog/rss.xml', kind: 'rss', priority: 1, aiFocused: true, maxItems: 10, enabled: true },
  { id: 'google-deepmind', name: 'Google DeepMind', company: 'google', url: 'https://deepmind.google/blog/rss.xml', kind: 'rss', priority: 1, aiFocused: true, maxItems: 10, enabled: true },
  { id: 'google-ai-blog', name: 'Google AI Blog', company: 'google', url: 'https://blog.google/technology/ai/rss/', kind: 'rss', priority: 1, aiFocused: true, maxItems: 10, enabled: true },
  {
    id: 'anthropic-news', name: 'Anthropic', company: 'anthropic',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml',
    kind: 'rss', priority: 1, aiFocused: true, maxItems: 10, enabled: true,
    note: 'Anthropic has no official RSS; community-generated mirror of anthropic.com/news.',
  },
  {
    id: 'anthropic-research', name: 'Anthropic Research', company: 'anthropic',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_research.xml',
    kind: 'rss', priority: 1, aiFocused: true, maxItems: 5, enabled: true,
    note: 'Community-generated mirror of anthropic.com/research.',
  },
  { id: 'nvidia-blog', name: 'NVIDIA Blog', company: 'nvidia', url: 'https://blogs.nvidia.com/feed/', kind: 'rss', priority: 1, aiFocused: false, maxItems: 10, enabled: true },
  {
    id: 'meta-ai', name: 'Meta AI', company: 'meta',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_meta_ai.xml',
    kind: 'rss', priority: 1, aiFocused: true, maxItems: 5, enabled: true,
    note: 'Meta has no official AI blog RSS; community mirror of ai.meta.com/blog.',
  },
  { id: 'meta-engineering-ml', name: 'Engineering at Meta', company: 'meta', url: 'https://engineering.fb.com/category/ml-applications/feed/', kind: 'rss', priority: 1, aiFocused: true, maxItems: 5, enabled: true },
  { id: 'meta-newsroom', name: 'Meta Newsroom', company: 'meta', url: 'https://about.fb.com/news/feed/', kind: 'rss', priority: 1, aiFocused: false, maxItems: 10, enabled: true },
  { id: 'microsoft-source-ai', name: 'Microsoft Source', company: 'microsoft', url: 'https://news.microsoft.com/source/topics/ai/feed/', kind: 'rss', priority: 1, aiFocused: true, maxItems: 10, enabled: true },
  { id: 'microsoft-blog', name: 'Official Microsoft Blog', company: 'microsoft', url: 'https://blogs.microsoft.com/feed/', kind: 'rss', priority: 1, aiFocused: false, maxItems: 10, enabled: true },
  { id: 'microsoft-research', name: 'Microsoft Research', company: 'microsoft', url: 'https://www.microsoft.com/en-us/research/feed/', kind: 'rss', priority: 1, aiFocused: false, maxItems: 5, enabled: true },
  { id: 'huggingface-blog', name: 'Hugging Face', company: 'research', url: 'https://huggingface.co/blog/feed.xml', kind: 'rss', priority: 1, aiFocused: true, maxItems: 8, enabled: true },

  // ── Priority 2: trusted press ──────────────────────────────────────────────
  { id: 'techcrunch-ai', name: 'TechCrunch', company: 'industry', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', kind: 'rss', priority: 2, aiFocused: true, maxItems: 12, enabled: true },
  { id: 'verge-ai', name: 'The Verge', company: 'industry', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', kind: 'rss', priority: 2, aiFocused: true, maxItems: 10, enabled: true },
  { id: 'ars-ai', name: 'Ars Technica', company: 'industry', url: 'https://arstechnica.com/ai/feed/', kind: 'rss', priority: 2, aiFocused: true, maxItems: 10, enabled: true },
  { id: 'wired-ai', name: 'WIRED', company: 'industry', url: 'https://www.wired.com/feed/tag/ai/latest/rss', kind: 'rss', priority: 2, aiFocused: true, maxItems: 8, enabled: true },
  { id: 'mit-tech-review', name: 'MIT Technology Review', company: 'industry', url: 'https://www.technologyreview.com/feed/', kind: 'rss', priority: 2, aiFocused: false, maxItems: 10, enabled: true },
  {
    id: 'venturebeat-ai', name: 'VentureBeat', company: 'industry', url: 'https://venturebeat.com/category/ai/feed/',
    kind: 'rss', priority: 2, aiFocused: true, maxItems: 10, enabled: false,
    note: 'Returns HTTP 429 to automated clients (checked 2026-10-15).',
  },

  // ── Priority 3: research ───────────────────────────────────────────────────
  {
    id: 'hf-daily-papers', name: 'Hugging Face Daily Papers', company: 'research',
    url: 'https://huggingface.co/api/daily_papers?limit=50',
    kind: 'hf-daily-papers', priority: 3, aiFocused: true, maxItems: 6, enabled: true,
    note: 'Community-curated arXiv papers; we take the most upvoted. Replaces raw arXiv (1,300+ items/day).',
  },
];

export const enabledSources = (sources: NewsSource[] = SOURCES): NewsSource[] =>
  sources.filter((s) => s.enabled);
