# ADR-003 — Database runtime for development and tests

Status: **ACCEPTED** — founder approval 2026-11-30 ("Approve, start M01")
Date: 2026-11-30 · Milestone: M00 · Requirements: AX-090.03, AX-099.02 · Blocker: B-01

## Context
- No PostgreSQL server is available on the workstation.
- Docker Desktop is installed, but its daemon was stopped at audit time.
- Fast, hermetic tests must not depend on a running daemon or on network databases.
- Some behaviour can only be proven against a real multi-connection PostgreSQL:
  - job-lease concurrency;
  - `SKIP LOCKED` under contention;
  - connection limits.

## Decision (proposed)
| Layer | Runtime | Purpose |
|---|---|---|
| Unit and contract tests, local dev | **PGlite** (in-process PostgreSQL/WASM), a fresh instance per test file | Migrations, constraints, FTS/trigram, single-connection job logic. Runs with `npm test` and no services. |
| Integration and concurrency tests | **Real PostgreSQL**, pinned image via `docker compose` (or a hosted dev branch database) | Multi-worker lease contention, restart and kill tests, migration on representative data. |
| Staging / production | Managed PostgreSQL chosen at M05 (candidates: Supabase, Neon), after eligibility review | Doc X provider matrix. |

- The same migration files and SQL run on every layer.
- A test tagged `@pg-real` is **skipped with an explicit SKIPPED reason**, never silently passed, when no real database is configured.
- The release gate for M01 requires those tests to have run.

## Limitation (recorded honestly)
- PGlite is single-connection.
- The M00 `SKIP LOCKED` check proves the syntax and single-session semantics, **not** concurrency safety.
- M01-T07's acceptance therefore names the real-PostgreSQL contention test explicitly.

## Approver
Founder (because it depends on B-01: either start Docker Desktop or approve a free hosted dev database).
