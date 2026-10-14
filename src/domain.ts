/**
 * Shared domain vocabulary: companies, categories, signal shapes.
 * The widget imports the public parts of this file too, so keep it free of Node APIs.
 */

export const COMPANIES = [
  { id: 'openai', label: 'OpenAI', full: 'OpenAI', color: '#6874F4' },
  { id: 'anthropic', label: 'Anthropic', full: 'Anthropic', color: '#C359B1' },
  { id: 'google', label: 'Google', full: 'Google / DeepMind', color: '#6E8AFD' },
  { id: 'meta', label: 'Meta', full: 'Meta AI', color: '#7468FA' },
  { id: 'microsoft', label: 'Microsoft', full: 'Microsoft', color: '#5FA8F5' },
  { id: 'nvidia', label: 'NVIDIA', full: 'NVIDIA', color: '#885CEC' },
  { id: 'research', label: 'Research', full: 'Research & Open Source', color: '#BB4BB3' },
  { id: 'industry', label: 'Industry', full: 'Wider AI Industry', color: '#9C8CF0' },
] as const;

export type CompanyId = (typeof COMPANIES)[number]['id'];
export const COMPANY_IDS = COMPANIES.map((c) => c.id) as unknown as readonly CompanyId[];

/** Names the model is allowed to return, mapped to our ids. */
export const MODEL_COMPANY_MAP: Record<string, CompanyId> = {
  OpenAI: 'openai',
  Anthropic: 'anthropic',
  Google: 'google',
  Meta: 'meta',
  Microsoft: 'microsoft',
  NVIDIA: 'nvidia',
  'Research / Open Source': 'research',
  Other: 'industry',
};

export const CATEGORIES = [
  'Models',
  'Agents',
  'Research',
  'Hardware',
  'Robotics',
  'Developer Tools',
  'Enterprise AI',
  'Funding',
  'Policy',
  'Safety',
  'Open Source',
  'Other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const AUDIENCES = [
  'Developers',
  'Startups',
  'Researchers',
  'Enterprises',
  'Consumers',
  'Investors',
  'Policymakers',
] as const;
export type Audience = (typeof AUDIENCES)[number];

export const IMPORTANCE = ['low', 'medium', 'high', 'critical'] as const;
export type Importance = (typeof IMPORTANCE)[number];

export const TRENDS = ['up', 'stable', 'watch'] as const;
export type Trend = (typeof TRENDS)[number];

export const MAJOR_IMPACT_THRESHOLD = 70;
export const BREAKING_IMPACT_THRESHOLD = 90;
export const BREAKING_WINDOW_HOURS = 12;

/** Full stored record. */
export interface Signal {
  id: string;
  articleKey: string;
  originalTitle: string;
  headline: string;
  summary: string;
  whyItMatters: string;
  take: string;
  company: CompanyId;
  category: Category;
  impactScore: number;
  relevanceScore: number;
  importance: Importance;
  trend: Trend;
  audiences: Audience[];
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string;
  isMajor: boolean;
  isHidden: boolean;
  isPinned: boolean;
  editedByAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NewSignal = Omit<Signal, 'id' | 'createdAt' | 'updatedAt' | 'isHidden' | 'isPinned' | 'editedByAdmin'>;

/** What the public API returns (and what the widget consumes). */
export interface PublicSignal {
  id: string;
  company: CompanyId;
  headline: string;
  summary: string;
  whyItMatters: string;
  take: string;
  category: Category;
  impact: number;
  importance: Importance;
  trend: Trend;
  audiences: Audience[];
  source: { name: string; url: string };
  publishedAt: string;
  isMajor: boolean;
  isPinned: boolean;
}

export type PulseStatus = 'CALM' | 'ACTIVE' | 'VERY ACTIVE' | 'SURGING';

export interface PulseCompanySummary {
  id: CompanyId;
  label: string;
  count: number;
  maxImpact: number;
  latestHeadline: string | null;
}

export interface PulseResponse {
  generatedAt: string;
  /** When the pipeline last finished successfully (null if never). */
  lastUpdatedAt: string | null;
  window: { hours: number; from: string; extended: boolean };
  status: PulseStatus;
  breaking: boolean;
  totals: { signals: number; major: number; highestImpact: number };
  companies: PulseCompanySummary[];
  signals: PublicSignal[];
}

/** Signals at or above this impact count toward the pulse status. */
export const NOTABLE_IMPACT_THRESHOLD = 60;

/** Status from the number of notable signals, normalised to a 24h window. */
export function pulseStatus(notableCount: number, windowHours = 24): PulseStatus {
  const perDay = (notableCount * 24) / Math.max(1, windowHours);
  if (perDay <= 3) return 'CALM';
  if (perDay <= 8) return 'ACTIVE';
  if (perDay <= 14) return 'VERY ACTIVE';
  return 'SURGING';
}

export function toPublicSignal(s: Signal): PublicSignal {
  return {
    id: s.id,
    company: s.company,
    headline: s.headline,
    summary: s.summary,
    whyItMatters: s.whyItMatters,
    take: s.take,
    category: s.category,
    impact: s.impactScore,
    importance: s.importance,
    trend: s.trend,
    audiences: s.audiences,
    source: { name: s.sourceName, url: s.sourceUrl },
    publishedAt: s.publishedAt,
    isMajor: s.isMajor,
    isPinned: s.isPinned,
  };
}

export function importanceFromImpact(impact: number): Importance {
  if (impact >= 90) return 'critical';
  if (impact >= MAJOR_IMPACT_THRESHOLD) return 'high';
  if (impact >= 40) return 'medium';
  return 'low';
}
