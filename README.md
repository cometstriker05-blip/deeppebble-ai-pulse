# DeepPebble AI Pulse

A live radar of what's moving in AI, built for **deeppebbletech.in**.

Every 4 hours an agent reads official AI-lab channels, trusted tech press and trending research. It merges duplicate coverage, then has Gemini write a short signal for each story: headline, summary, why it matters, a *Deeppebbletech Take*, an impact score and the affected audiences. The site shows these as an animated radar of 8 company orbs. Each orb opens a drawer with the full story.

```
 RSS / JSON feeds ─► keyword pre-filter ─► skip already-seen ─► de-duplicate ─► Gemini analysis ─► relevance gate ─► Postgres
   (19 sources)       (general feeds)       (processed_articles)   (vs batch +       (JSON schema,       (score ≥ 65)
                                                                    last 4 days)      validated)
                                                                                                             │
 deeppebbletech.in ◄── <AIPulse/> widget (Shadow DOM) ◄── GET /api/v1/pulse ◄── Express API ◄────────────────┘
                                                                                  └── /admin (pin / hide / edit / run)
```

## What's in the box

| Path | What it is |
|---|---|
| `src/ingest/` | Fetcher (RSS + Hugging Face papers), keyword filter, de-duplication, Gemini analyzer, pipeline |
| `src/store/` | Storage interface: Postgres (self-applying schema in `schema.ts`) and in-memory for dev/tests |
| `src/api/` | Express app: public API, admin API, internal trigger, static assets |
| `src/sources.ts` | **The list of news sources.** Add, disable or tune sources here |
| `src/domain.ts` | Companies, categories and API types (shared with the widget) |
| `widget/src/` | The embeddable radar widget, compiled to `public/widget/ai-pulse.js` |
| `public/admin/` | Admin panel at `/admin` |
| `integrations/nextjs/` | Drop-in `<AIPulse />` component for the Next.js site |
| `render.yaml` | One-click Render deploy (web service + 4-hourly cron job) |

## Run it locally (no accounts needed)

```bash
npm install
cp .env.example .env      # then set STORE=memory and SEED_SAMPLE_DATA=true
npm run build             # builds the widget once
npm run dev               # http://localhost:3001  (admin: /admin)
```

Without `GEMINI_API_KEY`, a mock analyzer fills in placeholder text, so you can still exercise the whole flow. Add a key to get real analysis. Other commands:

```bash
npm run pipeline:once     # one pipeline run, prints a report
npm run check:model       # verifies GEMINI_API_KEY + GEMINI_MODEL
npm test                  # unit + API tests
npm run typecheck
```

## Deploy (Render free plan + Neon Postgres + GitHub Actions)

Current production setup: the data lives in a dedicated free **Neon** Postgres database, the API runs on a **free Render** web service, and **GitHub Actions** runs the pipeline itself every 4 hours, without going through Render.

1. **Database.** Create a free project at neon.tech and copy its connection string. You don't need to run any SQL: AI Pulse creates its own tables at startup and recreates them if they're ever dropped. The schema lives in [src/store/schema.ts](src/store/schema.ts).
2. **Render.** Go to New → Blueprint, pick this repo, and enter `DATABASE_URL`, `GEMINI_API_KEY` and `ADMIN_PASSWORD` (12+ chars). `CRON_SECRET` and `ADMIN_SESSION_SECRET` are generated automatically.
3. **GitHub Actions.** Go to repo → Settings → Secrets and variables → Actions:
   - Secret `DATABASE_URL`: the same Neon connection string.
   - Secret `GEMINI_API_KEY`: the same Gemini key.
   - Optional fallback, used only while either of those is missing: secret `CRON_SECRET` (Render → ai-pulse-api → Environment) and variable `AI_PULSE_URL` (`https://<service>.onrender.com`).

   Then open Actions → **AI Pulse pipeline** → Run workflow to fill the database the first time.
4. Open `https://<service>.onrender.com/admin`, sign in and click **Check AI model**. `/health/ready` confirms that the database and tables are reachable.

**Gemini keys.** Google Cloud keys (starting `AQ.`) are sent to Vertex AI automatically. AI Studio keys (`AIza…`) use the Gemini API. You can override this with `GEMINI_BACKEND`.

