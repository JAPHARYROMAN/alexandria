# CURRENT_STATE

As of 2026-11-30, end of M01 (code at `055a851`). Earlier state: `engineering/M00_AUDIT_REPORT.md`.

## Implementation
`packages/core` is a TypeScript modular-monolith core, tested on PGlite (PostgreSQL 19.0 in WASM). It holds:

- **Canonical catalogue schema** (migrations 0001 and 0002): work, edition, artifact, agent, typed identifiers, source, source_record, rights_decision, work_assessment, merge_candidate/work_merge, append-only audit, durable jobs, transactional outbox. See ADR-005.
- **Historical dates:** intervals with stated precision, BCE and deep time; never gains precision.
- **Identity resolution:** exact identifiers link, while conflicts and similarity only propose. Merge and split are reversible, audited and LIFO.
- **Rights:** per-object decisions with default deny, deny over grant, jurisdiction and point-in-time evaluation, and atomic revocation events.
- **Durable job queue:** leases with fencing tokens, heartbeat, backoff, dead-letter, pause as a kill switch, and a source policy gate at both enqueue and claim time.
- **Outbox:** consumer deduplication and poison-event dead-letter.
- **Authorization:** role-based, with fail-closed signed session tokens. No authentication method exists yet (ADR-005).
- **Source registry:** import as candidates only, admin approval requiring a complete policy review, and disable as a kill switch.

**Not yet built:** any user interface, HTTP API, search, source connector or harvested data. **No source is active.**

## Requirements
- 20 Doc III paragraphs are **PARTIALLY IMPLEMENTED (L3)**: locally tested, not integrated, not field-validated. See `engineering/ledger.yaml`.
- The other 314 are NOT STARTED (L0).

## Verification
- **Clean clone at `055a851`:** `npm ci`, typecheck, lint and test all exit 0. 88 tests: 87 pass, 0 fail, 1 skipped (`@pg-real`, B-01).
- **Independent review:** a read-only agent session reviewed M01. All 17 findings were confirmed and fixed with regression tests (`verification/evidence/M01/review-findings.md`).
- **Mutation checks:** 15 of 15 deliberate invariant breaks were caught by the tests.
- **CI:** a workflow is committed but UNVERIFIED, because there is no remote.

## Version control
- Local git, branch `main`. No remote.

## Milestones
| Milestone | Status |
|---|---|
| M00 | Approved by founder 2026-11-30 |
| M01 | VERIFIED WITHIN SCOPE except T07 contention acceptance (PARTIALLY IMPLEMENTED) and T12 (BLOCKED), both on B-01 |
| M02 | NOT STARTED. M02-T01 (Open Library policy review) needs founder approval before any harvest |
| M03–M13 | NOT STARTED |

## Not validated
- Real multi-connection PostgreSQL (B-01)
- Next.js
- Object storage
- Any hosting provider
- Any source's terms of use

## Prior prototypes
- Two prototypes outside this repository were audited read-only and not imported.
