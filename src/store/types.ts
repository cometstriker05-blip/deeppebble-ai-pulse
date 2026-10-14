import type { Category, CompanyId, NewSignal, Signal } from '../domain.js';

export type ProcessedStatus = 'saved' | 'rejected' | 'duplicate' | 'failed';

export interface ProcessedArticle {
  articleKey: string;
  url: string;
  title: string;
  sourceId: string;
  status: ProcessedStatus;
  attempts: number;
  lastError: string | null;
  signalId: string | null;
  relevanceScore: number | null;
}

export type RunTrigger = 'cron' | 'internal-cron' | 'http' | 'admin' | 'cli';
export type RunStatus = 'running' | 'succeeded' | 'partial' | 'failed';

export interface PipelineRun {
  id: string;
  trigger: RunTrigger;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  stats: Record<string, unknown>;
  error: string | null;
}

export interface SignalQuery {
  sinceHours?: number;
  company?: CompanyId;
  category?: Category;
  search?: string;
  includeHidden?: boolean;
  onlyHidden?: boolean;
  /** Exclude signals below this impact (pinned signals are always included). */
  minImpact?: number;
  sort?: 'recent' | 'impact';
  limit: number;
  offset?: number;
}

export type SignalPatch = Partial<
  Pick<Signal, 'headline' | 'summary' | 'whyItMatters' | 'take' | 'company' | 'category' | 'impactScore' | 'isHidden' | 'isPinned'>
>;

export interface RecentStory {
  originalTitle: string;
  headline: string;
  company: CompanyId;
  publishedAt: string;
}

export interface Store {
  readonly kind: 'supabase' | 'memory';

  listSignals(q: SignalQuery): Promise<{ items: Signal[]; total: number }>;
  getSignal(id: string): Promise<Signal | null>;
  /** Returns null when a signal with the same articleKey already exists. */
  insertSignal(s: NewSignal): Promise<Signal | null>;
  updateSignal(id: string, patch: SignalPatch): Promise<Signal | null>;
  deleteSignal(id: string): Promise<boolean>;
  recentStories(sinceHours: number): Promise<RecentStory[]>;

  getProcessed(keys: string[]): Promise<Map<string, ProcessedArticle>>;
  upsertProcessed(rows: ProcessedArticle[]): Promise<void>;
  pruneProcessed(olderThanDays: number): Promise<number>;

  /** Returns null if another run is already in progress. */
  startRun(trigger: RunTrigger, staleAfterMinutes: number): Promise<PipelineRun | null>;
  finishRun(id: string, status: RunStatus, stats: Record<string, unknown>, error?: string | null): Promise<void>;
  listRuns(limit: number): Promise<PipelineRun[]>;

  ping(): Promise<void>;
}