**Free plan trade-off.** The service sleeps after 15 minutes without traffic. The first visitor after that waits about 30–60s, and the widget shows "Waking up the pulse…" in the meantime. You have two ways to avoid this:
- Free: a monitor such as UptimeRobot pinging `/health` every 10 minutes. One always-on free service fits within Render's 750 free hours a month.
- Paid: upgrade the instance to Starter (about $7/month).

**Costs.** Each run makes at most `MAX_ANALYSES_PER_RUN` (default 40) Gemini calls, and articles are never analysed twice. GitHub Actions uses roughly 15 minutes a day of the 2,000 free minutes a month for private repos.

## Put it on deeppebbletech.in (Next.js)

1. Copy [integrations/nextjs/AIPulse.tsx](integrations/nextjs/AIPulse.tsx) to `components/AIPulse.tsx`.
2. Add `NEXT_PUBLIC_AI_PULSE_API=https://<your-api-domain>` to the site's environment (Vercel → Settings → Environment Variables).
3. Use it on any page. See [page.example.tsx](integrations/nextjs/page.example.tsx):
   ```tsx
   <AIPulse />                            // full section with heading
   <AIPulse hero={false} hours={48} />    // radar only, 2-day window
   ```
4. Make sure the site's origin is listed in the API's `ALLOWED_ORIGINS`. If the site sends a Content-Security-Policy, add the API domain to `script-src` and `connect-src`, and `https://fonts.googleapis.com` / `https://fonts.gstatic.com` for the font.

Plain-HTML embed, for any other page:

```html
<div data-ai-pulse data-api="https://<your-api-domain>" data-hours="24"></div>
<script src="https://<your-api-domain>/widget/ai-pulse.js" defer></script>
```

Optional `data-*` attributes: `hero="false"`, `background="false"`, `refresh="10"` (minutes), `font="false"`, `title`, `highlight`, `subtitle`.

## Public API

| Endpoint | Returns |
|---|---|
| `GET /api/v1/pulse?hours=24` | Everything the widget needs: status (CALM / ACTIVE / VERY ACTIVE / SURGING), breaking flag, totals, per-company summaries and signals. On a quiet day it widens to 72h (`window.extended`). |
| `GET /api/v1/signals?company=&category=&hours=&sort=recent\|impact&limit=&offset=` | Paged signals |
| `GET /api/v1/signals/:id` | One signal (404 if hidden) |
| `GET /api/v1/meta` | Companies and categories |
| `GET /health`, `GET /health/ready` | Liveness and database readiness |

Responses are cached for 60s and the cache is cleared whenever data changes. Requests are rate-limited to 120 per minute per IP. CORS is limited to `ALLOWED_ORIGINS`.

## Admin panel (`/admin`)

Sign in with `ADMIN_PASSWORD`. From there you can:
- pin a signal so it shows first
- hide it from the site without deleting it
- edit its headline, summary, why-it-matters, take, company, category or impact (edits are flagged)
- delete it
- trigger a run and watch run history, including per-source health
- check that the Gemini model responds

Sessions are 12-hour signed tokens. Login is rate-limited.

## Scheduling options

- **GitHub Actions** (current): `.github/workflows/pipeline.yml` runs the pipeline on GitHub's runner every 4 hours and can also be run manually. After each run it saves the public response as pulse.json on the data branch, which the website reads.
- **External scheduler** (cron-job.org etc.): `POST /api/internal/run` with `Authorization: Bearer $CRON_SECRET`. Add `?wait=true` to wait for the result.
- **Render cron job** (paid plans): `npm run job:pipeline`.
- **In-process**: `ENABLE_INTERNAL_CRON=true`. Use this only on an always-on, single, paid instance.

A database lock ensures only one run happens at a time.

## Sources

The source list was last checked on 2026-10-15; see `src/sources.ts`. Anthropic and Meta AI publish no official RSS, so the agent uses a community-maintained mirror (github.com/Olshansk/rss-feeds) for those. VentureBeat blocks automated readers (HTTP 429) and is disabled. Research comes from Hugging Face Daily Papers, ranked by upvotes, instead of raw arXiv (1,300+ papers a day). The admin **Sources** tab shows each feed's health from the last run.
