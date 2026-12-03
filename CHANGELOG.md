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

## 2026-11-30 — M01-T12 real PostgreSQL
- B-01 resolved: Docker test database `docker-compose.test.yml`, with PostgreSQL 19.0 pinned by digest.
- Added the node-postgres adapter (`openPostgres`, `openFromEnv`); the migrate CLI now supports `DATABASE_URL`.
- The full suite runs on real PostgreSQL (`npm run test:pg`): 91/91 on 19.0, and 90/90 on 16.16 (the feature floor).
- M01-T07 contention acceptance met: 4 workers x 1,000 jobs, 0 double-claims, 0 lost jobs. A kill test runs on PostgreSQL too.
- Outbox reordering under concurrent publishers is tested: delivery is late, never lost.
- CI `verify-postgres` job committed but UNVERIFIED, because there is no remote.

## 2026-12-01 — M02-T01 Open Library policy review (pending founder approval)
- Review: operations/policy-reviews/open-library-2026-12-01.md.
- Retrieval evidence: verification/evidence/M02/.
- Source registry: Open Library set to PENDING_FOUNDER_APPROVAL, with policy URLs, dates, limits, risks and a proposed envelope (discover and index_metadata only; 60 requests/min; openlibrary.org only).
- Blocker B-04 recorded.
- No harvest and no application code change.

## 2026-12-01 — M02-T01 approved by the founder
- The Open Library envelope was approved as written. The registry entry is APPROVED and M02-T01 is VERIFIED WITHIN SCOPE.
- B-04 is resolved. B-05 (User-Agent contact and use-case registration) gates live requests.

## 2026-12-01 — M02-T02 connector contract
- Added the connector interface, a reusable 12-check contract suite and an in-memory fixture transport.
- The suite is proven against a synthetic reference connector and 15 single-defect variants (all caught).
- Ledger: AX-038.02 and AX-038.03 are now PARTIALLY IMPLEMENTED (L3).
- No live requests.

## 2026-12-01 — M02-T03 outbound HTTP client
- HttpTransport adds an SSRF guard: a per-hop host allowlist, DNS-pinned public-address checks and IPv6 embedded-IPv4 handling.
- It also enforces a deadline, size caps, a redirect limit, Retry-After handling, bounded retries and a per-source rate limiter.
- transportForSource builds clients only for approved sources and requires an operator contact.
- 25/25 acceptance tests pass against a local fault server; 20/20 mutation checks caught.
- Ledger: AX-039.02 is PARTIALLY IMPLEMENTED (L3); AX-103.02 is extended.

## 2026-12-01 — M02-T04 Open Library connector and mapper
- Open Library connector (subject and editions listings, record fetch, deletions and redirects) and a pure mapper for works, editions and authors.
- Edition identifiers (ISBN, OCLC, LCCN, IA) only on editions; source fields not fully represented are kept verbatim; author biographies, photos and links are never stored.
- Historical dates: day forms with month names.
- 18 RECORDED fixtures from openlibrary.org (22 logged requests); 46/46 tests; contract 12/12; 35/35 mutation checks caught.
- Ledger: AX-035.02 is PARTIALLY IMPLEMENTED (L3); AX-026.02 and AX-020.02 are extended. B-05 partly resolved (contact supplied; registration open).

## 2026-12-01 — M02-T05 bounded harvest
- Migration 0003: harvest cohorts, durable cursors, cohort items and per-observation rights evaluations.
- Bounded harvest job: cohorts of subjects and named works with bounds on works, editions and requests; one transaction per transition, with the cursor written alongside its page; AX-041 states from candidate to external_only, plus quarantined and restricted; budget and kill-switch pauses; runs directly or on the durable job queue.
- Connector contract: a listing may carry its records inline (Open Library editions: 3 requests for 104 editions).
- 10 more RECORDED Open Library responses; harvest tests 18/18 on PostgreSQL, including 38 real worker SIGKILLs; re-running a completed cohort adds 0 rows; 48/48 mutation checks caught.
- Ledger: AX-033.02 and AX-033.03 are PARTIALLY IMPLEMENTED (L3); AX-041.01, AX-041.02 and AX-038.02 are extended.

