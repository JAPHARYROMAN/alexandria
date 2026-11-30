# ADR-002 — G1 technology baseline

Status: **PROPOSED — requires founder approval (Doc VII: founder approves major architecture)**
Date: 2026-11-30 · Milestone: M00 · Requirements: AX-089, AX-090, AX-091, AX-093, AX-043.02 · Conflicts: C-09, C-11

## Context
- Doc IV proposes a candidate baseline:
  - modular monolith with asynchronous workers;
  - Next.js/React/TypeScript;
  - PostgreSQL for the catalogue and initial search;
  - S3-compatible storage;
  - Python workers.
- Doc I (L2241, L2387) calls all of these candidates, not requirements.
- Doc IV requires versions to be pinned "after a clean-environment compatibility test".
- I ran that test in M00 on the founder workstation. Evidence: `verification/evidence/M00/stack-spike/run-output.txt`, exit 0, 9/9 checks passed.

| Component | Candidate | M00 validation result | Verdict |
|---|---|---|---|
| Runtime / language | Node.js + TypeScript | Node v26.13.1 ran `.ts` natively (type stripping). TypeScript 7.0.2 type-checks the spike; the only errors were missing `@types/node`, which is expected. | **Adopt.** Pin the exact Node version in `.nvmrc`/`engines` at M01-T01, after checking its LTS status on nodejs.org. |
| Canonical DB | PostgreSQL | Real PostgreSQL is not installed, and the Docker daemon is stopped. PostgreSQL semantics were validated with **PGlite 0.6.1** (PostgreSQL 19.0 compiled to WASM): FK and unique constraints, `tsvector` full-text search with GIN, `pg_trgm` similarity 0.400 on a typo query, `FOR UPDATE SKIP LOCKED` lease, idempotent `ON CONFLICT` enqueue. | **Adopt PostgreSQL** (see ADR-003 for the test and runtime split). |
| Initial search | PostgreSQL full-text + trigram | Validated as above, on a 1-row dataset. Relevance and latency are **not** evaluated. | **Adopt for G1.** Dedicated engine only on measured need (AX-091.01). |
| Workers (G1 metadata) | Python (Doc IV) | Python is not installed. M01–M03 work is HTTP, JSON, normalisation and SQL. | **TypeScript workers** for M01–M03. |
| Workers (parsing/OCR) | Python | Not validated. | Introduce at **M04** in a pinned container image. Separate ADR. |
| Web UI | Next.js / React | **Not validated** (not installed in M00). | Candidate. Validate in M03-T06; pin there. |
| Object storage | S3-compatible | **Not validated.** | Candidate. Choose and validate at M04-T01. Local dev uses a filesystem adapter behind the same interface. |
| Managed platform | Supabase | Not required by any domain contract. | **Optional** (Doc IV). Domain code depends only on PostgreSQL wire and SQL. |
| Live source access | Open Library HTTP API | Live 200 responses, real works and editions parsed: OL104736W, 104 editions (see `stack-spike/run-output.txt`). | Viable first connector (ADR-004). |

## Decision (proposed)
1. **Architecture:** TypeScript modular monolith in npm workspaces, with these modules: `catalogue`, `admission`/`rights`, `discovery`, `search`, `library`, `identity`, `compute`/`jobs`.
2. **Database:** PostgreSQL is the sole source of truth.
   - Search documents are derived and rebuildable.
   - Durable jobs and the outbox live in PostgreSQL, so there is no separate broker in G1.
3. **Testing:** `node:test` run natively by Node, plus `tsc --noEmit`, with no transpile step. Next.js is added only in the web app workspace.
4. **SQL features:** no PostgreSQL feature newer than the production target version may be used. The target is fixed at M05 provider selection; until then, the floor is PostgreSQL 16.

## Consequences
- Fewer languages in G1.
- Python enters only where its libraries (OCR, PDF) justify it.
- The PGlite and production PostgreSQL versions differ, so CI must also run against real PostgreSQL (ADR-003, M01-T12).

## Verification
- `stack-spike` re-run.
- M01-T01 clean-clone setup: `npm ci && npm run typecheck && npm test`, exit codes recorded.

## Rollback
Each component sits behind a module interface. Replacing the web framework or object store does not touch the catalogue.

## Approver
Founder.
