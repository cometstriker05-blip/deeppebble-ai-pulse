/**
 * AI Pulse — News Sources Configuration
 * Add or disable sources here. No other file needs to change.
 */

export interface NewsSource {
  id: string;
  name: string;
  company: CompanyId;
  feedUrl: string;
  type: 'rss' | 'atom' | 'api';
  priority: 1 | 2 | 3;
  enabled: boolean;
}

export type CompanyId =
  | 'openai'
  | 'google'
  | 'anthropic'
  | 'nvidia'
  | 'meta'
  | 'microsoft'
  | 'huggingface'
  | 'research'
  | 'other';

// Map from Gemini-returned company name → frontend company id
export const COMPANY_ID_MAP: Record<string, CompanyId> = {
  OpenAI: 'openai',
  Google: 'google',
  Anthropic: 'anthropic',
  NVIDIA: 'nvidia',
  Meta: 'meta',
  Microsoft: 'microsoft',
  'Hugging Face': 'huggingface',
  Research: 'research',
  Other: 'other',
};

// Frontend only shows these 6 company orbs — map the rest to 'research' or 'other'
export const FRONTEND_COMPANY_MAP: Record<CompanyId, string> = {
  openai: 'openai',
  google: 'google',
  anthropic: 'anthropic',
  nvidia: 'nvidia',
  meta: 'meta',
  microsoft: 'other',
  huggingface: 'research',
  research: 'research',
  other: 'other',
};

export const SOURCES: NewsSource[] = [
  // ──────────────────────────────────────────────
  // Priority 1 — Official company blogs / feeds
  // ──────────────────────────────────────────────
  {
    id: 'openai-blog',
    name: 'OpenAI Blog',
    company: 'openai',
    feedUrl: 'https://openai.com/blog/rss.xml',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'google-deepmind',
    name: 'Google DeepMind',
    company: 'google',
    feedUrl: 'https://deepmind.google/blog/rss.xml',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'google-ai-blog',
    name: 'Google AI Blog',
    company: 'google',
    feedUrl: 'https://blog.google/technology/ai/rss/',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'anthropic-news',
    name: 'Anthropic News',
    company: 'anthropic',
    feedUrl: 'https://www.anthropic.com/news/rss.xml',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'nvidia-blog',
    name: 'NVIDIA AI Blog',
    company: 'nvidia',
    feedUrl: 'https://blogs.nvidia.com/feed/',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'meta-ai',
    name: 'Meta AI Blog',
    company: 'meta',
    feedUrl: 'https://ai.meta.com/blog/rss/',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'microsoft-ai',
    name: 'Microsoft AI Blog',
    company: 'microsoft',
    feedUrl: 'https://blogs.microsoft.com/ai/feed/',
    type: 'rss',
    priority: 1,
    enabled: true,
  },
  {
    id: 'huggingface-blog',
    name: 'Hugging Face Blog',
    company: 'huggingface',
    feedUrl: 'https://huggingface.co/blog/feed.xml',
    type: 'rss',
    priority: 1,
    enabled: true,
  },

  // ──────────────────────────────────────────────
  // Priority 2 — Trusted AI/Tech publications
  // ──────────────────────────────────────────────
  {
    id: 'techcrunch-ai',
    name: 'TechCrunch AI',
    company: 'other',
    feedUrl: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    type: 'rss',
    priority: 2,
    enabled: true,
  },
  {
    id: 'venturebeat-ai',
    name: 'VentureBeat AI',
    company: 'other',
    feedUrl: 'https://venturebeat.com/category/ai/feed/',
    type: 'rss',
    priority: 2,
    enabled: true,
  },
  {
    id: 'mit-tech-review',
    name: 'MIT Technology Review',
    company: 'research',
    feedUrl: 'https://www.technologyreview.com/feed/',
    type: 'rss',
    priority: 2,
    enabled: true,
  },

  // ──────────────────────────────────────────────
  // Priority 3 — Research feeds
  // ──────────────────────────────────────────────
  {
    id: 'arxiv-ai',
    name: 'arXiv AI',
    company: 'research',
    feedUrl: 'https://rss.arxiv.org/rss/cs.AI',
    type: 'rss',
    priority: 3,
    enabled: true,
  },
  {
    id: 'arxiv-ml',
    name: 'arXiv Machine Learning',
    company: 'research',
    feedUrl: 'https://rss.arxiv.org/rss/cs.LG',
    type: 'rss',
    priority: 3,
    enabled: true,
  },
];

export const enabledSources = (): NewsSource[] =>
  SOURCES.filter((s) => s.enabled);