## 2026-12-01 — M02-T06 live Open Library cohort
- First live harvest: four subject cohorts (philosophy, mathematics, African literature, medieval literature), 1,000 cohort works, 20 editions each, at 60 requests/min. 3,311/3,311 requests succeeded in 59.9 min; 997 works, 12,631 editions, 1,294 authors; 0 duplicate rows.
- Restart mid-run (SIGKILL inside a transaction and after a commit): equal to an uninterrupted run of the same responses, after fixing D-06.
- Per-source daily quota enforced (migration 0004): reserved before each request; the job pauses at the ceiling (live test at a ceiling of 3). Cohort resume; cohort creation now requires authorization.
- Fixed D-06: identity resolution scored an unordered, arbitrary 50-work similarity pool. Open: D-05 (a work shared by two cohorts has its editions page listed twice).
- B-05 resolved (the founder reported submitting the Open Library use-case registration).
- Ledger: AX-094.01, AX-094.03 and AX-110.02 are PARTIALLY IMPLEMENTED (L3); AX-033.03 is extended.

## 2026-12-01 — M02-end independent review
- Two read-only agent auditors reviewed M02 at `6d0a4e3`: 2 high, 5 medium and 15 low findings, all confirmed and fixed (`fc7c43b`, migration 0005). A third session re-audited the fixes: 1 medium and 3 low new defects, plus mutation survivors, fixed in `345acea`. The final mutation run found a redundant quota status check, removed in `0c63a22`.
- Harvest: cohorts sharing source records each settle their own effects (creators, editions) in any interleaving; a shared record is row-locked by the step that moves it and transitions are conditional; a disabled source stops writes; resumes are new job runs; a job failing its last attempt pauses its cohort; lease loss stops the run; `maxRequests` is reserved atomically per call.
- Transport: the connector's endpoint policy is checked on every redirect hop; the daily quota and the kill switch are enforced per HTTP request (each retry and hop), before the rate slot is taken; DNS has a deadline; redirect bodies are not read; strict Retry-After; visible-ASCII contact; production options cannot widen the policy.
- Connector and identity: unstorable or over-nested JSON is quarantined; non-author roles are not stated as authors; similarity candidates need a shared creator word and are ranked by title similarity.
- Mutation runner: a mutant is caught only if tests fail; 93 mutations on PostgreSQL at `345acea`: 91 caught; the 2 survivors were equivalent mutants (one redundant check removed in `0c63a22`, one defence-in-depth condition kept and documented); the 6 quota mutations re-run at `0c63a22`: 6/6 caught.
- Open: D-07 remainder (low), D-05. Maturity stays L3.
- CI: failing tests are reported as public check-run annotations (`2afbb0b`). They showed D-08's cause: a rate-limiter test stamped sends after the limiter resumed them (49.99 ms at a 50 ms interval). The test now checks the limiter's granted starts exactly (`7141af4`); 23/23 transport mutations caught.

## 2026-12-01 — M02 approved; M03 started
- The founder approved M02 ("M02 approved, start M03"). M03 (search and work pages, M03-T01 to T07) is in development.

## 2026-12-01 — M03-T01 derived search documents
- Migration 0006: `search_document` (one derived row per indexable work: query columns, jsonb document, weighted tsvector, hash), `search_index_build`, `search_consumer_state`; SQL function `search_tsv`. ADR-006.
- `search/documents.ts`: builder with field-level rights (editions and source records appear only while indexable), `simple` plus per-edition-language stemming; outbox consumer `search-document` with batched delivery and a time pass for expiring decisions; full rebuild in one transaction (`search.rebuild`, recorded and audited); `tools/m03/search-index.ts`.
- Harvest: a transition that links a record to a work or edition, or moves it into or out of a withheld state, publishes `work.changed` (`observed`), so an incremental index cannot drift from a rebuild.
- Acceptance: drop and rebuild equals the incremental set (tests on PGlite and PostgreSQL 19.0, and on the working set: 997 works, 27,257 events, one set hash); a revocation purges the affected fields within one consumer cycle. 13/13 mutation checks caught; four earlier survivors closed by tests; `search_index_build.finished_at` fixed.
- The test container's tmpfs lost the M02 live database when the container was stopped; the M03 working set (`alexandria_m03_working`) was rebuilt offline from the live capture.
- Ledger: AX-091.02 and AX-043.02 are PARTIALLY IMPLEMENTED (L3); AX-041.01 and AX-100.03 are extended.

