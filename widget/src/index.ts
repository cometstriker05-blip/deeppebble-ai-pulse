/**
 * DeepPebble AI Pulse: embeddable radar widget.
 *
 * Plain HTML:
 *   <div data-ai-pulse data-api="https://pulse-api.example.com"></div>
 *   <script src="https://pulse-api.example.com/widget/ai-pulse.js" defer></script>
 *
 * Programmatic (React/Next.js):
 *   const handle = window.DeepPebbleAIPulse.mount(el, { apiBase, hours: 24 });
 *   handle.destroy();
 *
 * Rendering is isolated in Shadow DOM. The drawer/overlay lives in a second
 * shadow host on <body> so host-page transforms/overflow can't clip it.
 */

import { COMPANIES, type CompanyId, type PublicSignal, type PulseResponse } from '../../src/domain.js';
import { CSS } from './styles.js';

export interface PulseOptions {
  /** Backend origin, e.g. https://pulse-api.deeppebbletech.in. Defaults to the script's origin. */
  apiBase?: string;
  /** Time window in hours (1-168). Default 24. */
  hours?: number;
  /** Show the heading block above the radar. Default true. */
  hero?: boolean;
  /** Paint the dark gradient background. Default true. */
  background?: boolean;
  /** Auto-refresh interval in minutes (0 = off). Default 10. */
  refreshMinutes?: number;
  /** Inject the Plus Jakarta Sans font link into <head>. Default true. */
  loadFont?: boolean;
  /** Override heading copy. */
  title?: string;
  highlight?: string;
  subtitle?: string;
}

export interface PulseHandle {
  refresh(): Promise<void>;
  destroy(): void;
}

const VERSION = '2.0.0';
const BRAND_TAKE = 'Deeppebbletech Take';
const SCRIPT_ORIGIN = (() => {
  try {
    const src = (document.currentScript as HTMLScriptElement | null)?.src;
    return src ? new URL(src).origin : '';
  } catch {
    return '';
  }
})();

