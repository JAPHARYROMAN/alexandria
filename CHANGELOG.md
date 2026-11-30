# CHANGELOG

Newest last.

## 2026-11-30 — M00 repository audit
- Baseline commit `90847ad`. The governance package is imported unmodified.
- Added M00 records:
  - audit report and conflict register;
  - ADR-001 to ADR-004 (proposed);
  - requirement-to-milestone map covering 111 groups and 334 paragraphs;
  - atomic tasks for M01–M03;
  - ledger statuses moved to NOT STARTED (L0);
  - risks, blockers, defects;
  - stack-spike and field-probe evidence.
- No application code yet.

## 2026-11-30 — M01 platform foundation and canonical catalogue
- **Founder approval:** recorded for M00 (ADR-001 to ADR-004; conflict rulings C-01 to C-06, C-09 and C-12). Governance package promoted to the repository root.
- **Workspace:** `packages/core` (TypeScript on Node 26, strict typing, Biome, node:test, pinned lockfile). The CI workflow is committed but UNVERIFIED (no remote).
- **Migrations:** checksummed, forward-only runner. Migration 0001 creates the canonical catalogue schema (ADR-005).
- **Catalogue and rights:**
  - historical dates;
  - identifier validation;
  - identity resolution with reversible, audited merge and split;
  - rights decisions and a default-deny evaluator.
- **Platform:**
  - role-based authorization and fail-closed session tokens;
  - append-only audit;
  - transactional outbox;
  - durable job queue;
  - source registry. No source has been activated.
- **Independent review:** all 17 findings fixed in `055a851`, with migration 0002 and regression tests. 15/15 mutation checks were caught.
- **Ledger:** 20 requirement paragraphs at PARTIALLY IMPLEMENTED (L3).
- **Blocked:** M01-T12 and the T07 contention acceptance, on real PostgreSQL (B-01).
