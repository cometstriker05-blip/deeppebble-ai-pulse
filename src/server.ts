/**
 * AI Pulse — Express API Server + node-cron Scheduler
 *
 * Endpoints:
 *   GET  /api/ai-pulse/signals          Latest signals (all)
 *   GET  /api/ai-pulse/signals?company= Filter by company
 *   GET  /api/ai-pulse/today            Today's pulse summary
 *   GET  /api/ai-pulse/signal/:id       Single signal by ID
 *   GET  /api/ai-pulse/companies        Company signal counts for today
 *   POST /api/ai-pulse/update           Protected cron trigger
 *
 * Cron: runs at 00:00, 04:00, 08:00, 12:00, 16:00, 20:00
 */

import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cron from 'node-cron';
import {
  getLatestSignals,
  getSignalsByCompany,
  getTodaySignals,
  getSignalById,
  getCompanyCounts,
  DbSignal,
} from './db';
import { runPipeline } from './pipeline';
import { log, logError } from './logger';

const app = express();
const PORT = process.env.PORT || 3001;

// ── middleware ───────────────────────────────────────────────────────────────

app.use(
  cors({
    origin: '*', // Tighten in production if needed
    methods: ['GET', 'POST', 'OPTIONS'],
  })
);
app.use(express.json());

// ── helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a DbSignal row into the shape the frontend SIGNALS array expects.
 * This allows the HTML frontend to swap hardcoded data for live API data.
 */
function toFrontendShape(signal: DbSignal) {
  const publishedAt = new Date(signal.published_at);
  const hoursAgo = Math.max(
    0,
    Math.round((Date.now() - publishedAt.getTime()) / (1000 * 60 * 60))
  );

  return {
    id: signal.id,
    company: signal.company,
    hoursAgo,
    impact: signal.impact_score,
    headline: signal.headline,
    source: signal.source_name,
    url: signal.source_url,
    groups: signal.affected_groups,
    summary: signal.summary,
    why: signal.why_it_matters,
    take: signal.deep_pebble_take,
    category: signal.category,
    importance: signal.importance,
    trend: signal.trend,
    isMajor: signal.is_major,
    isPinned: signal.is_pinned,
    publishedAt: signal.published_at,
  };
}

function calcPulseStatus(count: number): string {
  if (count <= 3) return 'CALM';
  if (count <= 7) return 'ACTIVE';
  if (count <= 12) return 'VERY ACTIVE';
  return 'SURGING';
}

// ── routes ────────────────────────────────────────────────────────────────────

/**
 * GET /api/ai-pulse/signals
 * Optional query: ?company=openai
 * Returns the latest signals in frontend-ready shape.
 */
app.get('/api/ai-pulse/signals', async (req: Request, res: Response) => {
  try {
    const company = req.query.company as string | undefined;
    const limit = Math.min(100, parseInt(req.query.limit as string) || 50);

    const signals = company
      ? await getSignalsByCompany(company, limit)
      : await getLatestSignals(limit);

    res.json(signals.map(toFrontendShape));
  } catch (err) {
    logError('GET /api/ai-pulse/signals failed', err);
    res.status(500).json({ error: 'Failed to fetch signals' });
  }
});

/**
 * GET /api/ai-pulse/today
 * Returns today's pulse summary.
 */
app.get('/api/ai-pulse/today', async (req: Request, res: Response) => {
  try {
    const date = req.query.date as string | undefined;
    const signals = await getTodaySignals(date);

    const visible = signals.filter((s) => !s.is_hidden);
    const signalCount = visible.length;
    const highestImpact = visible.reduce(
      (max, s) => Math.max(max, s.impact_score),
      0
    );
    const majorCount = visible.filter((s) => s.is_major).length;
    const breaking = visible.some((s) => s.impact_score >= 95);

    res.json({
      date: (date ?? new Date().toISOString()).slice(0, 10),
      signalCount,
      status: calcPulseStatus(signalCount),
      breaking,
      majorSignalCount: majorCount,
      highestImpactScore: highestImpact,
    });
  } catch (err) {
    logError('GET /api/ai-pulse/today failed', err);
    res.status(500).json({ error: 'Failed to fetch today pulse' });
  }
});

/**
 * GET /api/ai-pulse/signal/:id
 * Returns a single signal by ID.
 */
