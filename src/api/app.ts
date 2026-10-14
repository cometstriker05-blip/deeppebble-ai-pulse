/**
 * Express application: public API, admin API, internal trigger, static assets.
 *
 * Public (CORS-allowed for ALLOWED_ORIGINS, cached):
 *   GET  /api/v1/pulse?hours=24              everything the widget needs, one call
 *   GET  /api/v1/signals?company&category&hours&sort&limit&offset
 *   GET  /api/v1/signals/:id
 *   GET  /api/v1/meta                        companies + categories
 *   GET  /health, /health/ready
 *
 * Admin (Bearer token from POST /api/admin/login):
 *   GET/PATCH/DELETE /api/admin/signals[/:id], POST /api/admin/run,
 *   GET /api/admin/runs, GET /api/admin/sources, POST /api/admin/check-model
 *
 * Internal (Bearer CRON_SECRET):
 *   POST /api/internal/run[?wait=true]
 *
 * Static: /widget/ai-pulse.js, /admin/, / (demo page)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  BREAKING_IMPACT_THRESHOLD, BREAKING_WINDOW_HOURS, CATEGORIES, COMPANIES, COMPANY_IDS, NOTABLE_IMPACT_THRESHOLD,
  pulseStatus, toPublicSignal, type PulseResponse,
} from '../domain.js';
import type { AppContext } from '../context.js';
import { GeminiAnalyzer } from '../ingest/analyzer.js';
import { SOURCES } from '../sources.js';
import { TtlCache } from './cache.js';
import { bearer, issueToken, requireAdmin, safeEqual } from './auth.js';
import { log } from '../logger.js';

const VERSION = '2.0.0';
const here = path.dirname(fileURLToPath(import.meta.url));
// src/api/app.ts → ../../public in dev; dist/server.js → ../public after build
const PUBLIC_DIR =
  [path.resolve(here, '../../public'), path.resolve(here, '../public')].find((p) => fs.existsSync(path.join(p, 'admin'))) ??
  path.resolve('public');

const companyEnum = z.enum(COMPANY_IDS as unknown as [string, ...string[]]);
const categoryEnum = z.enum(CATEGORIES);

const signalsQuery = z.object({
  company: companyEnum.optional(),
  category: categoryEnum.optional(),
  hours: z.coerce.number().int().min(1).max(24 * 30).optional(),
  sort: z.enum(['recent', 'impact']).default('recent'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

const adminSignalsQuery = z.object({
  status: z.enum(['visible', 'hidden', 'all']).default('all'),
  company: companyEnum.optional(),
  q: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const signalPatch = z
  .object({
    headline: z.string().trim().min(3).max(200),
    summary: z.string().trim().min(10).max(1500),
    whyItMatters: z.string().trim().max(1000),
    take: z.string().trim().max(1000),
    company: companyEnum,
    category: categoryEnum,
    impactScore: z.number().int().min(0).max(100),
    isHidden: z.boolean(),
    isPinned: z.boolean(),
  })
  .partial()
  .strict();

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Wrap async handlers so rejections reach the error middleware. */
const ah =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
  return r.data;
}

