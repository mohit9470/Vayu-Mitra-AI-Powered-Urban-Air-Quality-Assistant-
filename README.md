# VayuMitra — Urban Air Quality & Daily Exposure Assistant

A Next.js App Router web application providing source-attributed air quality telemetry, provider forecasts, and conservative daily mitigation guidance using browser geolocation or city selection.

[![Next.js 16](https://img.shields.io/badge/Next.js-16.4-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![Node.js 24 LTS](https://img.shields.io/badge/Node.js-24%20LTS-339933?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/Vitest-5.1-green?style=for-the-badge&logo=vitest)](https://vitest.dev/)

**Hosted Demo:** [https://vayumitra-rosy.vercel.app/](https://vayumitra-rosy.vercel.app/)

---

## Key Capabilities & Data Provenance

1. **Explicit Provenance, AQI Scales & Averaging Periods**:
   - **WAQI (`station_observation`)**: Reports the `US EPA AQI (InstantCast)` scale (`0–500`) alongside mandatory WAQI and originating EPA attributions. Individual `iaqi` numbers are separated explicitly as sub-indices rather than physical concentrations (`µg/m³`), and WAQI responses are never archived/redistributed across requests.
   - **Open-Meteo (`modeled_estimate`)**: Zero-key modeled grid feed reporting `1-hour` physical concentrations and a **Modeled PM-Only Estimate (CPCB Breakpoints)** alongside a rolling `24-hour` (`forecast_hours=24`) hourly outlook. Not equated to WHO 24-hour mean guidelines or full 16h–24h multi-pollutant CPCB station indices.
   - **Offline Reference / Unavailable States**: Exact/aliased monitored cities fall back to clearly flagged static **Offline Reference** snapshots (with `observedAt: null` and per-pollutant period gating so 8h CO is excluded from WHO 24h ratios); unmatched cities or distant coordinates (`>25 km` from known stations) return an honest **Unavailable** state without fabricating local proximity or severity.
2. **Geolocation Privacy & Request Coordination**:
   - Requests browser location on startup (`navigator.geolocation`) and falls back gracefully on denial or timeout.
   - Resolves exact locality/city names client-side directly from the browser (`api.bigdatacloud.net/data/reverse-geocode-client` allowed via `connect-src`) using rounded coordinates rather than calling a client-only geocoder from our server, falling back safely to station or coordinate labels if offline.
   - Sends only the active mode (`city` or `coordinates`) per API call, keeps manual city selection separate from GPS display labels, and rounds GPS coordinates to `2` decimal places (`~1.1 km`) before requests to VayuMitra and again server-side for direct API callers.
   - Cancels superseded fetches (`AbortController`) and drops late callbacks so rapid switching remains consistent; background 5-minute polling refreshes telemetry without automatically spending paid Gemini quota.
3. **Conservative Daily Guidance & Gemini Adapter**:
   - Deterministic rules (`src/lib/advisory-engine.ts`) derive health-sensitive actions from scale, observation confidence, freshness, and persona without fabricated reduction percentages, emissions claims, or medication directives.
   - **Gemini Integration**: Optional Gemini reasoning (`gemini-3.8-flash` default via `x-goog-api-key` header) is constrained by `responseJsonSchema` to prioritizing/selecting server-approved baseline IDs (requiring `finishReason === 'STOP'`), with all user-visible text, numbers, and caveats materialized on the server.
4. **Security & Hardening**:
   - Per-request cryptographic script CSP nonces via `src/proxy.ts` (`'strict-dynamic'`), HTTP security headers in `next.config.js`, `16 KiB` streaming body limit in `POST /api/recommend`, atomic Upstash Redis rate limiting (`429` + `Retry-After`) with deterministic-only degradation in unconfigured serverless production, and redacted structured logs.

---

## API Contracts

- **`GET /api/aqi?city=<name>&fresh=0|1`** or **`GET /api/aqi?lat=<num>&lon=<num>&fresh=0|1`**
  Returns `AirQualityData` with `observationType`, `aqiScale`, `aqiScaleLabel`, `aqiBand`, `observedAt` (`null` if unknown), `fetchedAt`, `timestamp` (`observedAt`), `pollutants` (physical units or `null`), `pollutantSubIndices` (WAQI `iaqi`), `measurementMetadata`, `attributions`, `requestedLocation`, `forecastStatus`, `hourlyForecast`, and optional `dailyForecast`.
- **`POST /api/recommend`**
  Accepts a strict JSON payload up to `16 KiB` (`{ city | coordinates, persona, routine, notes, forceRefresh }`) and returns `{ success, airQuality, plan }` with `plan.guidanceMetadata` (`confidence`, `isStale`, `isUnavailable`, `sourceModel`, `assumptions`, `healthDisclaimer`) and `null` for unquantified reduction percentages (`overallExposureReduction`, `exposureReductionPercent`).

---

## Local Development & Verification

Use **Node.js `24.x` LTS** (see `.nvmrc` and `package.json#engines`).

```bash
npm ci
cp .env.example .env.local   # optional: configure GEMINI_API_KEY, WAQI_API_TOKEN, UPSTASH_REDIS_REST_*
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Quality & Verification Commands

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm audit --audit-level=high
```
