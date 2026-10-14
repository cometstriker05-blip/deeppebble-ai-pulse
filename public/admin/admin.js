// AI Pulse admin UI. Token lives in sessionStorage (cleared when the tab closes).
const TOKEN_KEY = 'aiPulseAdminToken';
const PAGE = 25;
const $ = (id) => document.getElementById(id);

let token = null;
try { token = sessionStorage.getItem(TOKEN_KEY); } catch {}
let meta = { companies: [], categories: [] };
let page = 0;
let total = 0;
let rows = [];
let runsTimer = null;

// ── helpers ─────────────────────────────────────────────────────────────────
function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function ago(iso) {
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m ago`;
  if (h < 48) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
let toastTimer;
function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast on${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 4500);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path !== '/api/admin/login') {
    logout('Session expired. Please sign in again.');
    throw new Error('Unauthorized');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ── auth ────────────────────────────────────────────────────────────────────
function showLogin(msg = '') {
  $('app').hidden = true;
  $('login').hidden = false;
  $('loginErr').textContent = msg;
  $('pw').focus();
}
function logout(msg) {
  token = null;
  try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
  clearInterval(runsTimer);
  showLogin(msg);
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    const r = await api('/api/admin/login', { method: 'POST', body: { password: $('pw').value } });
    token = r.token;
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch {}
    $('pw').value = '';
    await start();
  } catch (err) {
    $('loginErr').textContent = err.message;
  }
});
$('logoutBtn').addEventListener('click', () => logout());

// ── tabs ────────────────────────────────────────────────────────────────────
document.querySelectorAll('[data-tab]').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    for (const name of ['signals', 'runs', 'sources']) $(`tab-${name}`).hidden = name !== b.dataset.tab;
    if (b.dataset.tab === 'runs') loadRuns();
    if (b.dataset.tab === 'sources') loadSources();
  })
);

// ── signals ─────────────────────────────────────────────────────────────────
const companyLabel = (id) => meta.companies.find((c) => c.id === id)?.label ?? id;

async function loadSignals() {
  const params = new URLSearchParams({ status: $('fStatus').value, limit: PAGE, offset: page * PAGE });
  if ($('fCompany').value) params.set('company', $('fCompany').value);
  if ($('q').value.trim()) params.set('q', $('q').value.trim());
  try {
    const r = await api(`/api/admin/signals?${params}`);
    rows = r.items;
    total = r.total;
    renderSignals();
  } catch (err) {
    if (err.message !== 'Unauthorized') toast(err.message, true);
  }
}

function renderSignals() {
  $('sigCount').textContent = `${total} signal${total === 1 ? '' : 's'}`;
  $('sigRows').innerHTML = rows.length
    ? rows.map((s) => `
      <tr class="${s.isHidden ? 'hidden' : ''}" data-id="${esc(s.id)}">
        <td><div class="h">${esc(s.headline)}</div>
          <div class="s">${esc(s.sourceName)} · <a href="${esc(/^https?:/.test(s.sourceUrl) ? s.sourceUrl : '#')}" target="_blank" rel="noopener noreferrer">original</a> · ${esc(s.category)}
          ${s.editedByAdmin ? ' <span class="badge edited">edited</span>' : ''}</div></td>
        <td>${esc(companyLabel(s.company))}</td>
        <td>${s.impactScore}</td>
        <td title="${esc(s.publishedAt)}">${ago(s.publishedAt)}</td>
        <td><button class="switch" role="switch" aria-label="Pinned" aria-checked="${s.isPinned}" data-act="pin"></button></td>
        <td><button class="switch" role="switch" aria-label="Visible" aria-checked="${!s.isHidden}" data-act="hide"></button></td>
        <td><div class="rowActions"><button data-act="edit" type="button">Edit</button><button class="danger" data-act="del" type="button">Delete</button></div></td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="hint">No signals match. Run the pipeline or change the filters.</td></tr>';
  const pages = Math.max(1, Math.ceil(total / PAGE));
  $('pageInfo').textContent = `Page ${page + 1} of ${pages}`;
  $('prev').disabled = page === 0;
  $('next').disabled = page + 1 >= pages;
}

$('sigRows').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.closest('tr').dataset.id;
  const s = rows.find((r) => r.id === id);
  if (!s) return;
  const act = btn.dataset.act;
  try {
    if (act === 'pin') {
      await api(`/api/admin/signals/${id}`, { method: 'PATCH', body: { isPinned: !s.isPinned } });
      toast(s.isPinned ? 'Unpinned' : 'Pinned to the top');
    } else if (act === 'hide') {
      await api(`/api/admin/signals/${id}`, { method: 'PATCH', body: { isHidden: !s.isHidden } });
      toast(s.isHidden ? 'Now visible on the site' : 'Hidden from the site');
    } else if (act === 'edit') {
      return openEdit(s);
    } else if (act === 'del') {
      if (!confirm(`Delete "${s.headline}" permanently?\n\nTip: "Visible" off hides it without deleting.`)) return;
      await api(`/api/admin/signals/${id}`, { method: 'DELETE' });
      toast('Deleted');
    }
    await loadSignals();
  } catch (err) {
    if (err.message !== 'Unauthorized') toast(err.message, true);
  }
});

let searchTimer;
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page = 0; loadSignals(); }, 300); });
$('fStatus').addEventListener('change', () => { page = 0; loadSignals(); });
$('fCompany').addEventListener('change', () => { page = 0; loadSignals(); });
$('prev').addEventListener('click', () => { page = Math.max(0, page - 1); loadSignals(); });
$('next').addEventListener('click', () => { page++; loadSignals(); });