## 2026-12-01 — M03-T03 gold query set and evaluation harness
- Gold set `verification/benchmarks/m03-search/gold-queries.yaml` (version 1): 62 queries and 107 judgements, labelled against the M03 working set by Open Library work id. Categories: identifiers, English and non-English titles, ambiguous names, authors, obscure works, topics, early works, works absent from the catalogue.
- Provenance: targets drawn by seed from SQL pools (`tools/m03/gold-select.ts`, reproducible); queries written by fixed rules; candidates pooled by `tools/m03/gold-pool.ts` and graded on a written scale (README).
- Harness `search/evaluation.ts`: recall@10 (capped), graded nDCG@10, latency p50/p95, repeated works, failed searches, absent queries, per-category means; `assessThresholds` checks the founder's thresholds gate by gate.
- Thresholds chosen by the founder on 2026-12-01, before any evaluation run (`thresholds.md`).
- Harness tests 8/8; 14/14 mutation checks caught. No search has been evaluated yet (M03-T02).
- Ledger: AX-043.03 is PARTIALLY IMPLEMENTED (L3); AX-110.02 is extended.

## 2026-12-01 — M03-T02 versioned search API and first benchmark
- Migration 0007: `pg_trgm`, `search_document.titles_normalized` (every title, accent-free) and trigram indexes on titles and creators; PGlite loads `pg_trgm`. Search index version 2: rebuild after migrating.
- `search/query.ts`: exact identifier queries (ISBN-10/13 in either form, Open Library ids, DOI, type:value); text by full text plus title and creator trigrams with a fixed score; filters for language, publication years, form, access status and source; opaque keyset cursors bound to the query and filters; zero results explained (federation not queried); every result marked `local` with its sources and retrieval times.
- `api/http.ts`: `GET /api/v1/search` and `/api/v1/health` on `node:http` with correlation ids and explicit error codes; `api/serve-cli.ts` serves on 127.0.0.1.
- Contract tests 10/10 on PGlite and PostgreSQL 19.0; 32/32 mutation checks caught. Full suite: PGlite 236 pass + 5 skipped; PostgreSQL 19.0 242/242.
- First gold-set run (code committed at `1c231d5` before it, recorded unedited in `verification/benchmarks/m03-search/runs/`): all 9 founder gates pass (recall@10 0.891, nDCG@10 0.896, p95 55.5 ms). Topic queries weak (0.211); absent queries return approximate matches (D-09, open).
- Ledger: AX-043.01 and AX-091.01 are PARTIALLY IMPLEMENTED (L3); AX-043.02, AX-091.02, AX-043.03 and AX-110.02 are extended.

## 2026-12-02 — M03-T04 bounded federation by identifier
- Migration 0008: `federation_cache` (permitted-metadata projection, outcome, retrieval and expiry times, adapter version).
- `search/federation.ts` (ADR-007): an identifier the catalogue does not hold is asked of Open Library (`/isbn/`, `/books/`, `/works/` JSON only) within a 2.5 s budget through the approved registry transport; answers are `external_results` (held_locally false, source link, retrieval time); every search response carries `coverage` per source and `partial_coverage`; text and filtered queries are not federated and are marked partial; answers cached 24 h (found) or 1 h (not found), failures never; a source no longer approved has its cache withdrawn.
- `api/http.ts` answers through federation; `api/serve-cli.ts` enables Open Library when it is approved and a contact is set. `tools/m03/federation-probe.ts` is the live check.
- Contract tests 13/13 on PGlite and PostgreSQL 19.0; 36/36 mutation checks caught. Full suite: PGlite 249 pass + 5 skipped; PostgreSQL 19.0 255/255.
- Live check (3 requests): an absent work id came back as an external record with its link; an absent ISBN timed out at the budget and its late answer was served from the cache on the repeat query (D-10, open).
- Ledger: AX-042.01, AX-042.02 and AX-042.03 are PARTIALLY IMPLEMENTED (L3); AX-043.01 is extended.