export function createApp(ctx: AppContext) {
  const { config, store } = ctx;
  const app = express();
  const cache = new TtlCache(60_000);
  ctx.onDataChanged(() => cache.clear());

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render/Railway sit behind one proxy hop

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // widget JS is loaded by the main site
      contentSecurityPolicy: {
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com'],
          'img-src': ["'self'", 'data:'],
          'connect-src': ["'self'"],
          'frame-ancestors': ["'none'"],
        },
      },
    })
  );
  app.use(express.json({ limit: '50kb' }));

  // ── CORS for the public API only ─────────────────────────────────────────
  const allowed = new Set(config.ALLOWED_ORIGINS);
  const publicCors = cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // server-to-server, curl, same-origin
      if (allowed.has(origin.replace(/\/$/, ''))) return cb(null, true);
      if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
      cb(null, false);
    },
    methods: ['GET', 'OPTIONS'],
    maxAge: 86_400,
  });

  const publicLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many login attempts. Try again later.' },
  });

  const publicCache = (res: Response) =>
    res.set('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');

  // ── health ───────────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'deeppebble-ai-pulse', version: VERSION, store: store.kind, uptimeSec: Math.round(process.uptime()) });
  });
  app.get('/health/ready', ah(async (_req, res) => {
    await store.ping();
    res.json({ status: 'ready' });
  }));

  // ── public API ───────────────────────────────────────────────────────────
  const v1 = express.Router();
  v1.use(publicCors, publicLimiter);

  v1.get('/meta', (_req, res) => {
    publicCache(res);
    res.json({ companies: COMPANIES, categories: CATEGORIES });
  });

  v1.get('/pulse', ah(async (req, res) => {
    const { hours } = parse(z.object({ hours: z.coerce.number().int().min(1).max(168).default(24) }), req.query);
    const body = await cache.get(`pulse:${hours}`, async (): Promise<PulseResponse> => {
      let window = hours;
      const minImpact = config.MIN_PUBLIC_IMPACT;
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
    });
    publicCache(res);
    res.json(body);
  }));

  v1.get('/signals', ah(async (req, res) => {
    const q = parse(signalsQuery, req.query);
    const body = await cache.get(`signals:${JSON.stringify(q)}`, async () => {
      const { items, total } = await store.listSignals({
        company: q.company as never, category: q.category, sinceHours: q.hours, sort: q.sort, limit: q.limit, offset: q.offset,
        minImpact: config.MIN_PUBLIC_IMPACT,
      });
      return { items: items.map(toPublicSignal), total, limit: q.limit, offset: q.offset };
    });
    publicCache(res);
    res.json(body);
  }));

  v1.get('/signals/:id', ah(async (req, res) => {
    const s = await store.getSignal(String(req.params.id));
    if (!s || s.isHidden) throw new HttpError(404, 'Signal not found');
    publicCache(res);
    res.json(toPublicSignal(s));
  }));

  app.use('/api/v1', v1);

  // ── internal trigger (external schedulers) ───────────────────────────────
  app.post('/api/internal/run', ah(async (req, res) => {
    const token = bearer(req) ?? (req.headers['x-cron-secret'] as string | undefined);
    if (!config.CRON_SECRET || !token || !safeEqual(token, config.CRON_SECRET)) throw new HttpError(401, 'Unauthorized');
    if (ctx.isRunning()) throw new HttpError(409, 'Pipeline already running');
    if (req.query.wait === 'true') {
      const outcome = await ctx.runPipeline('http');
      res.status(outcome.started ? 200 : 409).json(outcome);
      return;
    }
    void ctx.runPipeline('http').catch((e) => log.error('pipeline (http) crashed', e));
    res.status(202).json({ accepted: true });
  }));

  // ── admin API ────────────────────────────────────────────────────────────
  const admin = express.Router();

  admin.post('/login', loginLimiter, ah(async (req, res) => {
    const { password } = parse(z.object({ password: z.string().min(1).max(200) }), req.body);
    if (!config.ADMIN_PASSWORD || !config.ADMIN_SESSION_SECRET) {
      throw new HttpError(503, 'Admin is not configured (set ADMIN_PASSWORD and ADMIN_SESSION_SECRET)');
    }
    if (!safeEqual(password, config.ADMIN_PASSWORD)) {
      log.warn('admin login failed', { ip: req.ip });
      throw new HttpError(401, 'Wrong password');
    }
    res.json(issueToken(config.ADMIN_SESSION_SECRET));
  }));

  admin.use(requireAdmin(config.ADMIN_SESSION_SECRET));
  admin.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  admin.get('/session', (_req, res) => {
    res.json({ ok: true, store: store.kind, analyzer: ctx.analyzer.name });
  });

  admin.get('/signals', ah(async (req, res) => {
    const q = parse(adminSignalsQuery, req.query);
    const result = await store.listSignals({
      includeHidden: q.status !== 'visible',
      onlyHidden: q.status === 'hidden',
      company: q.company as never,
      search: q.q,
      limit: q.limit,
      offset: q.offset,
    });
    res.json(result);
  }));

  admin.patch('/signals/:id', ah(async (req, res) => {
    const patch = parse(signalPatch, req.body);
    const updated = await store.updateSignal(String(req.params.id), patch as never);
    if (!updated) throw new HttpError(404, 'Signal not found');
    ctx.notifyDataChanged();
    log.info('admin updated signal', { id: updated.id, fields: Object.keys(patch) });
    res.json(updated);
  }));

  admin.delete('/signals/:id', ah(async (req, res) => {
    const ok = await store.deleteSignal(String(req.params.id));
    if (!ok) throw new HttpError(404, 'Signal not found');
    ctx.notifyDataChanged();
    log.info('admin deleted signal', { id: req.params.id });
    res.status(204).end();
  }));

  admin.post('/run', ah(async (_req, res) => {
    if (ctx.isRunning()) throw new HttpError(409, 'Pipeline already running');
    void ctx.runPipeline('admin').catch((e) => log.error('pipeline (admin) crashed', e));
    res.status(202).json({ accepted: true });
  }));

  admin.get('/runs', ah(async (req, res) => {
    const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }), req.query);
    res.json({ items: await store.listRuns(limit), running: ctx.isRunning() });
  }));

  admin.get('/sources', ah(async (_req, res) => {
    const [last] = (await store.listRuns(10)).filter((r) => r.status !== 'running');
    const results = new Map<string, unknown>(
      ((last?.stats.sourceResults as { sourceId: string }[] | undefined) ?? []).map((r) => [r.sourceId, r])
    );
    res.json({
      lastRunAt: last?.startedAt ?? null,
      items: SOURCES.map((s) => ({ ...s, lastResult: results.get(s.id) ?? null })),
    });
  }));

  admin.post('/check-model', ah(async (_req, res) => {
    if (!(ctx.analyzer instanceof GeminiAnalyzer)) {
      res.json({ ok: false, model: ctx.analyzer.name, detail: 'GEMINI_API_KEY is not set; using the mock analyzer.' });
      return;
    }
    res.json(await ctx.analyzer.ping());
  }));

  app.use('/api/admin', admin);

  // ── static: widget, admin UI, demo page ──────────────────────────────────
  app.use(
    '/widget',
    express.static(path.join(PUBLIC_DIR, 'widget'), {
      setHeaders: (res) => res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400'),
    })
  );
  app.use('/admin', express.static(path.join(PUBLIC_DIR, 'admin'), { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  app.use(express.static(PUBLIC_DIR, { index: 'index.html', extensions: ['html'] }));

  // ── 404 + errors ─────────────────────────────────────────────────────────
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: (err as Error).message || 'Bad request' });
      return;
    }
    log.error('unhandled request error', err, { path: req.path });
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
