# CURRENT_STATE

As of 2026-12-01: M01 complete (code at `ab7563f`); M02-T01 to T06 verified within scope (T06 code at `ce6de6c`, `1c4b3fe` and `388ce3a`); the M02-end independent review is done and its findings are fixed (code at `fc7c43b`, `345acea` and `0c63a22`). M02 approved by the founder on 2026-12-01; M03 started. Earlier state: `engineering/M00_AUDIT_REPORT.md`.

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
- **Connector contract (M02-T02):** typed connector interface (capabilities, list with checkpoints, fetch, pure mapping to canonical drafts, health) and a reusable 12-check contract suite. Verified only against a synthetic reference connector.
- **Outbound HTTP client (M02-T03):** the only network path for connectors. It checks an exact host allowlist and resolves DNS itself, refusing non-public answers. It connects to the vetted IP and re-checks every redirect hop. It also has a deadline, size caps (gzip bomb included), Retry-After handling, bounded retries and a per-source rate limiter. It is built only for approved sources and only with an operator contact (B-05).
- **Open Library connector (M02-T04):** subject and editions listings, record fetch (tombstones and redirects as deletions) and a pure mapper from works, editions and authors to canonical drafts. Edition identifiers (ISBN, OCLC, LCCN, IA) are read from editions only. Fields not fully represented stay verbatim in `unmapped`. Author records are minimised at fetch: biographies, photos and links are never stored. Tested on 18 RECORDED responses from openlibrary.org.
- **Bounded harvest (M02-T05):** cohorts of named subjects and works with bounds on works, editions per work and requests. Each step makes at most one request and commits with its audit event in one transaction, and the cursor is written with the page it records. Records move through candidate → metadata_accepted → identity_resolved/unresolved → external_only (or quarantined / restricted). Rights for index_metadata and acquire are evaluated and recorded per observation. The budget and the source kill switch pause the cohort. It runs directly or as a durable job. Tested on RECORDED Open Library data (28 recorded responses), including real worker processes killed on PostgreSQL. Since M02-T06 it also respects the source's approved daily request quota and pauses at the ceiling; paused cohorts can be resumed; creating or resuming a cohort requires authorization. Since the M02-end review: cohorts that share source records each get their own effects (creators admitted, editions listed) whatever the interleaving; a shared record is locked by the step that moves it, so concurrent cohorts cannot both resolve it; the quota and the source kill switch are enforced on every HTTP request (each retry and redirect hop) inside the transport; a disabled source stops catalogue writes too; resumed cohorts run as new jobs, and a job failing its last attempt pauses its cohort.
- **Live cohort (M02-T06):** one bounded live run against openlibrary.org on 2026-12-01 (1,000 cohort works from four subjects; 997 works, 12,631 editions, 1,294 authors; 3,311 requests, all HTTP 200), driven by `tools/m02/live-cohort.ts`, with every response captured outside the repository. The harvested catalogue exists only in a local Docker database and in that capture; nothing is deployed.

**Not yet built:** any user interface, HTTP API or search. No source runs continuously: the one live cohort was a bounded field test run by hand. Open Library's policy envelope was APPROVED by the founder on 2026-12-01; the founder supplied the User-Agent contact (used at run time only) and reported submitting the use-case registration (B-05 resolved) (`operations/policy-reviews/open-library-2026-12-01.md`).

## Requirements
- 29 Doc III paragraphs are **PARTIALLY IMPLEMENTED (L3)** (20 from M01; AX-038.02 and AX-038.03 from M02-T02; AX-039.02 from M02-T03, which also extends AX-103.02; AX-035.02 from M02-T04, which also extends AX-026.02 and AX-020.02; AX-033.02 and AX-033.03 from M02-T05, which also extends AX-041.01, AX-041.02 and AX-038.02; AX-094.01, AX-094.03 and AX-110.02 from M02-T06, which also extends AX-033.03): locally tested and, for the harvest path, field-tested once against Open Library; not integrated or field-validated in the Doc II sense. The M02-end review found no level above L3 justified (nothing consumes the catalogue; one field test of one source on one day). See `engineering/ledger.yaml`.
- The other 305 are NOT STARTED (L0).