## 2026-12-02 — M03-T05 web app: search and work pages
- `packages/web` (ADR-008): Next.js 16.4.6 and React 19.3.1, pinned exactly; telemetry off (`next-cli.mjs`); a server-rendered client of the core API. Design tokens are a DRAFT pending founder approval of the brand identity.
- Search page: filters, source and access labels, the API's explanations, per-source coverage, "Check {source} again" for a timed-out source (D-10, founder decision), external results labelled "Not held by this library", paging, and error states that never read as no results.
- Work page and `catalogue/passport.ts` with `GET /api/v1/works/{id}`: a Knowledge Passport subset (editions, sources with retrieval time and SHA-256, rights per action, assessments, preservation priority) with every missing field stated with its reason; merged works point to their survivor.
- Search API: `approximate_only` explanation (D-09 fixed); `source_name` and `record_kind` on result sources.
- Gates: `npm run check:no-mock` and `npm run test:web` (13 state tests against `next start`) in `npm run verify` and in both CI jobs; typecheck covers the web app.
- 25/25 mutation checks caught. Full suite: PGlite 253 pass + 5 skipped (an earlier full run failed one T04 timing test under parallel load, 717 ms against 700 ms; D-12, open); PostgreSQL 19.0 259/259; web state tests 13/13 on both.
- 12 screenshots at 375, 768 and 1440 px (visual evidence only); they showed the work page 905 px wide on a phone, fixed in CSS, and the screenshot tool now fails on any page wider than its viewport. D-11 opened: a missing work's 404 body needs JavaScript (Next.js 16.4.6).
- Ledger: AX-024.02, AX-065.02 and AX-065.03 are PARTIALLY IMPLEMENTED (L3); AX-043.01 is extended.

## 2026-12-02 — M03-T06 accessibility of the search and work pages
- Founder decisions: axe-core 4.14.1 installed (exact pin, dev only); D-11 fixed with Next.js Proxy.
- `packages/web/proxy.ts`: a missing work is rewritten to an address that matches no route before the page renders, so its 404 page is rendered on the server and reads without JavaScript (D-11 fixed; one extra API request per work-page view).
- `packages/web/e2e/accessibility.test.ts`: axe-core (WCAG 2.2 A/AA and best practices) on 16 page states at 1440, 375 and 320 px finds 0 violations, and no page is wider than its window. The keyboard-only journey search → filter → open work → follow source link runs with and without JavaScript, with a visible 3 px focus indicator (≥13.5:1) at every stop and the outbound link answered locally. Every rendered text's contrast is computed in the browser.
- `packages/web/e2e/contrast.test.ts` and `contrast-pairs.ts`: the 26 colour pairs of the draft tokens meet WCAG 2.2 AA (lowest text 4.88:1); every token is measured or recorded as decorative; the stylesheet has no colour outside the tokens.
- `tools/m03/web-a11y-scan.ts`: the same scan on the working set (24 scans, 0 violations, 3,990 texts measured).
- Fixed: the work page's error state had no level-1 heading. Placeholders use the muted ink token.
- CI installs Playwright's pinned Chromium in both jobs.
- 17/17 mutation checks caught. Full suite: PGlite 253 pass + 5 skipped; PostgreSQL 19.0 259/259; web tests 20/20 on both.
- Ledger: AX-075.02 and AX-075.03 are PARTIALLY IMPLEMENTED (L3); AX-065.02 and AX-065.03 are extended.

