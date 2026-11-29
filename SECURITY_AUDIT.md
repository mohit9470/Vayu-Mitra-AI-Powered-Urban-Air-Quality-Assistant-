# Production Security Audit & Remediation Report — VayuMitra

**Branch:** `fix/remediation-hardening` (from `main` @ `e5cb205`)  
**Target Stack:** Next.js `16.4.6` (App Router, `src/proxy.ts`, TypeScript `5.6.3`, React `18.3.1`), Node.js `24.x` LTS  
**Architecture Scope:** Stateless environmental telemetry and advisory web app (no database, user authentication, session cookies, storage buckets, or incoming webhooks).

---

## 1. Remediated Findings Across Domains

| Area | Issue Addressed | Implementation & Files |
| :--- | :--- | :--- |
| **CSP & Script Hygiene** | Production `script-src` previously allowed `'unsafe-inline'` statically in `next.config.js` | Implemented per-request cryptographic nonces via [`src/proxy.ts`](src/proxy.ts) (`script-src 'self' 'nonce-<nonce>' 'strict-dynamic'`, `connect-src 'self' https://api.bigdatacloud.net` for direct browser reverse geocoding) forwarded to `<Script src="/theme-init.js" strategy="beforeInteractive" nonce={nonce} />` in [`src/app/layout.tsx`](src/app/layout.tsx). Document routes exclude `'unsafe-inline'` scripts; API routes enforce `default-src 'none'; frame-ancestors 'none'` in [`next.config.js`](next.config.js). |
| **Streaming Body Cap & Validation** | `request.text()` buffered full payloads into memory before rejecting >16 KiB; nested `routine` object lacked `.strict()` | Replaced full buffering with chunked `ReadableStream` byte counting in [`src/app/api/recommend/route.ts`](src/app/api/recommend/route.ts) (`MAX_BODY_BYTES = 16_384`), canceling the stream immediately on overflow (`413`), checking strict UTF-8 & JSON (`400`), and applying `.strict()` Zod validation to nested `routine` & `coordinates`. |
| **Rate Limiting & Quota Protection** | Process-local rate limiters could not coordinate across serverless isolates and could permit unbounded Gemini billing in production | Added atomic Upstash Redis REST (`EVAL` Lua `INCR` + `PEXPIRE`) rate limiting in [`src/lib/rate-limit.ts`](src/lib/rate-limit.ts) keyed by Vercel-overwritten `x-vercel-forwarded-for` / `x-real-ip` headers (leftmost `x-forwarded-for` fallback). When shared quota enforcement is unavailable in `NODE_ENV=production`, `POST /api/recommend` applies per-instance throttling (`429` + `Retry-After`) and degrades to deterministic-only guidance (`allowGemini: false`) so paid Gemini quota cannot be drained. |
| **Gemini Adapter & Model Guardrails** | Defaulted to deprecated `gemini-1.5-flash`; mixed rules and model adapter; lacked output schema enforcement and finish-reason checks | Replaced default model with supported `gemini-3.8-flash` (`GEMINI_MODEL` in [`.env.example`](.env.example)), isolated deterministic logic in [`src/lib/advisory-engine.ts`](src/lib/advisory-engine.ts), narrowed Gemini via `responseJsonSchema` (`maxOutputTokens: 400`) to ranking/selecting server-approved baseline IDs with mandatory `finishReason === 'STOP'`, and materialized all user-visible copy, facts, and caveats on the server. |
| **Geolocation Privacy & Logging** | Server forwarded exact GPS coordinates and called BigDataCloud's client-only reverse geocoding endpoint | Removed BigDataCloud server calls completely, rounded coordinates to 2 decimals (`~1.1 km`) in [`src/lib/aqi-service.ts`](src/lib/aqi-service.ts) before caching or calling WAQI/Open-Meteo, omitted synthetic reference distances on unlocated cities, set `Cache-Control: no-store` on API responses, and routed upstream events through redacted JSON logs in [`src/lib/logger.ts`](src/lib/logger.ts). |
| **Provenance & Guidance Safety** | Mixed US EPA vs CPCB scales, treated WAQI `iaqi` sub-indices as physical units, fabricated timestamps/diurnal windows, and compared 8h CO against WHO 24h limits | Explicitly modeled `observationType`, `aqiScale`, `aqiBand`, `pollutantSubIndices`, per-pollutant `pollutantAveragingPeriods` (`getWhoComparison`), `observedAt` vs `fetchedAt`, rolling `forecast_hours=24` clock-filtered forecasts, exact/alias city baselines, and non-prescriptive guidance across UI & tests. |
| **Dependencies & Cleanup** | Unused `clsx` / `tailwind-merge` deps and unreferenced fields (`AQITheme.label`/`max`, `RateLimitResult.remaining`) | Removed unused direct packages (`npm uninstall`), deleted unused type fields, pinned Node `24.x` LTS (`.nvmrc`, [`package.json`](package.json#L6-L18)), and added CI workflow ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). |

---

## 2. Deployment Settings Requiring Owner Action (Vercel & Hosting)

Before merging or promoting to production on Vercel:

1. **Environment Variables (Production & Preview):**
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: Configure an Upstash Redis database so `GET /api/aqi` (`60 req/min`) and `POST /api/recommend` (`20 req/min`) enforce shared cross-instance limits. *(Without these in `production`, `POST /api/recommend` automatically stays in deterministic-only mode instead of calling paid Gemini.)*
   - `GEMINI_API_KEY` & optional `GEMINI_MODEL` (`gemini-3.8-flash`): Configure server-side only (never `NEXT_PUBLIC_`). Set spend limits in Google AI Studio.
   - `WAQI_API_TOKEN`: Configure server-side token if using live WAQI station observations; confirm organizational/non-profit attribution & caching terms match [aqicn.org/api](https://aqicn.org/api).
   - Keep `ALLOW_IN_MEMORY_RATE_LIMIT` unset/`0` on multi-instance serverless Vercel; set to `1` only for single-process VPS/Docker deployments.
2. **Vercel Project Settings:**
   - **Node.js Version:** Set to `24.x` under **Settings -> Build and Deployment -> Node.js Version** (matching `.nvmrc`, `package.json#engines`, and CI).
   - **Vercel Firewall / WAF:** Add edge rate-limiting or Attack Challenge rules protecting `/api/recommend` and `/api/aqi` across PoPs.
   - **HTTPS & Custom Domain:** Ensure HTTPS redirect is active so HSTS (`max-age=63072000; includeSubDomains; preload`) applies cleanly.
3. **Repository Settings (GitHub) & Follow-Up Tracking:**
   - Enable branch protection on `main` requiring the `CI / verify` check ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) before merge, and enable Dependabot + Private Vulnerability Reporting ([`SECURITY.md`](SECURITY.md)).
   - **Follow-Up Track (Separate Change):** Track the React `19` upgrade separately (`next build` emits a deprecation notice for React `18.3.1` under Next.js `16.4.6`).