## Verification
- **Clean clone at `f4c8add`:** `npm ci`, typecheck, lint and test exit 0 on PGlite (87 pass; the real-PostgreSQL tests are counted as skipped).
- **Real PostgreSQL:** `npm run test:pg` passes the full suite on PostgreSQL 19.0, pinned by digest in `docker-compose.test.yml` (91/91 at `ab7563f`). It also passes on 16.16, the ADR-003 floor. This includes 4 workers × 1,000 jobs with 0 double-claims and 0 lost jobs.
- **Independent review:** a read-only agent session reviewed M01. All 17 findings were confirmed and fixed with regression tests (`verification/evidence/M01/review-findings.md`).
- **Mutation checks:** 16 of 16 deliberate invariant breaks were caught, run against real PostgreSQL.
- **CI:** two jobs (PGlite and PostgreSQL); failing tests are reported as public check-run annotations. The PostgreSQL job failed on the pushes of `6d0a4e3` and `92fc1bc` (D-08): a rate-limiter test stamped sends after the limiter resumed them and measured a 49.99 ms gap at a 50 ms interval. Fixed in `7141af4`; both jobs passed on the push of `90507d3` (run 46684836296, 2026-12-01).
- **M02-T02 (2026-12-01):** the connector contract suite catches 15 of 15 single-defect connector variants. Full suite: PGlite 108 pass + 4 skipped; PostgreSQL 19.0 112/112 (`verification/evidence/M02/connector-contract.txt`).
- **M02-T03 (2026-12-01):** transport acceptance tests 25/25 against a local fault-injection server; 20/20 mutation checks caught. Full suite: PGlite 133 pass + 4 skipped; PostgreSQL 19.0 137/137.
- **M02-T04 (2026-12-01):** Open Library tests 46/46 on 18 RECORDED fixtures (22 logged live requests, 0 retries, 0 blocked); contract suite 12/12 for edition and work harnesses; 35/35 mutation checks caught. Full suite: PGlite 154 pass + 4 skipped; PostgreSQL 19.0 158/158. The recording run is the first live use of the M02-T03 HTTPS path (TLS over a DNS-pinned address); only the success path was observed.
- **M02-T05 (2026-12-01):** harvest tests 18/18 on PostgreSQL 19.0 (17 on PGlite). Crash and replay after and inside every transition leave 0 duplicates and the same state, cursors, rights and audit trail as an uninterrupted run; 38 real worker SIGKILLs on PostgreSQL. Re-running a completed cohort adds 0 rows. 48/48 mutation checks caught. Full suite: PGlite 171 pass + 4 skipped; PostgreSQL 19.0 176/176.
- **M02-T06 (2026-12-01, live):** 3,311/3,311 requests to openlibrary.org succeeded in 59.9 min at ≤60/min (every send ≥1,000 ms apart within its process); 0 duplicate rows. The run was SIGKILLed twice and resumed; after fixing D-06 (an unordered similarity pool found by this check), restarted, uninterrupted and live runs over the same responses are equal in every compared part. The per-source quota paused a live cohort at a ceiling of 3. 53/53 mutation checks caught (5 new). Full suite: PGlite 176 pass + 4 skipped; PostgreSQL 19.0 181/181.
- **M02-end independent review (2026-12-01):** two read-only agent auditors (transport and connector; harvest, quota, jobs and identity) found 2 high, 5 medium and 15 low defects; a third session re-audited the corrections and found 1 medium and 3 low more. All are fixed with regression tests except one low remainder (D-07); see `verification/evidence/M02/review-findings.md`. New tests include two real-PostgreSQL connections racing on one shared record and every interleaving of two cohorts that share records. Replaying the live capture offline with the review code, killed three times (once inside a request step) and resumed, gives the same result as an uninterrupted replay; against the live database it adds two creators the mathematics cohort had missed (B-H1 on real data). Mutation checks: 93 mutations on PostgreSQL at `345acea`: 91 caught; the 2 survivors were equivalent mutants (one redundant check removed in `0c63a22`, one defence-in-depth condition kept and documented); the 6 quota mutations re-run at `0c63a22`: 6/6 caught. Full suite at `0c63a22`: PGlite 212 pass + 5 skipped; PostgreSQL 19.0 218/218.

## Version control
- Git, branch `main`. Remote `origin` is a public GitHub repository; `main` was first pushed at `6d0a4e3` on 2026-12-01 and is pushed through `90507d3` (founder-approved pushes). Later commits are local until the founder approves the next push.

## Milestones
| Milestone | Status |
|---|---|
| M00 | Approved by founder 2026-11-30 |
| M01 | All 12 tasks VERIFIED WITHIN SCOPE. B-01 was resolved when Docker was started. CI has not run (no remote) |
| M02 | Approved by founder 2026-12-01 ("M02 approved, start M03"). All six tasks VERIFIED WITHIN SCOPE (founder approved the Open Library envelope 2026-12-01; connector contract suite; outbound HTTP client; Open Library connector and mapper; bounded harvest; live cohort of 1,000 works on 2026-12-01). M02-end independent review done; its findings are fixed (one low remainder, D-07) |
| M03 | IN DEVELOPMENT (started 2026-12-01) |
| M04–M13 | NOT STARTED |

## Not validated
- Hosted or production PostgreSQL. Only local Docker has been tested.
- Next.js
- Object storage
- Any hosting provider
- Any source's terms of use as legally reviewed. Open Library's published policies were read on 2026-12-01 (engineering reading, not legal advice); the founder approved the M02 research cohort, but the IA scholarship-and-research scope for public or commercial use remains open

## Prior prototypes
- Two prototypes outside this repository were audited read-only and not imported.
