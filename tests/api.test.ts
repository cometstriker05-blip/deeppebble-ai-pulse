import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/api/app.js';
import { createContext, type AppContext } from '../src/context.js';
import { MockAnalyzer } from '../src/ingest/analyzer.js';
import { MemoryStore } from '../src/store/memory.js';
import { seedSampleSignals } from '../src/store/seed.js';
import { testConfig } from './helpers.js';

let ctx: AppContext;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const store = new MemoryStore();
  await seedSampleSignals(store);
  ctx = await createContext(testConfig(), { store, analyzer: new MockAnalyzer(), sources: [] });
  app = createApp(ctx);
});

async function login() {
  const r = await request(app).post('/api/admin/login').send({ password: 'correct-horse-battery' });
  expect(r.status).toBe(200);
  return r.body.token as string;
}

describe('public API', () => {
  it('GET /api/v1/pulse returns the full widget payload', async () => {
    const r = await request(app).get('/api/v1/pulse?hours=24');
    expect(r.status).toBe(200);
    expect(r.body.companies).toHaveLength(8);
    expect(r.body.totals.signals).toBe(r.body.signals.length);
    expect(r.body.breaking).toBe(true);
    expect(r.headers['cache-control']).toContain('max-age=60');
    expect(r.body.signals[0]).not.toHaveProperty('relevanceScore');
  });

  it('hides low-impact signals publicly unless pinned', async () => {
    const store = new MemoryStore();
    await seedSampleSignals(store);
    const c = await createContext(testConfig({ MIN_PUBLIC_IMPACT: '70' }), { store, analyzer: new MockAnalyzer(), sources: [] });
    const a = createApp(c);
    const r = await request(a).get('/api/v1/pulse');
    expect(r.body.signals.every((s: { impact: number }) => s.impact >= 70)).toBe(true);
    const low = (await store.listSignals({ limit: 50 })).items.find((s) => s.impactScore < 70)!;
    await store.updateSignal(low.id, { isPinned: true });
    c.notifyDataChanged();
    const after = await request(a).get('/api/v1/pulse');
    expect(after.body.signals[0].id).toBe(low.id);
  });

  it('validates query params', async () => {
    expect((await request(app).get('/api/v1/pulse?hours=9999')).status).toBe(400);
    expect((await request(app).get('/api/v1/signals?company=apple')).status).toBe(400);
  });

  it('filters signals and 404s unknown ids', async () => {
    const r = await request(app).get('/api/v1/signals?company=openai&limit=5');
    expect(r.body.items.every((s: { company: string }) => s.company === 'openai')).toBe(true);
    expect((await request(app).get('/api/v1/signals/nope')).status).toBe(404);
  });

  it('only allows configured origins', async () => {
    const ok = await request(app).get('/api/v1/meta').set('Origin', 'https://deeppebbletech.in');
    expect(ok.headers['access-control-allow-origin']).toBe('https://deeppebbletech.in');
    const bad = await request(app).get('/api/v1/meta').set('Origin', 'https://evil.test');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves health', async () => {
    expect((await request(app).get('/health')).body.status).toBe('ok');
    expect((await request(app).get('/health/ready')).status).toBe(200);
  });
});

describe('admin API', () => {
  it('requires a valid token', async () => {
    expect((await request(app).get('/api/admin/signals')).status).toBe(401);
    expect((await request(app).post('/api/admin/login').send({ password: 'wrong' })).status).toBe(401);
  });

  it('hides, pins and edits signals; hidden signals leave the public API', async () => {
    const token = await login();
    const auth = { Authorization: `Bearer ${token}` };
    const list = await request(app).get('/api/admin/signals').set(auth);
    const target = list.body.items.at(-1);

    const pinned = await request(app).patch(`/api/admin/signals/${target.id}`).set(auth).send({ isPinned: true });
    expect(pinned.body.isPinned).toBe(true);
    const pulse = await request(app).get('/api/v1/pulse');
    expect(pulse.body.signals[0].id).toBe(target.id); // pinned first; cache cleared by the edit

    await request(app).patch(`/api/admin/signals/${target.id}`).set(auth).send({ isHidden: true });
    expect((await request(app).get(`/api/v1/signals/${target.id}`)).status).toBe(404);

    const edited = await request(app).patch(`/api/admin/signals/${target.id}`).set(auth).send({ headline: 'Edited headline' });
    expect(edited.body).toMatchObject({ headline: 'Edited headline', editedByAdmin: true });

    expect((await request(app).patch(`/api/admin/signals/${target.id}`).set(auth).send({ impactScore: 500 })).status).toBe(400);
    expect((await request(app).patch(`/api/admin/signals/${target.id}`).set(auth).send({ articleKey: 'x' })).status).toBe(400);
  });

  it('deletes signals', async () => {
    const auth = { Authorization: `Bearer ${await login()}` };
    const { body } = await request(app).get('/api/admin/signals?limit=1').set(auth);
    expect((await request(app).delete(`/api/admin/signals/${body.items[0].id}`).set(auth)).status).toBe(204);
    expect((await request(app).delete(`/api/admin/signals/${body.items[0].id}`).set(auth)).status).toBe(404);
  });

  it('lists sources and runs', async () => {
    const auth = { Authorization: `Bearer ${await login()}` };
    expect((await request(app).get('/api/admin/sources').set(auth)).body.items.length).toBeGreaterThan(10);
    expect((await request(app).get('/api/admin/runs').set(auth)).body).toMatchObject({ items: [], running: false });
  });
});

describe('internal trigger', () => {
  it('requires the cron secret and runs the pipeline', async () => {
    expect((await request(app).post('/api/internal/run')).status).toBe(401);
    const r = await request(app).post('/api/internal/run?wait=true').set('Authorization', 'Bearer cron-secret-cron-secret-123');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ started: true, status: 'succeeded' });
  });
});
