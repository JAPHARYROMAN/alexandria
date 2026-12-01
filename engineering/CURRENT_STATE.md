# CURRENT_STATE

As of 2026-12-01: M01 complete (code at `ab7563f`); M02-T01 approved by the founder. Earlier state: `engineering/M00_AUDIT_REPORT.md`.

## Implementation
`packages/core` is a TypeScript modular-monolith core. It runs on PGlite (PostgreSQL 19.0 in WASM) and on real PostgreSQL through node-postgres, and is tested on both. It holds:

- **Canonical catalogue schema** (migrations 0001 and 0002): work, edition, artifact, agent, typed identifiers, source, source_record, rights_decision, work_assessment, merge_candidate/work_merge, append-only audit, durable jobs, transactional outbox. See ADR-005.
- **Historical dates:** intervals with stated precision, BCE and deep time; never gains precision.
- **Identity resolution:** exact identifiers link, while conflicts and similarity only propose. Merge and split are reversible, audited and LIFO.
- **Rights:** per-object decisions with default deny, deny over grant, jurisdiction and point-in-time evaluation, and atomic revocation events.
- **Durable job queue:** leases with fencing tokens, heartbeat, backoff, dead-letter, pause as a kill switch, and a source policy gate at both enqueue and claim time.
- **Outbox:** consumer deduplication and poison-event dead-letter.
- **Authorization:** role-based, with fail-closed signed session tokens. No authentication method exists yet (ADR-005).
- **Source registry:** import as candidates only, admin approval requiring a complete policy review, and disable as a kill switch.

**Not yet built:** any user interface, HTTP API, search, source connector or harvested data. **No source is active.** Open Library's policy envelope was APPROVED by the founder on 2026-12-01; live requests still need a User-Agent contact and the use-case registration (B-05) (`operations/policy-reviews/open-library-2026-12-01.md`).

## Requirements
- 20 Doc III paragraphs are **PARTIALLY IMPLEMENTED (L3)**: locally tested, not integrated, not field-validated. See `engineering/ledger.yaml`.
- The other 314 are NOT STARTED (L0).

## Verification
- **Clean clone at `f4c8add`:** `npm ci`, typecheck, lint and test exit 0 on PGlite (87 pass; the real-PostgreSQL tests are counted as skipped).
- **Real PostgreSQL:** `npm run test:pg` passes the full suite on PostgreSQL 19.0, pinned by digest in `docker-compose.test.yml` (91/91 at `ab7563f`). It also passes on 16.16, the ADR-003 floor. This includes 4 workers × 1,000 jobs with 0 double-claims and 0 lost jobs.
- **Independent review:** a read-only agent session reviewed M01. All 17 findings were confirmed and fixed with regression tests (`verification/evidence/M01/review-findings.md`).
- **Mutation checks:** 16 of 16 deliberate invariant breaks were caught, run against real PostgreSQL.
- **CI:** two jobs (PGlite and PostgreSQL) are committed but UNVERIFIED, because there is no remote.

## Version control
- Local git, branch `main`. No remote.

## Milestones
| Milestone | Status |
|---|---|
| M00 | Approved by founder 2026-11-30 |
| M01 | All 12 tasks VERIFIED WITHIN SCOPE. B-01 was resolved when Docker was started. CI has not run (no remote) |
| M02 | IN DEVELOPMENT. M02-T01 VERIFIED WITHIN SCOPE (founder approved the Open Library envelope 2026-12-01). M02-T06 live cohort waits on B-05. No harvest has run |
| M03–M13 | NOT STARTED |

## Not validated
- Hosted or production PostgreSQL. Only local Docker has been tested.
- Next.js
- Object storage
- Any hosting provider
- Any source's terms of use as legally reviewed. Open Library's published policies were read on 2026-12-01 (engineering reading, not legal advice); the founder approved the M02 research cohort, but the IA scholarship-and-research scope for public or commercial use remains open

## Prior prototypes
- Two prototypes outside this repository were audited read-only and not imported.
