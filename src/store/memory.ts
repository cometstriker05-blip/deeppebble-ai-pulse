/**
 * In-memory Store. For local development without a database and for tests.
 * Data disappears when the process exits.
 */

import crypto from 'node:crypto';
import type { NewSignal, Signal } from '../domain.js';
import type {
  PipelineRun, ProcessedArticle, RecentStory, RunStatus, RunTrigger, SignalPatch, SignalQuery, Store,
} from './types.js';

export function sortSignals(items: Signal[], sort: 'recent' | 'impact' = 'recent'): Signal[] {
  return items.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    if (sort === 'impact' && a.impactScore !== b.impactScore) return b.impactScore - a.impactScore;
    return b.publishedAt.localeCompare(a.publishedAt);
  });
}

export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private signals = new Map<string, Signal>();
  private processed = new Map<string, ProcessedArticle & { updatedAt: number }>();
  private runs: PipelineRun[] = [];

  async listSignals(q: SignalQuery) {
    const since = q.sinceHours ? Date.now() - q.sinceHours * 3_600_000 : 0;
    const needle = q.search?.toLowerCase();
    const filtered = [...this.signals.values()].filter((s) => {
      if (q.onlyHidden && !s.isHidden) return false;
      if (!q.includeHidden && !q.onlyHidden && s.isHidden) return false;
      if (since && Date.parse(s.publishedAt) < since) return false;
      if (q.minImpact && s.impactScore < q.minImpact && !s.isPinned) return false;
      if (q.company && s.company !== q.company) return false;
      if (q.category && s.category !== q.category) return false;
      if (needle && !`${s.headline} ${s.originalTitle} ${s.sourceName}`.toLowerCase().includes(needle)) return false;
      return true;
    });
    const sorted = sortSignals(filtered, q.sort);
    const offset = q.offset ?? 0;
    return { items: sorted.slice(offset, offset + q.limit).map((s) => ({ ...s })), total: sorted.length };
  }

  async getSignal(id: string) {
    const s = this.signals.get(id);
    return s ? { ...s } : null;
  }

  async insertSignal(n: NewSignal) {
    for (const s of this.signals.values()) if (s.articleKey === n.articleKey) return null;
    const now = new Date().toISOString();
    const s: Signal = {
      ...n, id: crypto.randomUUID(), isHidden: false, isPinned: false, editedByAdmin: false, createdAt: now, updatedAt: now,
    };
    this.signals.set(s.id, s);
    return { ...s };
  }

  async updateSignal(id: string, patch: SignalPatch) {
    const s = this.signals.get(id);
    if (!s) return null;
    const contentEdit = ['headline', 'summary', 'whyItMatters', 'take', 'company', 'category', 'impactScore'].some((k) => k in patch);
    Object.assign(s, patch, { updatedAt: new Date().toISOString() });
    if (contentEdit) s.editedByAdmin = true;
    return { ...s };
  }

  async deleteSignal(id: string) {
    return this.signals.delete(id);
  }

  async recentStories(sinceHours: number): Promise<RecentStory[]> {
    const since = Date.now() - sinceHours * 3_600_000;
    return [...this.signals.values()]
      .filter((s) => Date.parse(s.publishedAt) >= since)
      .map((s) => ({ originalTitle: s.originalTitle, headline: s.headline, company: s.company, publishedAt: s.publishedAt }));
  }

  async getProcessed(keys: string[]) {
    const out = new Map<string, ProcessedArticle>();
    for (const k of keys) {
      const p = this.processed.get(k);
      if (p) out.set(k, { ...p });
    }
    return out;
  }

  async upsertProcessed(rows: ProcessedArticle[]) {
    for (const r of rows) this.processed.set(r.articleKey, { ...r, updatedAt: Date.now() });
  }

  async pruneProcessed(olderThanDays: number) {
    const cutoff = Date.now() - olderThanDays * 86_400_000;
    let n = 0;
    for (const [k, v] of this.processed) if (v.updatedAt < cutoff) { this.processed.delete(k); n++; }
    return n;
  }

  async startRun(trigger: RunTrigger, staleAfterMinutes: number) {
    const staleBefore = Date.now() - staleAfterMinutes * 60_000;
    for (const r of this.runs) {
      if (r.status === 'running' && Date.parse(r.startedAt) < staleBefore) {
        r.status = 'failed';
        r.finishedAt = new Date().toISOString();
        r.error = 'Marked stale (process likely crashed)';
      }
    }
    if (this.runs.some((r) => r.status === 'running')) return null;
    const run: PipelineRun = {
      id: crypto.randomUUID(), trigger, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, stats: {}, error: null,
    };
    this.runs.unshift(run);
    return { ...run };
  }

  async finishRun(id: string, status: RunStatus, stats: Record<string, unknown>, error: string | null = null) {
    const r = this.runs.find((x) => x.id === id);
    if (!r) return;
    Object.assign(r, { status, stats, error, finishedAt: new Date().toISOString() });
  }

  async listRuns(limit: number) {
    return this.runs.slice(0, limit).map((r) => ({ ...r }));
  }

  async ping() {}
}