## 2026-12-02 — M03-T07 end-to-end journey on the live-harvested catalogue
- `tools/m03/journey-e2e.ts`: the journey in Chromium against `next start` on the M03 working set. Gold query Q13 is typed into the search page and finds "De la division du travail social" (OL606930W) at rank 1; its source label and link equal its source_record; the work page's provenance row matches; the source link is followed (answered locally); and ONE live request to `https://openlibrary.org/works/OL606930W.json` answers HTTP 200 with the same bytes as harvested (founder decision: the approved .json endpoint, no HTML request). 18/18 checks pass.
- Source outage: the search page now offers "Check {source} again" for a source that could not be asked (coverage `failed`) as well as one that answered too late. An outage (HTTP 503, a dropped connection), simulated at the transport, is shown on screen as a partial-source warning, never an error. The test harness gained an outage switch; new tests in `pages.test.ts` and an outage state in the accessibility scan.
- AX-106.03 release-blocker check: a count of matches appears only above a non-empty result list whose work links answer HTTP 200, tested in 9 seeded states and on the 8 search pages of the live journey.
- The journey tool's request counter summed all days; fixed after the run (the run made exactly one request; today's row went 3 → 4).
- 8/8 mutation checks caught. Full suite: PGlite 253 pass + 5 skipped; PostgreSQL 19.0 259/259; web tests 22/22 on both.
- Ledger: AX-106.03 is PARTIALLY IMPLEMENTED (L3); AX-043.01, AX-043.03 and AX-042.02 are extended.

## 2026-12-02 — M03-end independent review
- Two read-only agent auditors reviewed M03 at `5aceb1d`. They found 1 high, 9 medium and 8 low defects, all confirmed and fixed in `b292307` (migrations 0009 and 0010). A third session re-audited the fixes and found 1 high, 4 medium and 7 low new defects (N1–N12), plus mutation survivors (S1–S4). Those are fixed in `c5f377f` (migration 0011). Founder decisions: A-H1, A-M2, A-M4, B-M2, N3 and N4.
- Rights in search: the API process runs the search-document consumer every 5 s. Before every search and work page, it applies each recorded rights decision and revocation, merge and split (migration 0011). All document writers take one lock and evaluate rights when they hold it. The API answers 503 rather than serve a change it could not apply; rights events are never dead-lettered. Source policy changes apply at the loop's next cycle (founder decision). ADR-006 amended.
- Open Library requests: a send slot in the database keeps the API's federation and any harvest together within 60/min, one at a time; it is refused once the source is disabled. Federation may use at most 1,000 of the 10,000 daily requests, waits are bounded, and a lookup past its query's time is not sent. The cache is deleted on withdrawal and on rights changes. An identifier this library holds but may not show is not looked up (founder decision); the page says it cannot be looked up here. ADR-007 amended.
- Web app: every field of the API's answers is checked, and a malformed answer is an error state rendered on the server. The filtered-out explanation no longer shows a count (AX-106.03). Withheld sources are stated, not presented as "entered directly". Error pages carry noindex. "Check again" is offered only when a retry can help. The no-mock gate covers more forms, but it is a heuristic, not proof (claim narrowed).
- API: a malformed request target no longer ends the process; control characters and unknown identifier scopes are refused; a merged work whose survivor may not be shown is not confirmed.
- Mutation checks: 58/58 caught (38 review mutants on PGlite; 20 re-audit mutants on PostgreSQL 19.0, 2 of them after their tests were corrected). Full suite at c5f377f: PGlite 275 pass + 6 skipped; PostgreSQL 19.0 285/285; web tests 30/30 on both. Three earlier full runs failed only D-12’s timing test, while the machine ran every test 2 to 4 times slower (D-12).
- Open (D-13): N3, the N5 fail-closed behaviour with no alerting, N11, the A-L3 remainder, B-L4 and the B-M3 residual. Maturity stays L3.

## 2026-12-02 — M03 approved; M04 started
- Founder decision: "M03 approved, start M04".
- M04 (authorized reader and contribution) decomposed into M04-T01 to T09 in `engineering/tasks.yaml`, replacing M04-EPIC.
- Founder decisions at M04 start:
  - Storage: a filesystem adapter, with the same interface validated against a local S3-compatible server (MinIO in Docker, exact pinned image). No cloud account before M05.
  - First artifact source: Project Gutenberg. Nothing is requested from it beyond its policy pages until you approve its envelope.
  - Parsing: plain text, HTML and EPUB, in TypeScript, in an isolated process. No Python, PDF or OCR yet.
  - Uploads: named staff only, with signed session tokens issued from the command line. No public sign-up; no passwords or email collected.

