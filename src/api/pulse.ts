/** The public news response: served by GET /api/v1/pulse and saved to a file by the pipeline job. */

import {
  BREAKING_IMPACT_THRESHOLD, BREAKING_WINDOW_HOURS, COMPANIES, NOTABLE_IMPACT_THRESHOLD,
  pulseStatus, toPublicSignal, type PulseResponse,
} from '../domain.js';
import type { Store } from '../store/index.js';

export async function buildPulse(store: Store, minImpact: number, hours = 24): Promise<PulseResponse> {
  let window = hours;
  let { items } = await store.listSignals({ sinceHours: window, limit: 200, sort: 'recent', minImpact });
  let extended = false;
  // Never show an empty radar: fall back to a wider window on quiet days
  if (items.length === 0 && window < 72) {
    window = 72;
    extended = true;
    ({ items } = await store.listSignals({ sinceHours: window, limit: 200, sort: 'recent', minImpact }));
  }
  const lastRun = (await store.listRuns(10)).find((r) => r.status === 'succeeded' || r.status === 'partial');
  const breakingSince = Date.now() - BREAKING_WINDOW_HOURS * 3_600_000;
  const companies = COMPANIES.map((c) => {
    const mine = items.filter((s) => s.company === c.id);
    return {
      id: c.id,
      label: c.label,
      count: mine.length,
      maxImpact: mine.reduce((m, s) => Math.max(m, s.impactScore), 0),
      latestHeadline: mine[0]?.headline ?? null,
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    lastUpdatedAt: lastRun?.finishedAt ?? null,
    window: { hours: window, from: new Date(Date.now() - window * 3_600_000).toISOString(), extended },
    status: pulseStatus(items.filter((s) => s.impactScore >= NOTABLE_IMPACT_THRESHOLD).length, window),
    breaking: items.some((s) => s.impactScore >= BREAKING_IMPACT_THRESHOLD && Date.parse(s.publishedAt) >= breakingSince),
    totals: {
      signals: items.length,
      major: items.filter((s) => s.isMajor).length,
      highestImpact: items.reduce((m, s) => Math.max(m, s.impactScore), 0),
    },
    companies,
    signals: items.map(toPublicSignal),
  };
}
