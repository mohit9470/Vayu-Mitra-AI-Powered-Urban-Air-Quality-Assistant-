# VayuMitra — Architecture & Remediation Plan

> **Core Mission**: Help households and commuters interpret local air quality with transparent data provenance, conservative health-sensitive guidance, and hardened serverless delivery.

## Key Design Principles
1. **Explicit Provenance & Scale Integrity**: Keep WAQI `US EPA (InstantCast)` sub-indices separate from physical concentrations, distinguish `1-hour` Open-Meteo modeled PM estimates from full multi-pollutant `CPCB` station averages, separate `observedAt` from `fetchedAt`, and render explicit unavailable states for unmonitored locations when live feeds are unreachable.
2. **Conservative Health Guidance**: Replace unsubstantiated percentages, CO2/NOx numbers, fixed diurnal "safe windows", and medication timing instructions with sourced qualitative exposure actions and documented assumptions.
3. **Production Hardening & Race-Free UX**: Enforce per-request nonce script CSP (`src/proxy.ts`), streaming `16 KiB` body caps, shared Upstash rate limiting (with deterministic-only degradation when unavailable in production), `2`-decimal coordinate minimization, structured redacted logs, strict Gemini JSON Schema validation, and abort-guarded dashboard requests.
