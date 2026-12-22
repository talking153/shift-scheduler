# Hosting plan (plan only, nothing is deployed)

Goal: a public demo that costs nothing or close to it, for one portfolio project with light traffic.
Free-tier limits and prices change often: **[VERIFY] each provider's current free tier before committing.**

## What has to be hosted

| Part | What it needs |
|---|---|
| Web | Static files from `apps/web/dist` (the solver runs in the visitor's browser; no server-side solving) |
| API | One long-running Node ≥ 24 process (`npm run start -w @shift-scheduler/api`), Express 5, hourly sandbox purge timer |
| Database | MongoDB (data is tiny: every sandbox is deleted after 24 h) |

Constraint that shapes everything: the web app calls **same-origin `/api/v1`** and the session is an httpOnly,
`SameSite=Lax` cookie. The static host must therefore **proxy or rewrite `/api/*` to the API**; a different API origin
would need `SameSite=None; Secure` and CORS, which the code does not do today.

## Recommendation

| Part | Choice | Why |
|---|---|---|
| Web + `/api` proxy | **Cloudflare Pages** (or Netlify) with a rewrite/proxy rule `/api/*` → API URL | Free static hosting, global CDN, serves the 1.3 MB HiGHS WASM cheaply |
| API | **Render** free web service (or Fly.io, Railway) | Runs plain Node, free tier exists; sleeps when idle, so the first request after a pause is slow |
| Database | **MongoDB Atlas** M0 (free) | The repository already speaks MongoDB; 512 MB is far more than 24 h sandboxes need |

Alternative if one box is simpler: a single small VPS (about 5 USD/month) running Node behind Caddy, which serves
`dist/` and proxies `/api`. No cold starts, one origin, no proxy rules, but you own the patching.

Cold start is the main downside of free API tiers. For a portfolio demo, either accept ~30-60 s on the first
click (the landing page can show a "waking up the server" state) or use a free uptime pinger on `/api/v1/health`
**[VERIFY the provider's terms allow it]**.

## Environment variables (API)

Source of truth: [apps/api/.env.example](../apps/api/.env.example).

| Variable | Production value |
|---|---|
| `MONGODB_URI` | Atlas connection string (a user with read/write on one database only) |
| `SESSION_SECRET` | 32+ random bytes, hex. Required: without it sessions reset on every restart |
| `NODE_ENV` | `production` (turns on the Secure cookie flag; needs HTTPS, which all three hosts give) |
| `PORT` | Usually set by the host; the API reads it |
| `SANDBOX_RATE_MAX` | Optional; creations per IP per hour (default 30) |
| `TRUST_PROXY` | Number of proxies in front of the API (step 4); default off |

The web app has no build-time environment variables.

## Steps

1. **Database.** Create an Atlas M0 cluster, one database user, and an IP allow-list entry for the API host
   (free-tier hosts have no fixed IP: allow `0.0.0.0/0` and rely on the strong user password **[VERIFY]**).
2. **API.** Create the web service from the repo: build command `npm ci`, start command
   `npm run start -w @shift-scheduler/api`, Node 24 (`.nvmrc`). Set the variables above. Check
   `GET /api/v1/health` returns `{"ok":true,...}`.
3. **Web.** Build command `npm ci && npm run build -w @shift-scheduler/web`, output directory `apps/web/dist`.
   Add the rewrite `/api/*` → `https://<api-host>/api/*`, and a SPA fallback of every other path to `/index.html`
   (routes such as `/manager/week` and `/e/<token>` are client-side).
4. **Trust the proxy.** Set `TRUST_PROXY` to the number of proxies in front of the API: `1` when only the API host's own
   proxy is there, `2` when the static host's `/api` rewrite adds another. Unset, all visitors share one creation limit;
   too high, a visitor can fake an address and escape it. Check with two different networks after deploying.
5. **Smoke test on the live URL.** Landing → Build a schedule → drag → publish → open the share link in a phone
   browser (OKR-1 real-phone timing is still untested) → Reset demo. Run `npm run test:e2e` against the live URL by
   pointing `baseURL` at it **[VERIFY: the config starts local servers today]**.
6. **Domain (optional).** A custom domain on the static host; the API stays behind the proxy, so no DNS work for it.
7. **Operations.** Sandboxes purge themselves (lazily and hourly). Watch Atlas storage once; it should stay flat.

## Risks

- Cold starts on the free API tier (above).
- A public demo with no login: the only abuse control is the per-IP creation limit and the 24 h expiry. Review it
  before sharing the link widely.
- The legal copy is research, not advice; keep the disclaimer visible.