const esc = (t: unknown) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');
const hoursSince = (iso: string) => Math.max(0, (Date.now() - Date.parse(iso)) / 3_600_000);
function ago(iso: string): string {
  const h = hoursSince(iso);
  if (h < 1) return 'Just now';
  if (h < 48) return `${Math.floor(h)}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
const windowLabel = (h: number) => (h % 24 === 0 && h > 24 ? `LAST ${h / 24} DAYS` : `LAST ${h} HOURS`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function ensureFont() {
  if (document.querySelector('link[data-ai-pulse-font]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
  l.setAttribute('data-ai-pulse-font', '');
  document.head.appendChild(l);
}

function makeShadow(host: HTMLElement): ShadowRoot {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  root.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);
  return root;
}

type NodeState = {
  co: (typeof COMPANIES)[number];
  el: HTMLButtonElement;
  tip: HTMLElement;
  hover: boolean;
  f: number; x: number; y: number; vx: number; vy: number; tx: number; ty: number;
  ang: number; w: number; r: number; pr: number; pw: number;
};

export function mount(host: HTMLElement, options: PulseOptions = {}): PulseHandle {
  const opts = {
    apiBase: (options.apiBase || SCRIPT_ORIGIN || '').replace(/\/$/, ''),
    hours: Math.min(168, Math.max(1, Math.round(options.hours ?? 24))),
    hero: options.hero ?? true,
    background: options.background ?? true,
    refreshMinutes: options.refreshMinutes ?? 10,
    loadFont: options.loadFont ?? true,
    title: options.title ?? 'AI Pulse:',
    highlight: options.highlight ?? 'what’s moving AI today?',
    subtitle:
      options.subtitle ??
      'We read the major labs and newsrooms every four hours, merge the duplicates, and show only what matters.',
  };
  if (opts.loadFont) ensureFont();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanups: (() => void)[] = [];

  // ── main shadow root ──────────────────────────────────────────────────────
  const shadow = makeShadow(host);
  const root = document.createElement('section');
  root.className = `root loading${opts.background ? ' bg' : ''}`;
  root.setAttribute('aria-label', 'AI Pulse: live AI industry signals');
  root.innerHTML = `
    <div class="dots" aria-hidden="true">${Array.from({ length: 28 }, () =>
      `<i style="left:${Math.random() * 100}%;top:${Math.random() * 100}%;--t:${4 + Math.random() * 6}s"></i>`).join('')}</div>
    <div class="wrap">
      ${opts.hero ? `<div class="kick"><b></b>Live from the AI industry</div>
      <h1>${esc(opts.title)} <span>${esc(opts.highlight)}</span></h1>
      <p class="sub">${esc(opts.subtitle)}</p>` : ''}
      <div class="stage" role="group" aria-label="AI Pulse radar. Select a company to see its latest signals.">
        <div class="aura"></div>
        <div class="center"><div class="c1">AI PULSE</div><div class="c2" data-s="">SYNCING</div><div class="c3"></div>
          <div class="brk" hidden>BREAKING</div></div>
      </div>
      <div class="total"><strong>0</strong><span></span></div>
      <p class="msg" hidden></p>
      <p class="note">Summaries are AI-generated from the original sources; “${BRAND_TAKE}” is our own analysis. <span class="upd"></span></p>
    </div>`;
  shadow.appendChild(root);
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const stage = $('.stage');
  const center = { status: $('.c2'), window: $('.c3'), breaking: $('.brk') };
  const totalEl = $('.total strong');
  const totalLbl = $('.total span');
  const msgEl = $('.msg');
  const updEl = $('.upd');

  // ── overlay (drawer) in its own shadow host on <body> ─────────────────────
  const overlayHost = document.createElement('div');
  overlayHost.setAttribute('data-ai-pulse-overlay', '');
  document.body.appendChild(overlayHost);
  cleanups.push(() => overlayHost.remove());
  const oshadow = makeShadow(overlayHost);
  const overlay = document.createElement('div');
  overlay.innerHTML = `<div class="veil"></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dt" aria-hidden="true">
      <div class="dh"><div><h2 id="dt"></h2><p class="dc"></p></div><button class="x" type="button">Close</button></div>
      <div class="body"></div>
    </aside>`;
  oshadow.appendChild(overlay);
  const veil = overlay.querySelector('.veil') as HTMLElement;
  const drawer = overlay.querySelector('.drawer') as HTMLElement;
  const dBody = overlay.querySelector('.body') as HTMLElement;
  const dTitle = overlay.querySelector('#dt') as HTMLElement;
  const dCount = overlay.querySelector('.dc') as HTMLElement;
  const closeBtn = overlay.querySelector('.x') as HTMLButtonElement;

  // ── state ─────────────────────────────────────────────────────────────────
  let data: PulseResponse | null = null;
  let byCompany = new Map<CompanyId, PublicSignal[]>();
  let current: CompanyId | null = null;
  let opener: HTMLElement | null = null;
  let destroyed = false;

  // ── nodes ─────────────────────────────────────────────────────────────────
  const step = 360 / COMPANIES.length;
  const nodes: NodeState[] = COMPANIES.map((co, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'node';
    el.style.setProperty('--c', co.color);
    el.innerHTML = `<span class="float"><span class="orb">·</span><span class="lab">${esc(co.label.toUpperCase())}</span></span>
      <span class="tip" role="presentation"></span>`;
    const n: NodeState = {
      co, el, tip: el.querySelector('.tip') as HTMLElement, hover: false,
      f: 1, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0,
      ang: ((-90 + i * step) * Math.PI) / 180, w: (i % 2 ? -1 : 1) * (0.04 + 0.008 * i), r: 0.74, pr: i * 1.9, pw: i * 2.3,
    };
    const fit = () => {
      const t = n.tip;
      t.classList.toggle('below', el.getBoundingClientRect().top < 170);
      t.style.setProperty('--sh', '0px');
      const r = t.getBoundingClientRect();
      const w = innerWidth;
      t.style.setProperty('--sh', `${r.left < 8 ? 8 - r.left : r.right > w - 8 ? w - 8 - r.right : 0}px`);
    };
    el.addEventListener('pointerenter', () => { n.hover = true; fit(); });
    el.addEventListener('pointerleave', () => { n.hover = false; });
    el.addEventListener('focus', () => { n.hover = true; fit(); });
    el.addEventListener('blur', () => { n.hover = false; });
    el.addEventListener('click', () => openDrawer(co.id, el));
    stage.appendChild(el);
    return n;
  });

  function paintNodes() {
    for (const n of nodes) {
      const list = byCompany.get(n.co.id) ?? [];
      const top = list[0];
      const maxI = list.reduce((m, s) => Math.max(m, s.impact), 0);
      const fresh = top ? hoursSince(top.publishedAt) < 6 : false;
      const g = list.length ? Math.min(1, (maxI / 100) * (fresh ? 1 : 0.75)) : 0;
      n.el.classList.toggle('hot', maxI >= 85 && fresh);
      n.el.toggleAttribute('data-empty', list.length === 0);
      n.el.style.setProperty('--g', g.toFixed(2));
      n.el.style.setProperty('--k', (0.88 + 0.08 * Math.min(list.length, 4)).toFixed(2));
      n.el.setAttribute('aria-label', `${n.co.full}: ${plural(list.length, 'signal')}. Open details.`);
      (n.el.querySelector('.orb') as HTMLElement).textContent = String(list.length);
      n.tip.innerHTML = `<b>${esc(n.co.full.toUpperCase())}</b><em>${plural(list.length, 'Signal')}</em>${
        top ? `<small>Latest:</small><p>${esc(top.headline)}</p>` : '<small>Nothing in this window yet</small>'}`;
    }
  }

  // ── layout / animation ────────────────────────────────────────────────────
  let W = 0, H = 0, minD = 90, cs = 150, mx = 48, my = 44, first = true;
  function measure() {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height; cs = Math.min(W, H) * 0.26;
    stage.style.setProperty('--cs', `${cs}px`);
    minD = Math.max(66, Math.min(100, W * 0.105));
    mx = Math.min(54, W * 0.12);
    my = Math.max(38, Math.min(56, H * 0.09));
    first = true;
  }
  function place(dt: number) {
    const cx = W / 2, cy = H / 2, ax = cx - mx, ay = cy - my;
    for (const n of nodes) {
      n.ang += dt * n.w * n.f; n.pr += dt * 0.11 * n.f; n.pw += dt * 0.23 * n.f;
      const rn = n.r + 0.16 * Math.sin(n.pr);
      n.tx = cx + rn * ax * Math.cos(n.ang) + Math.sin(n.pw) * 10;
      n.ty = cy + rn * ay * Math.sin(n.ang) + Math.cos(n.pw * 1.3) * 10;
    }
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!;
        let dx = a.tx - cx, dy = a.ty - cy, d = Math.hypot(dx, dy) || 1;
        const mc = cs / 2 + 44;
        if (d < mc) { a.tx = cx + (dx / d) * mc; a.ty = cy + (dy / d) * mc; }
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!;
          dx = b.tx - a.tx; dy = b.ty - a.ty; d = Math.hypot(dx, dy) || 1;
          if (d < minD) { const p = (minD - d) / 2 / d; a.tx -= dx * p; a.ty -= dy * p; b.tx += dx * p; b.ty += dy * p; }
        }
        a.tx = Math.max(mx, Math.min(W - mx, a.tx));
        a.ty = Math.max(my, Math.min(H - my, a.ty));
      }
    }
    for (const n of nodes) {
      if (first) { n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; }
      else {
        n.vx += ((n.tx - n.x) * 12 - n.vx * 6.9) * dt; n.vy += ((n.ty - n.y) * 12 - n.vy * 6.9) * dt;
        n.x += n.vx * dt; n.y += n.vy * dt;
      }
      n.el.style.transform = `translate3d(${n.x.toFixed(2)}px,${n.y.toFixed(2)}px,0) translate(-50%,-50%)`;
    }
    first = false;
  }
  let last = 0, raf = 0, onScreen = true;
  function loop(t: number) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    const slow = drawer.classList.contains('on') ? 0.12 : 1;
    for (const n of nodes) n.f += ((n.hover ? 0.04 : slow) - n.f) * Math.min(1, dt * 3);
    place(dt);
    raf = requestAnimationFrame(loop);
  }
  function start() {
    cancelAnimationFrame(raf);
    if (reduce || !onScreen || destroyed) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
  measure(); place(0); start();
  const ro = new ResizeObserver(() => { measure(); place(0); start(); });
  ro.observe(stage);
  const io = new IntersectionObserver((e) => { onScreen = e[0]!.isIntersecting; if (onScreen) start(); else cancelAnimationFrame(raf); });
  io.observe(stage);
  cleanups.push(() => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); });

  // ── summary paint ─────────────────────────────────────────────────────────
  let shownTotal = 0;
  function paintSummary() {
    if (!data) return;
    root.classList.remove('loading');
    center.status.textContent = data.status;
    center.status.dataset.s = data.status;
    center.window.textContent = data.window.hours <= 24 ? 'TODAY' : windowLabel(data.window.hours);
    center.breaking.hidden = !data.breaking;
    totalLbl.textContent = `SIGNALS · ${windowLabel(data.window.hours)}`;
    const target = data.totals.signals;
    if (reduce) totalEl.textContent = String(target);
    else {
      const from = shownTotal, t0 = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / 900);
        totalEl.textContent = String(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3))));
        if (p < 1 && !destroyed) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    shownTotal = target;
    msgEl.hidden = target > 0;
    if (!target) msgEl.textContent = 'No major AI signals detected in this window yet. Check back soon.';
    updEl.textContent = data.lastUpdatedAt ? `Last updated ${ago(data.lastUpdatedAt).toLowerCase()}.` : '';
  }

  function showError() {
    root.classList.remove('loading');
    center.status.textContent = 'OFFLINE';
    msgEl.hidden = false;
    msgEl.innerHTML = 'The pulse is temporarily unavailable. <button type="button">Retry</button>';
    msgEl.querySelector('button')!.addEventListener('click', () => {
      msgEl.textContent = 'Retrying…';
      void refresh();
    });
  }

  // ── drawer ────────────────────────────────────────────────────────────────
  function listView(id: CompanyId) {
    current = id;
    const co = COMPANIES.find((c) => c.id === id)!;
    const list = byCompany.get(id) ?? [];
    drawer.style.setProperty('--c', co.color);
    dTitle.textContent = co.full.toUpperCase();
    dCount.textContent = `${plural(list.length, 'SIGNAL').toUpperCase()} · ${windowLabel(data?.window.hours ?? opts.hours)}`;
    dBody.innerHTML = list.length
      ? list.map((s, i) => `<button class="sig" type="button" data-id="${esc(s.id)}" style="--c:${co.color};--i:${i}">
          <div class="n"><span>${String(i + 1).padStart(2, '0')}</span><span>${esc(s.category)}</span></div>
          <h3>${esc(s.headline)}</h3>
          <div class="meta"><span>${esc(s.source.name)}</span><span>${ago(s.publishedAt)}</span></div>
          <div class="bar" aria-hidden="true"><i style="width:${s.impact}%"></i></div></button>`).join('')
      : '<p class="empty">No signals for this company in the current window.</p>';
    dBody.scrollTop = 0;
  }

  function detailView(sid: string) {
    const s = data?.signals.find((x) => x.id === sid);
    if (!s) return;
    const co = COMPANIES.find((c) => c.id === s.company)!;
    dBody.innerHTML = `<button class="back" type="button">← Back to ${esc(co.label)}</button>
      <article class="det">
        <div class="when" style="--i:0">${esc(co.full)} · ${ago(s.publishedAt)}</div>
        <h3 style="--i:1">${esc(s.headline)}</h3>
        <div class="tags" style="--i:2"><span class="tag imp">IMPACT ${s.impact}</span><span class="tag">${esc(s.category)}</span>${
          s.trend === 'up' ? '<span class="tag">↗ RISING</span>' : s.trend === 'watch' ? '<span class="tag">◉ WATCH</span>' : ''}</div>
        <div class="sec" style="--i:3"><h4>WHAT HAPPENED</h4><p>${esc(s.summary)}</p></div>
        ${s.whyItMatters ? `<div class="sec" style="--i:4"><h4>WHY IT MATTERS</h4><p>${esc(s.whyItMatters)}</p></div>` : ''}
        <div class="sec" style="--i:5"><h4>WHO IT AFFECTS</h4><div class="chips">${s.audiences.map((g) => `<span>${esc(g)}</span>`).join('')}</div></div>
        ${s.take ? `<div class="sec take" style="--i:6"><h4>${BRAND_TAKE.toUpperCase()}</h4><p>${esc(s.take)}</p><small>Our analysis, not part of the original report.</small></div>` : ''}
        <div class="src" style="--i:7"><div>Source: <b>${esc(s.source.name)}</b><small>Summary is AI-generated from the original.</small></div>
          <a class="read" href="${esc(safeUrl(s.source.url))}" target="_blank" rel="noopener noreferrer">Read original</a></div>
      </article>`;
    dBody.scrollTop = 0;
    const back = dBody.querySelector('.back') as HTMLButtonElement;
    back.focus();
    back.addEventListener('click', () => {
      if (!current) return;
      listView(current);
      (dBody.querySelector(`[data-id="${CSS_escape(sid)}"]`) as HTMLElement | null)?.focus();
    });
  }
  const CSS_escape = (v: string) => (window.CSS?.escape ? window.CSS.escape(v) : v.replace(/"/g, '\\"'));

  dBody.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('.sig') as HTMLElement | null;
    if (b?.dataset.id) detailView(b.dataset.id);
  });

  function openDrawer(id: CompanyId, from: HTMLElement) {
    opener = from;
    listView(id);
    const orb = from.querySelector('.orb') as HTMLElement;
    orb.insertAdjacentHTML('beforeend', '<i class="bz"></i>');
    setTimeout(() => orb.querySelector('.bz')?.remove(), 900);
    const dr = drawer.getBoundingClientRect(), nr = from.getBoundingClientRect();
    const cx = nr.left + nr.width / 2, cy = nr.top + nr.height / 2;
    drawer.style.setProperty('--ox', `${cx - dr.left}px`);
    drawer.style.setProperty('--oy', `${cy - dr.top}px`);
    veil.style.setProperty('--vx', `${cx}px`);
    veil.style.setProperty('--vy', `${cy}px`);
    veil.style.setProperty('--c', drawer.style.getPropertyValue('--c'));
    drawer.classList.add('on');
    veil.classList.add('on');
    drawer.setAttribute('aria-hidden', 'false');
    closeBtn.focus({ preventScroll: true });
    document.documentElement.style.overflow = 'hidden';
  }
  function closeDrawer() {
    if (!drawer.classList.contains('on')) return;
    drawer.classList.remove('on');
    veil.classList.remove('on');
    drawer.setAttribute('aria-hidden', 'true');
    document.documentElement.style.overflow = '';
    current = null;
    opener?.focus();
  }
  closeBtn.addEventListener('click', closeDrawer);
  veil.addEventListener('click', closeDrawer);
  const onKey = (e: KeyboardEvent) => {
    if (!drawer.classList.contains('on')) return;
    if (e.key === 'Escape') closeDrawer();
    if (e.key === 'Tab') {
      const f = [...drawer.querySelectorAll<HTMLElement>('button,a[href]')];
      if (!f.length) return;
      const a = f[0]!, z = f[f.length - 1]!;
      const active = oshadow.activeElement;
      if (e.shiftKey && active === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && active === z) { e.preventDefault(); a.focus(); }
    }
  };
  addEventListener('keydown', onKey);
  cleanups.push(() => { removeEventListener('keydown', onKey); if (drawer.classList.contains('on')) document.documentElement.style.overflow = ''; });

  // ── data ──────────────────────────────────────────────────────────────────
  let inflight: Promise<void> | null = null;
  let retried = false;
  async function refresh(): Promise<void> {
    if (inflight) return inflight;
    inflight = (async () => {
      // A sleeping (free-tier) server can take ~30-60s to answer the first request
      const slow = setTimeout(() => {
        if (data || destroyed) return;
        msgEl.hidden = false;
        msgEl.textContent = 'Waking up the pulse… this can take up to a minute.';
      }, 4000);
      try {
        const res = await fetch(`${opts.apiBase}/api/v1/pulse?hours=${opts.hours}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(90_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next = (await res.json()) as PulseResponse;
        if (destroyed) return;
        data = next;
        byCompany = new Map(COMPANIES.map((c) => [c.id, [] as PublicSignal[]]));
        for (const s of next.signals) byCompany.get(s.company)?.push(s);
        paintNodes();
        paintSummary();
        if (current && drawer.classList.contains('on') && !dBody.querySelector('.det')) listView(current);
      } catch (err) {
        console.warn('[AI Pulse] could not load data:', err);
        if (!data && !destroyed) {
          if (!retried) {
            retried = true;
            setTimeout(() => void refresh(), 5000);
          } else showError();
        }
      } finally {
        clearTimeout(slow);
        inflight = null;
      }
    })();
    return inflight;
  }

  paintNodes();
  void refresh();
  if (opts.refreshMinutes > 0) {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, opts.refreshMinutes * 60_000);
    cleanups.push(() => clearInterval(timer));
  }

  return {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cleanups.forEach((fn) => fn());
      shadow.innerHTML = '';
    },
  };
}

// ── auto-mount for plain HTML embeds ────────────────────────────────────────
function autoMount() {
  document.querySelectorAll<HTMLElement>('[data-ai-pulse]:not([data-ai-pulse-mounted])').forEach((el) => {
    el.setAttribute('data-ai-pulse-mounted', '');
    const d = el.dataset;
    mount(el, {
      apiBase: d.api,
      hours: d.hours ? Number(d.hours) : undefined,
      hero: d.hero !== 'false',
      background: d.background !== 'false',
      refreshMinutes: d.refresh ? Number(d.refresh) : undefined,
      loadFont: d.font !== 'false',
      title: d.title,
      highlight: d.highlight,
      subtitle: d.subtitle,
    });
  });
}

declare global {
  interface Window {
    DeepPebbleAIPulse?: { mount: typeof mount; version: string };
  }
}
window.DeepPebbleAIPulse = { mount, version: VERSION };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, { once: true });
else autoMount();
