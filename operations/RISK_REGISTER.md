# RISK_REGISTER

Initial risks: source rights uncertainty, free-tier exhaustion, false identity merges, unsafe parsing, unsupported completion.

The M00 assessment of 2026-11-30 assigns likelihood (L) and impact (I) on a high/medium/low scale. These are judgements, not measurements.

| ID | Risk | L | I | Owner | Mitigation / task |
|---|---|---|---|---|---|
| R-01 | Source rights uncertainty leads to unauthorised acquisition | M | H | Founder + CEA | Default-deny evaluator (M01-T06); per-source policy review before activation (M02-T01) |
| R-02 | Free-tier exhaustion or silent charges | M | H | Founder | Quota reservation and pause (M05); no account rotation; no paid fallback without approval |
| R-03 | False identity merges corrupt the catalogue | M | H | CEA | Conservative matching, reversible split, dedup benchmark (M01-T05) |
| R-04 | Unsafe parsing of hostile files | M | H | CEA | Quarantine and an isolated parser container (M04) |
| R-05 | Unsupported completion claims (repeat of the prior "counts without results" failure) | M | H | CEA / auditor | Evidence gates in `tasks.yaml`; the AX-106.03 blocker check is a test since M03-T07 (a count of matches only above a working result list: `packages/web/e2e/pages.test.ts`, `tools/m03/journey-e2e.ts`) |
| R-06 | Patterns carried over from the prior prototypes (mock results, hardcoded JWT secret) | L | H | CEA | Prototypes not imported; CI grep gate for mock/sample data (M03-T05); fail-closed secrets (M01-T10) |
| R-07 | `C:\Users\user` is a git working tree of an unrelated template, so personal files could be committed or pushed by accident | M | M | Founder | Founder to review. This repository is outside that tree. |
| R-08 | No independent reviewer, so single-agent bias | H | M | Founder | Assign an independent auditor role before G1 release (Doc VII) |
| R-09 | PGlite (PostgreSQL 19.0) vs the production PostgreSQL version skew | M | M | CEA | Feature floor of PostgreSQL 16 (ADR-002); real-PostgreSQL CI (M01-T12) |
| R-10 | Dependence on the availability of a single external source (Gutenberg was down during M00) | M | M | CEA | Bounded federation with a partial-coverage state (M03-T04); local catalogue survives outages |