app.get('/api/ai-pulse/signal/:id', async (req: Request, res: Response) => {
  try {
    const signal = await getSignalById(String(req.params.id));
    if (!signal) {
      res.status(404).json({ error: 'Signal not found' });
      return;
    }
    res.json(toFrontendShape(signal));
  } catch (err) {
    logError('GET /api/ai-pulse/signal/:id failed', err);
    res.status(500).json({ error: 'Failed to fetch signal' });
  }
});

/**
 * GET /api/ai-pulse/companies
 * Returns signal counts per company for today.
 */
app.get('/api/ai-pulse/companies', async (req: Request, res: Response) => {
  try {
    const date = req.query.date as string | undefined;
    const counts = await getCompanyCounts(date);
    res.json(counts);
  } catch (err) {
    logError('GET /api/ai-pulse/companies failed', err);
    res.status(500).json({ error: 'Failed to fetch company counts' });
  }
});

// ── protected update endpoint ─────────────────────────────────────────────────

let pipelineRunning = false;

/**
 * POST /api/ai-pulse/update
 * Protected by CRON_SECRET header.
 * Triggers the full pipeline.
 */
app.post('/api/ai-pulse/update', async (req: Request, res: Response) => {
  const secret = process.env.CRON_SECRET;
  const provided =
    (req.headers['x-cron-secret'] as string | undefined) ||
    (req.headers['authorization'] as string | undefined)?.replace('Bearer ', '');

  if (!secret || provided !== secret) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (pipelineRunning) {
    res.status(409).json({ error: 'Pipeline already running' });
    return;
  }

  // Respond immediately; run pipeline in background
  res.json({ success: true, message: 'Pipeline started' });

  pipelineRunning = true;
  runPipeline()
    .then((stats) => {
      log(`[AI Pulse] Pipeline stats: ${JSON.stringify(stats)}`);
    })
    .catch((err) => {
      logError('Pipeline error', err);
    })
    .finally(() => {
      pipelineRunning = false;
    });
});

/**
 * GET /api/ai-pulse/update (dev convenience)
 * Only available when NODE_ENV=development.
 * Returns stats synchronously for testing.
 */
app.get('/api/ai-pulse/update', async (req: Request, res: Response) => {
  if (process.env.NODE_ENV !== 'development') {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  const secret = process.env.CRON_SECRET;
  const provided = req.query.secret as string;

  if (!secret || provided !== secret) {
    res.status(401).json({ error: 'Unauthorized. Pass ?secret=YOUR_CRON_SECRET' });
    return;
  }

  if (pipelineRunning) {
    res.status(409).json({ error: 'Pipeline already running' });
    return;
  }

  pipelineRunning = true;
  try {
    const stats = await runPipeline();
    res.json({ success: true, ...stats });
  } catch (err: any) {
    logError('Pipeline error (dev run)', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    pipelineRunning = false;
  }
});

// ── health check ─────────────────────────────────────────────────────────────

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'DeepPebble AI Pulse', ts: new Date().toISOString() });
});

// ── 404 ───────────────────────────────────────────────────────────────────────

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found' });
});

// ── error handler ─────────────────────────────────────────────────────────────

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  logError('Unhandled error', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ── server start ──────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  log(`[AI Pulse] Server running on port ${PORT}`);
});

// ── cron scheduler ────────────────────────────────────────────────────────────
// Runs at 00:00, 04:00, 08:00, 12:00, 16:00, 20:00 every day

cron.schedule(
  '0 0,4,8,12,16,20 * * *',
  async () => {
    if (pipelineRunning) {
      log('[AI Pulse] Cron triggered but pipeline already running — skipping');
      return;
    }
    pipelineRunning = true;
    log('[AI Pulse] Cron triggered pipeline');
    try {
      const stats = await runPipeline();
      log(`[AI Pulse] Cron complete: ${JSON.stringify(stats)}`);
    } catch (err) {
      logError('Cron pipeline error', err);
    } finally {
      pipelineRunning = false;
    }
  },
  {
    timezone: 'UTC',
  }
);

log('[AI Pulse] Cron scheduler active — runs at 00:00, 04:00, 08:00, 12:00, 16:00, 20:00 UTC');

export default app;