// ── edit dialog ─────────────────────────────────────────────────────────────
let editing = null;
function openEdit(s) {
  editing = s;
  const f = $('editForm');
  for (const k of ['headline', 'summary', 'whyItMatters', 'take', 'company', 'category', 'impactScore']) f.elements[k].value = s[k];
  $('editDlg').showModal();
}
$('editCancel').addEventListener('click', () => $('editDlg').close());
$('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {};
  for (const k of ['headline', 'summary', 'whyItMatters', 'take', 'company', 'category']) {
    if (f.elements[k].value !== editing[k]) body[k] = f.elements[k].value;
  }
  const impact = Number(f.elements.impactScore.value);
  if (impact !== editing.impactScore) body.impactScore = impact;
  if (!Object.keys(body).length) return $('editDlg').close();
  try {
    await api(`/api/admin/signals/${editing.id}`, { method: 'PATCH', body });
    $('editDlg').close();
    toast('Saved');
    await loadSignals();
  } catch (err) {
    toast(err.message, true);
  }
});

// ── runs ────────────────────────────────────────────────────────────────────
async function loadRuns() {
  try {
    const r = await api('/api/admin/runs?limit=30');
    $('runRows').innerHTML = r.items.length
      ? r.items.map((run) => {
          const s = run.stats || {};
          const dur = run.finishedAt ? `${((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(0)}s` : '…';
          const notes = [
            run.error,
            s.sourcesFailed ? `${s.sourcesFailed} source(s) failed` : '',
            s.analysisFailed ? `${s.analysisFailed} analysis failure(s)` : '',
            s.quotaExhausted ? 'AI quota exhausted' : '',
            s.deferredByCap ? `${s.deferredByCap} deferred (per-run cap)` : '',
            s.rejectedByRelevance ? `${s.rejectedByRelevance} rejected (low relevance)` : '',
          ].filter(Boolean).join(' · ');
          return `<tr><td>${fmtTime(run.startedAt)}</td><td>${esc(run.trigger)}</td>
            <td><span class="badge ${esc(run.status)}">${esc(run.status)}</span></td><td>${dur}</td>
            <td>${s.articlesFetched ?? '—'}</td><td>${s.analyzed ?? '—'}</td><td>${s.saved ?? '—'}</td>
            <td class="s">${esc(notes)}</td></tr>`;
        }).join('')
      : '<tr><td colspan="8" class="hint">No runs yet. Click “Run pipeline now”.</td></tr>';
    const busy = r.running || r.items.some((x) => x.status === 'running');
    $('runBtn').disabled = busy;
    $('runBtn').textContent = busy ? 'Pipeline running…' : 'Run pipeline now';
    clearInterval(runsTimer);
    if (busy) runsTimer = setInterval(() => { loadRuns(); loadSignals(); }, 5000);
  } catch (err) {
    if (err.message !== 'Unauthorized') toast(err.message, true);
  }
}

$('runBtn').addEventListener('click', async () => {
  try {
    await api('/api/admin/run', { method: 'POST' });
    toast('Pipeline started. This usually takes 1–5 minutes.');
    document.querySelector('[data-tab="runs"]').click();
  } catch (err) {
    toast(err.message, true);
  }
});

$('modelBtn').addEventListener('click', async () => {
  $('modelBtn').disabled = true;
  try {
    const r = await api('/api/admin/check-model', { method: 'POST' });
    toast(r.ok ? `AI model OK: ${r.model}${r.detail ? ` (${r.detail})` : ''}` : `AI model problem: ${r.detail}`, !r.ok);
  } catch (err) {
    toast(err.message, true);
  } finally {
    $('modelBtn').disabled = false;
  }
});

// ── sources ─────────────────────────────────────────────────────────────────
async function loadSources() {
  try {
    const r = await api('/api/admin/sources');
    $('srcHint').textContent = r.lastRunAt
      ? `Health from the last completed run (${fmtTime(r.lastRunAt)}). Edit src/sources.ts to add or disable sources.`
      : 'No completed run yet. Edit src/sources.ts to add or disable sources.';
    $('srcRows').innerHTML = r.items.map((s) => {
      const lr = s.lastResult;
      const health = !s.enabled ? '<span class="badge">disabled</span>'
        : !lr ? '—'
        : lr.ok ? `<span class="badge ok">ok</span> ${lr.fetched} fresh`
        : `<span class="badge bad">failed</span> <span class="s">${esc(lr.error)}</span>`;
      return `<tr><td><div class="h">${esc(s.name)}</div><div class="s"><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url)}</a></div></td>
        <td>${esc(companyLabel(s.company))}</td><td>${s.priority}</td><td>${s.enabled ? 'yes' : 'no'}</td><td>${health}</td><td class="s">${esc(s.note ?? '')}</td></tr>`;
    }).join('');
  } catch (err) {
    if (err.message !== 'Unauthorized') toast(err.message, true);
  }
}

// ── boot ────────────────────────────────────────────────────────────────────
async function start() {
  const session = await api('/api/admin/session');
  meta = await (await fetch('/api/v1/meta')).json();
  const opts = meta.companies.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
  $('fCompany').innerHTML = `<option value="">All companies</option>${opts}`;
  $('editForm').elements.company.innerHTML = opts;
  $('editForm').elements.category.innerHTML = meta.categories.map((c) => `<option>${esc(c)}</option>`).join('');
  $('info').textContent = `Storage: ${session.store} · AI: ${session.analyzer}`;
  $('login').hidden = true;
  $('app').hidden = false;
  await Promise.all([loadSignals(), loadRuns()]);
}

if (token) start().catch(() => {}); else showLogin();