## 2026-12-02 — M04-T02 artifact storage; M04-T01 blocked
- Founder decision: MinIO images could not be pulled (Docker Hub refused; the quay.io repository has no tags), so the S3-compatible test server is Versity S3 Gateway v1.11.0, pinned by digest in `docker-compose.test.yml` (port 55470, tmpfs, test-only keys).
- Storage (`packages/core/src/storage/`, ADR-009): one `ObjectStore` interface with a filesystem adapter and an S3 adapter (own SigV4 signing with `node:crypto`, no SDK). Both pass one 10-case contract suite. Bytes are checked on the way in (the filesystem adapter hashes them; the S3 adapter states the SHA-256 twice and the server refuses a mismatch). Originals are content-addressed and written conditionally, so a key never takes other bytes.
- Artifacts (`artifacts.ts`, migration 0012):
  - `storeOriginal` needs `artifact.store` and a granted acquire decision. It writes every configured store and reads each copy back. One transaction records the full AX-025.02 record, the copies, the fixity checks, an audit event and `work.changed`. The same bytes again for the same owner return the existing artifact.
  - `readArtifact` checks the hash on every read and serves nothing that differs. A corrupted or missing copy is recorded in the append-only `fixity_event` log, marked, and rewritten from a good copy. With no good copy the artifact is marked damaged or missing. An unreachable store changes no status. Withdrawn artifacts are never served.
  - `verifyArtifacts` is the scan (`artifact.verify`).
  - The database refuses stored bytes without their acquisition record, and stored derivatives without their manifest (AX-030.02).
- An M01 test fixture now carries the acquisition record that migration 0012 requires.
- CI: the PostgreSQL job starts the S3 server (`docker run` of the pinned image) and requires `ALEXANDRIA_TEST_S3`, so the S3 tests cannot silently skip.
- 25/25 mutation checks caught (two first-run survivors, a store that returns other bytes and a damaged object already under the key, led to two new tests). Full suite: PGlite 302 pass + 6 skipped; PostgreSQL 19.0 with the S3 server 334/334; web tests 30/30.
- Ledger: AX-025.02 and AX-031.01 are PARTIALLY IMPLEMENTED (L3); AX-030.02 is PARTIALLY IMPLEMENTED (L1, schema only).
- M04-T01 is BLOCKED: every Gutenberg policy page answered HTTP 503 (Retry-After 21600) from three vantage points on 2026-12-02; nothing else was requested (B-03; `verification/evidence/M04/gutenberg-policy-retrieval-2026-12-02.txt`).

## 2026-12-02 — M04-T02 pushed; CI green
- Founder-approved push of `5f46d9b`, `9e8d5f4` and `2e534cb` to `main`. CI run 46915723328 passed both jobs. The PostgreSQL job started the pinned Versity S3 Gateway and required `ALEXANDRIA_TEST_S3`, so the S3 tests ran in CI for the first time.

## 2026-12-03 — M04-T03 isolated parser
- Parser (`packages/core/src/parser/`, ADR-010): plain text, HTML and EPUB read by this project's own tokenizer, ZIP reader and EPUB reader (no new dependency) into a reader document (`alexandria.reader/1`): title, language, table of contents, sections of XHTML rebuilt from an allowlist, stable anchors, and notes on omissions and assumptions. Scripts, handlers, styles, embedded and external resources are dropped; images become alt text; only absolute http(s) links stay, with rel=nofollow noopener noreferrer. Entities beyond HTML's own are never expanded. Hostile archives and unusable inputs are quarantined with one of 12 reasons.
- Isolation (`processing/run-parser.ts`): one Node process per parse under the permission model (no network, no files outside its code, no processes or threads, no eval, empty environment), with a deadline (60 s), a heap cap (512 MB) and an output cap. Failures are classified as parse_timeout, parse_memory, parse_crash or parse_protocol.
- Job (`processing/parse-job.ts`, migration 0013): `requestParse` needs `artifact.process` (admin); the handler needs a granted transform decision, reads the original through the fixity check, and stores the derivative with processor, version, input and output SHA-256, creation time and rights basis (`insertDerivative`). Each request's state (pending, succeeded, quarantined, failed, with reason) is in `artifact_processing`. Retries only after a failure. The stored-record check of 0012 now applies to originals only; one derivative per original and processor version.
- Storage refactor: `writeCopies` shared by originals and derivatives.
- Tests: hostile corpus 43, isolation 7 (with fault-injection workers), reader documents 8, parse job 7: 65/65 on PGlite and PostgreSQL 19.0. 26/26 mutation checks caught (`tools/m04/mutation-check-t03.mjs`); T02's re-run 25/25. Full suite: PGlite 367 pass + 6 skipped; PostgreSQL 19.0 with the S3 server 399/399; web tests 30/30.
- Both M04 mutation runners now pass `--test-force-exit` and record each run's duration and any spawn error (D-14, new, low: a handle on the S3 test path can outlive a failing test). D-12 seen again on a busy machine, with two more timing-bound tests.
- Ledger: AX-030.02 L1 → L3; AX-027.03 and AX-028.02 PARTIALLY IMPLEMENTED (L3) for their parser and processing parts.

## 2026-12-03 — M04-T03 pushed; CI green
- Founder-approved push of `790298a` and `f238bc7` to `main`. CI run 47043594342 passed both jobs. The parser tests ran on Linux for the first time; there the isolation test requires the parser process to receive an empty environment.

## 2026-12-03 — M04-T06 staff sign-in and contribution
- Founder decisions (2026-12-03): API + staff web pages; four-eyes publication by a reviewer other than the uploader; files (text, HTML, EPUB, several at once, up to 64 MiB) and pasted text, with URL fetch and bulk import deferred. ADR-011.
- Staff tokens (`identity/staff-auth.ts`, `identity/staff-cli.ts`, table `staff_token`): signed claims {v: 2, sub, jti, exp} backed by a revocable row; commands add, issue, revoke, disable, list; roles from the database at each request; the token is printed once and never stored or logged.
- Contributions (`contribution/contributions.ts`, migration 0014): provenance, rights claim and versioned consent first; type, size and signature checks before storage; versions; recorded edits; suggestions from the parser; exact duplicates and similar titles; submission; four-eyes rights review that publishes a work and edition with the reviewer's rights decisions. Triggers refuse every other path to publication, keep history append-only and freeze published contributions.
- API (`api/staff-routes.ts`): `/api/v1/staff/me` and `/api/v1/contributions…`, Bearer authentication first on every route, 401/403/409/413/415 errors. `serve-cli` runs a parse worker (`processing/parse-worker.ts`) when staff sign-in is configured (`ALEXANDRIA_SESSION_SECRET`, `ALEXANDRIA_STORE_DIR`).
- Web (`packages/web/app/staff/`, `lib/staff.ts`): sign-in, contributions, contribute and contribution pages, server-rendered with plain forms (no JavaScript needed), HttpOnly SameSite=Strict cookie, Origin check on every form.
- Storage and parsing: an artifact may belong to a contribution until publication (`artifact_owner_check`); `insertOriginal` split out of `storeOriginal`; a contribution's artifact is parsed on its uploader's consent to processing, and `artifact_processing.extracted` keeps the title and language found. `run-parser.ts` names its empty environment `EMPTY_ENV` (typing under Next.js).
- Tests: contributions 11, staff tokens 4, staff API 4 (PGlite and PostgreSQL 19.0), staff web pages 2. 27/27 mutation checks caught (`tools/m04/mutation-check-t06.mjs`); T02 (25/25), T03 (26/26) and M03 API (10/10) mutants re-run, with two runner patterns updated to the changed code. Full suite: PGlite 386 pass + 6 skipped; PostgreSQL 19.0 with the S3 server 418/418; web tests 32/32.
- Ledger: AX-028.01 and AX-028.03 PARTIALLY IMPLEMENTED (L3); AX-028.02 extended.
