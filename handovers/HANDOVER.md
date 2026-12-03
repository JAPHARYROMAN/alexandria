# HANDOVER

Template: assignment, commit, requirements, changed paths, commands, results, maturity, blockers, next actions.

## 2026-11-30 — M00 Repository audit (Chief Engineering Agent)

**Assignment**
- M00: repository audit, ADRs, atomic requirements (Doc VIII).

**Commits**
- `90847ad`: the baseline. Governance package, unmodified.
- The M00 records commit follows it (see `git log`).

**Requirements touched**
- AX-089, AX-110: audit and decision register.
- All 334 ledger entries were annotated from UNASSESSED to NOT STARTED (L0), with generation and milestone fields added.

**Changed paths**
- New, in `engineering/`: `M00_AUDIT_REPORT.md`, `CONFLICT_REGISTER.md`.
- Rewritten, in `engineering/`: `CURRENT_STATE.md`, `BLOCKERS.md`, `KNOWN_DEFECTS.md`, `tasks.yaml`.
- Annotated: `engineering/ledger.yaml`.
- `architecture/decisions/`: ADR-001 to ADR-004.
- `requirements/milestone-map.yaml`: new.
- `tools/m00/build-milestone-map.mjs`: new.
- `operations/`: `RISK_REGISTER.md`, `source-registry.yaml`.
- `verification/`: `test-matrix.yaml`, `evidence/M00/*`.
- Repository root: `.gitattributes`, `CHANGELOG.md`.

**Commands and results**
| Command | Result |
|---|---|
| `node spike.ts` | Exit 0; 9/9 PASS |
| `node tools/m00/build-milestone-map.mjs` | 111 groups, 334 paragraphs, 334 ledger entries updated, 2 generation conflicts |
| curl probes | 4 sources returned 200; Gutenberg returned 503 |
| Prototype test runs (by the audit subagent) | A's backend `tsc` exit 2; Jest exit 1 for both prototypes (0 tests) |

**Maturity**
- Application: L0. Governance records: complete for M00.

**Blockers**
- B-01: real PostgreSQL.
- B-02: founder approval.
- B-03: Gutenberg unavailable.

**Next actions after approval**
1. M01-T01 to T03: scaffold, migration runner, canonical schema.
2. Then M01-T04 to T11 in dependency order.
3. M01-T12 once B-01 is resolved.

**Do not assume:** that the prior prototypes contain reusable logic. They do not (`M00_AUDIT_REPORT.md` §3).

## 2026-11-30 — M01 Platform foundation and canonical catalogue (Chief Engineering Agent)

**Assignment**
- M01-T01 to T12 (Doc VIII M01), approved by the founder: "Approve, start M01".

**Commits**
- `abf8d24`: founder approval recorded; ADR-001 layout applied (`git mv`; governance checksums unchanged).
- `ef846d7`: M01 implementation.
- `055a851`: fixes for all 17 findings of the independent review.
- The records commit follows it: ledger, tasks, test matrix, evidence, CI workflow and these notes.

**Requirements touched**
- 20 paragraphs moved to PARTIALLY IMPLEMENTED (L3), each with its limitation recorded in `engineering/ledger.yaml`:
  - AX-020.02, AX-022.01, AX-024.01, AX-024.03
  - AX-026.01–.03
  - AX-034.01
  - AX-041.01–.02
  - AX-044.03
  - AX-089.03
  - AX-090.01–.03
  - AX-099.02
  - AX-100.02–.03
  - AX-101.03
  - AX-103.02

**Changed paths**
- Code and tests: `packages/core/src/**`, `packages/core/test/**`.
- Migrations: `db/migrations/0001_canonical_catalogue.sql`, `0002_m01_review_fixes.sql`.
- Repository root: `package.json`, `package-lock.json`, `tsconfig.json`, `biome.json`, `.nvmrc`.
- `.github/workflows/ci.yml`.
- `architecture/decisions/ADR-005-canonical-schema.md`.
- `tools/m01/*` (ledger, tasks and mutation scripts).
- `verification/evidence/M01/*`, `verification/test-matrix.yaml` (M01-V01 to V11).
- Engineering records: `engineering/{ledger.yaml, tasks.yaml, CONFLICT_REGISTER.md, CURRENT_STATE.md, BLOCKERS.md, KNOWN_DEFECTS.md}`.

**Commands and results**
| Command | Result |
|---|---|
| Clean clone at `055a851`: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` | All exit 0. 88 tests: 87 pass, 0 fail, 1 skipped (B-01) |
| `node tools/m01/mutation-check.mjs` | Exit 0. 15/15 mutations caught; tree restored clean |
| Independent review (read-only agent, at `ef846d7`) | 3 high, 9 medium, 5 low findings, plus 5 over-claiming tests. All confirmed and fixed (`review-findings.md`) |

**Maturity**
- L3: functional and locally tested.
- Not integrated with a live source, not deployed, not field-validated.

**Blockers**
- **B-01:** real PostgreSQL. It blocks M01-T07's contention acceptance and M01-T12.
- **B-03:** Gutenberg, which affects M04.

**Decisions for the founder**
1. **B-01:** start Docker Desktop, or approve a free hosted development database.
2. **C-14:** confirm deny-wins when no jurisdiction is given.
3. **C-15:** confirm that a disabled source keeps its records searchable.
4. **M02-T01:** review and approve Open Library's terms before any harvest. No source is active.

**Next actions**
1. M02-T01: Open Library policy review, which needs founder approval.
2. M02-T02 onward: connector contract and harvest, after that approval.
3. M01-T12 and the T07 contention test as soon as B-01 is resolved.

**Do not assume**
- That PGlite results prove multi-connection behaviour.
- That the synthetic deduplication benchmark measures real-world precision.

## 2026-11-30 — M01-T12 real PostgreSQL (B-01 resolved) (Chief Engineering Agent)

**Assignment**
- The founder started Docker Desktop ("I'll start Docker" / "Docker is up"). This unblocked M01-T12 and M01-T07's contention acceptance.

**Commits**
- `f4c8add`: PostgreSQL adapter, test compose file, per-test databases, contention/kill/pause tests, CI job.
- `ab7563f`: outbox semantics under concurrent publishers.
- `0c63a22`: removes a redundant status check in the quota statement (an equivalent mutant) and documents the transition condition as defence in depth.
- The records commit follows.

**Commands and results**
| Command | Result |
|---|---|
| Clean clone at `f4c8add`, PGlite: `npm ci`, typecheck, lint, `npm test` | All exit 0. 87 pass; the real-PostgreSQL tests are counted as skipped |
| `npm run test:pg` with no `DATABASE_URL` | Exit 2, refused with a message |
| `npm run db:test:up`, then `npm run test:pg` on PostgreSQL 19.0 (digest `cac45fb4…6e06f`) | Exit 0. 90/90 pass. Workers 250/252/248/250; 0 leftover databases |
| `npm run test:pg` on PostgreSQL 16.16 (digest `f2f98726…afb6d`) | Exit 0. 90/90 pass |
| `npm run test:pg` at `ab7563f` on 19.0 | Exit 0. 91/91 pass |
| `node tools/m01/mutation-check.mjs` with `DATABASE_URL` set | 16/16 caught, including SKIP LOCKED removal; tree clean |

**What changed in the guarantees**
- **Jobs:** contention safety is now proven on real PostgreSQL, not inferred from PGlite.
- **Outbox:** a late-committing event is delivered late, never lost. Order follows commit visibility, not `seq`, so M03 projections must tolerate reordering.

**Maturity**
- L3, unchanged: no live source, no deployment.
- M01: all 12 tasks VERIFIED WITHIN SCOPE. CI is still UNVERIFIED (no remote).

**Still open for the founder**
- C-14: jurisdiction semantics.
- C-15: whether a disabled source stays searchable.
- M02-T01: Open Library terms approval before any harvest.

## 2026-12-01 — M02-T01 Open Library policy review (Chief Engineering Agent)

**Assignment**
- Founder: "Yes, start M02-T01". Scope: review the policies only. Approval is the founder's.

**What was done**
- Read eight policy sources: seven Open Library pages plus the Internet Archive Terms of Use, which the openlibrary.org footer links to. Each read is recorded with its retrieval time, page date and SHA-256.
- Made one header probe of a single work record. No rate-limit headers were returned. Nothing was harvested.
- Wrote the review with risks and a proposed operating envelope: operations/policy-reviews/open-library-2026-12-01.md.
- Updated the registry entry: status PENDING_FOUNDER_APPROVAL; contact null.
- Recorded blocker B-04. M02-T01 is BLOCKED on the founder decision.

**Key findings**
- **Limits:** 1 req/s by default; 3 req/s with an identified User-Agent (app name plus contact).
- **Bulk:** use the monthly dumps; the APIs are not a bulk backend.
- **Metadata:** no licence is declared; IA asserts no new rights.
- **Covers:** display only, with no rights statement. They are excluded from the envelope.
- **robots.txt:** disallows /search and /api. The proposal therefore selects the cohort through /subjects/{s}.json.
- **IA Terms (2014):** access is for scholarship and research purposes only, and collecting personal data is forbidden. This is a scope question escalated under Doc II Art. 68.

**Next**
- The founder approves, amends or rejects the envelope, supplies a User-Agent contact, and decides who submits the use-case form.
- Meanwhile M02-T02 to T05 (contract, HTTP client, mapper, bounded harvest) can proceed against recorded fixtures, with no live requests.

**Do not assume**
- That this review is legal advice.
- That approval would extend to covers, dumps, full text or public display.

## 2026-12-01 — M02-T01 approved (Chief Engineering Agent)

**Founder decision**
- The founder replied "Approve as written" to "Approve the proposed Open Library operating envelope?".
- Recorded in review §6. The registry entry is now APPROVED (approved_by founder, 2026-12-01).
- M02-T01 is VERIFIED WITHIN SCOPE. B-04 is resolved.

**Still open**
- B-05: live Open Library requests (M02-T06) need a User-Agent contact and the use-case registration.
- The IA scope question for public or commercial use. The approval covers the M02 research cohort only.
- C-14 and C-15.

**Note for implementers**
- The registry file status does not activate the source. An admin must still call approveSource with the §4 envelope (60/min, concurrency 1, 10,000/day, openlibrary.org, discover and index_metadata).
- M02-T02 to T05 build and test against recorded fixtures.

## 2026-12-01 — M02-T02 connector contract (Chief Engineering Agent)

**Assignment**
- Founder: "Yes, start M02-T02".

**What was built** (packages/core/src/discovery/)
- connector.ts: the Connector interface.
  - capabilities, with the source-policy operation each method needs;
  - list(scope, checkpoint);
  - fetch, returning ok, deleted (with redirect) or malformed;
  - a pure, synchronous map to canonical drafts, with unmapped source fields kept and issues listed;
  - health, which never throws.
  - Helpers: typed checkpoints (a page token, an ISO "since" marker and an emitted count, refused across connector versions); ConnectorError classes mapped onto job failures; strict JSON decoding; draft structural checks.
- connector-contract.ts: runConnectorContract(harness) returns a pass/fail result for each of 12 checks. It has no test-framework dependency, so it can also gate activation later.
- fixture-transport.ts: an in-memory transport with call logging and one-shot fault injection.
- A synthetic reference connector plus 15 single-defect variants (packages/core/test/discovery/fixtures/). tools/m02/contract-matrix.ts prints which checks each variant trips.

**Results**
- Contract: 12/12 checks on the reference connector; 0/15 variants missed.
- PGlite: 108 pass + 4 skipped.
- PostgreSQL 19.0: 112/112.
- Evidence: verification/evidence/M02/connector-contract.txt.

**Design decisions to know**
- Connectors never open sockets: they receive a SourceTransport. M02-T03 builds the real one (UA, allowlist, SSRF, limits).
- Connectors never write to the database. Checkpoint persistence and state transitions belong to M02-T05.
- A missing source field must yield null or an empty list plus a missing_field issue, never a default value. The suite checks this per field.

**Not done**
- Content retrieval (M04).
- Incremental listing (typed, but not implemented by any connector).
- No real connector yet: M02-T04 must pass this suite with recorded Open Library fixtures.

**Next**
- M02-T03 (outbound HTTP client) and M02-T04 (Open Library mapper) can proceed. Neither makes live requests until B-05 is resolved.

## 2026-12-01 — M02-T03 outbound HTTP client (Chief Engineering Agent)

**Assignment**
- Founder: "Yes, start M02-T03".

**What was built** (packages/core/src/discovery/)
- **address-policy.ts:** isPublicAddress, explicit and unit-tested.
  - IPv4 special-purpose ranges are blocked.
  - IPv6 is limited to global unicast 2000::/3 minus special blocks.
  - Mapped, compatible, NAT64 and 6to4 addresses are judged by their embedded IPv4.
  - Zone ids are refused.
- **http-transport.ts:** HttpTransport, the SourceTransport used by connectors. On every hop it checks:
  - the scheme, and refuses credentials in URLs;
  - an exact host[:port] allowlist;
  - its own DNS resolution, refusing the host if ANY answer is non-public;
  - then connects to the vetted IP (DNS pinning).
  It also handles:
  - a whole-attempt deadline;
  - size caps on wire and decoded bytes;
  - a redirect limit;
  - Retry-After honoured up to a cap (longer delays are returned to the job layer);
  - bounded jittered retries for 5xx, timeouts and network errors;
  - RateLimiter / sourceLimiter, which space starts per source and cap concurrency.
  - buildUserAgent / userAgentFromEnv: "Alexandria/0.1 (<contact>)". The contact must be an email address or an https URL.
- **source-transport.ts:** transportForSource(db, sourceId) builds the client from the APPROVED registry row only (allowlist, rate, concurrency).

**Results**
- Acceptance tests: 25/25 (verification/evidence/M02/http-transport-tests.txt).
- Mutation checks: 20/20 caught (mutation-checks.txt).
- Full suite: PGlite 133 pass + 4 skipped; PostgreSQL 19.0 137/137.
- **Defect found and fixed before commit:** under concurrency the limiter stamped the next start when the sleep ended, not when the caller resumed. A send could therefore start 48 ms after the previous one against a 50 ms interval. Each caller now stamps its own start before the next proceeds. A send-gap test pins this.

**Know this**
- Tests reach a loopback fault server only through an addressPolicy override that admits exactly that one ip:port. Production code never passes addressPolicy (transportForSource exposes it for tests).
- No live request is possible until ALEXANDRIA_HTTP_CONTACT is set (B-05).
- The HTTPS path (TLS verification of the hostname over a pinned IP) is not exercised locally. It is first exercised in M02-T06.
- The rate limiter is per process: run one worker per source queue.

**Next**
- M02-T04: Open Library mapper with RECORDED fixtures. Capturing those fixtures means live requests, so it needs B-05 (a contact) or fixtures the founder supplies.

## 2026-12-01 — M02-T04 Open Library connector and mapper (Chief Engineering Agent)

**Assignment**
- M02-T04 is the next task in the approved M02 plan; it was blocked only by B-05 (no contact to record fixtures with). The founder replied "I'll type a contact" and then supplied a project contact for the User-Agent. The contact is used only as `ALEXANDRIA_HTTP_CONTACT` at run time and is not stored in the repository.

**What was built** (packages/core/src/discovery/connectors/open-library/)
- **endpoints.ts:** the approved endpoint allowlist. Only `/subjects/{s}.json`, `/works/{id}.json`, `/works/{id}/editions.json`, `/authors/{id}.json`, `/books/{id}.json` and `/isbn/{n}.json`, with `limit`/`offset` of at most 4 digits. Everything else is refused before a request.
- **connector.ts:** `OpenLibraryConnector`, scope `{subject}` (works) or `{editionsOf}` (editions).
  - Listing pages by offset; a short page ends the listing.
  - Fetch: HTTP 404/410, `/type/delete` and `/type/redirect` become deletions; an HTTP redirect to another record becomes a deletion with `redirectTo`; a redirect anywhere else is refused.
  - Author records pass through `minimiseAuthor` (an allowlist: name, life dates, identifiers, bookkeeping). Withheld field names, never values, are kept under `alexandria:withheld`.
- **mapper.ts:** pure mapping of works, editions and authors. A field is consumed only when the draft represents it completely; everything else stays verbatim in `unmapped`. Placeholder publishers ("[publisher not identified]") are not publishers. Contributor roles map only when stated as translator, editor or illustrator.
- **historical-date.ts:** "Month D, YYYY", "Mon DD, YYYY" and "D Month YYYY" day forms, all seen in real records.
- **tools/m02/ol-record.ts:** records fixtures through `HttpTransport` under the APPROVED registry envelope, at most 25 requests per run, logging each request (never the User-Agent value). Run with `MSYS_NO_PATHCONV=1` in Git Bash.

**Results**
- 18 RECORDED fixtures; 22 logged requests (23 HTTP requests with the ISBN redirect hop), 0 retries, 0 blocked.
- Open Library and date tests 46/46 (verification/evidence/M02/open-library-tests.txt); contract suite 12/12 for edition and work harnesses.
- 224 recorded records map losslessly; ISBNs only on editions; only "xxxx" and "/1993" fail to parse.
- Mutation checks 35/35 caught (15 new). Full suite: PGlite 154 pass + 4 skipped; PostgreSQL 19.0 158/158.

**Know this**
- No real author-less work turned up in 350 subject-listed works across 7 subjects (ol-no-author-search.txt). The work-level "no author" case is SYNTHETIC; real author-less records are editions (all 104 Principia editions).
- The Newton fixture keeps Open Library's raw bytes, including a 311-character Wikipedia-sourced biography (person died 1727), so the tests can prove the connector does not store it.
- `/type/delete` and `/type/redirect` bodies follow Open Library's data model; neither has been observed live.
- The recording run was the first live use of the M02-T03 HTTPS path (TLS over a DNS-pinned address). Only success was observed; certificate failure is untested.
- Listing offsets above 9999 are refused (endpoint allowlist).

**Next**
- M02-T05: bounded harvest job on recorded fixtures. Decide there whether to map editions straight from the editions listing (full entries) instead of fetching each `/books/` record; that would cut the M02-T06 request count substantially.
- B-05 remains open for the use-case registration before M02-T06.

## 2026-12-01 — M02-T05 bounded harvest (Chief Engineering Agent)

**Assignment**
- M02-T05, started on the founder's "Yes, start M02-T05". Runs on RECORDED Open Library data only; B-05 is not needed until M02-T06.

**Commits**
- `6f54b82`: migration 0003, `discovery/harvest.ts`, the contract extension (inline listing payloads), tests and 10 new cohort recordings.
- `116590f`: stale-plan and pre-filled-bound tests, the `beforeTransaction` test hook, and the T05 mutation checks.
- `0c63a22`: removes a redundant status check in the quota statement (an equivalent mutant) and documents the transition condition as defence in depth.
- The records commit follows.

**What was built**
- **Migration 0003:** `harvest_cohort` (definition and its hash, status, pause reason, requests used), `harvest_cursor` (one per subject or editions stream: checkpoint, pages committed, admitted, done), `harvest_item` (every record the cohort admitted, in order, and where it came from) and `observation_rights`.
- **harvest.ts:**
  - `createCohort` is idempotent per id and definition.
  - `runHarvest` runs steps until the cohort completes or pauses.
  - `enqueueHarvest` and `harvestJobHandler` run it on the durable job queue.
  - Each step makes at most one source request and commits in one transaction with its audit event, re-checking its precondition under the cohort row lock.
  - Steps: page (list, admit, store inline records, advance the cursor), observe, accept, resolve, finalize, complete, pause.
- **Contract:**
  - `ListPage.payloads` lets a listing carry full records; `SourcePayload.container` names the page they came from.
  - The Open Library editions listing uses this, so the Principia's 104 editions cost 3 requests, not 104.

**Interpretations the founder should know**
- **"Rights decision recorded per observation"** is recorded as an EVALUATION per observation (`observation_rights`: allowed, reason, the decision ids relied on), for index_metadata and for acquire.
  - `rights_decision` rows need a named human reviewer, so a system job does not write them.
  - On approved Open Library records, index_metadata is allowed by source policy, and acquire is denied as unknown rights.
- **"Indexed-ready" is the AX-041 state `external_only`:** metadata accepted and identity settled, nothing to acquire. M03 indexing moves records on from there.
- **requests_used counts committed requests.** A request whose step was rolled back, or which lost a race to another worker, was sent but is not counted. The transport's per-source rate limit still applies to every request.

**Results**
- Harvest tests 18/18 on PostgreSQL 19.0 (`verification/evidence/M02/harvest-tests.txt`): 17 on PGlite plus the process-kill test.
- **Directed cohort:** the Principia, Newton and 104 editions in 5 requests. Page audits carry the recorded page hashes.
- **Subject cohort:** 3 of 50 listed works, their 4 authors and 2 editions each, in 11 requests.
- **Crash acceptance:**
  - Killed after every transition and replayed, and killed inside every transaction: 0 duplicate source_records. State, cursors, rights and audit trail equal an uninterrupted run.
  - The cursor resumes at offset 50 after its first committed page.
  - Real worker processes on PostgreSQL were SIGKILLed 19 times inside a transaction and 19 times after a commit; the result equals an uninterrupted run.
- **Re-running a completed cohort** (directly and through the job queue): 0 new rows in 17 tables, 0 requests.
- **Mutation checks:** 48/48 caught (13 new). Full suite: PGlite 171 pass + 4 skipped; PostgreSQL 19.0 176/176.

**Know this**
- The first mutation run found that the three guard mutations SURVIVED: every test ran one worker, so no step ever committed on a stale plan. A `beforeTransaction` test hook now lets a test commit another worker's step in between, and those mutations are caught.
- One M02-T04 mutation ("a full page ends the listing") no longer matched its line after the inline-payload change and showed NOT APPLIED in the full run. Its pattern was updated and it was re-run alone on the same commit (caught); `mutation-checks.txt` says so.
- The completion guard is not mutation-tested. Only a commit landing between the planner's two reads (items, then cursors) can reach it.
- **No schema column (kept in the raw payload instead):** subjects, work subtitles, agent life dates.
- **Not handled yet:**
  - Name-only contributors are not deduplicated.
  - A changed hash on re-observation is ignored (continuous sync, AX-041.03).
  - Editions take language and translated_from only when exactly one is stated.

**Next**
- M02-T06: the first live cohort. It needs the Open Library use-case registration (B-05), submitted by or for the founder.
- After that, the M02-end independent review. C-14 and C-15 remain open for the founder.

## 2026-12-01 — M02-T06 live Open Library cohort (Chief Engineering Agent)

**Assignment**
- M02-T06, started on the founder's "Submitted, start M02-T06" after the founder filled in the Open Library use-case form (CEA supplied suggested answers; the founder submitted it). B-05 is recorded as resolved on the founder's report; Open Library does not confirm registrations.

**Commits**
- `ce6de6c`: per-source daily quota (migration 0004), `resumeCohort`, authorization on cohort creation and resume, `tools/m02/live-cohort.ts`, and a de-flaked transport rate test.
- `1c4b3fe`: the live cohort takes the first 20 editions of each work.
- `388ce3a`: D-06 fix (deterministic, ranked similarity pool) with a regression test; offline restart option for the replay; the new mutation checks.
- `0c63a22`: removes a redundant status check in the quota statement (an equivalent mutant) and documents the transition condition as defence in depth.
- The records commit follows.

**What ran**
- **Live quota test:** a separate database with Open Library approved at a daily budget of 3. The cohort paused after exactly 3 requests ("daily request budget reached … 3 of 3"); a second run sent 0.
- **Live cohort:** subjects philosophy, mathematics, african_literature and medieval_literature; 250 works each; the first 20 editions of each work. Three processes: SIGKILL inside transaction 5,000, SIGKILL after commit 20,000, then completion. 09:27–10:27 UTC.
- **Checks without the network:** the captured responses (`var/live/`, ignored) were replayed on fresh databases, uninterrupted and with the same kills, and compared.

**Results** (`verification/evidence/M02/live-cohort-*.txt`, `live-cohort-requests.tsv`)
- 3,311/3,311 requests succeeded; 0 failed, 0 retries, 0 blocked; 3 repeated URLs (D-05). 24.0 MiB.
- Rate: every send at least 1,000 ms after the previous one in its process; busiest minute 60.
- Latency per HTTP attempt p50 415 ms, p95 734 ms.
- 997 unique works (3 shared between subjects), 12,631 editions, 1,294 author records, 1,647 agents, 34,108 identifiers.
- 27 merge candidates for review (0 automatic merges); 594 editions unresolved because another edition carries the same ISBN.
- 0 duplicate source_records.
- **Restart acceptance:**
  - The first comparison (restarted live run vs uninterrupted replay, same code) matched in records, items, cursors, rights and cohorts. It differed by 1 merge candidate.
  - Root cause: D-06, the similarity pool `limit 50` without an order, present since M01. It is not caused by the restart.
  - After the fix, a restarted and an uninterrupted offline run are equal in every compared part, including all 60,729 audit-trail rows, and both equal the live database.
- Mutation checks: 53/53 caught at `388ce3a` (5 new: daily quota reservation and ceiling, authorization on create and resume, unordered similarity pool). Full suite: PGlite 176 pass + 4 skipped; PostgreSQL 19.0 181/181.

**Know this**
- **Replay, not a second live run:** "final counts equal an uninterrupted run" is checked against a replay of the captured live responses. A second live run would cost another 3,311 requests, and Open Library data can change between runs.
- **Rate limiter per process:** the limiter is per process. At the two restarts, 896 ms and 937 ms passed between the last response and the next request.
- **A 53-second stall:** one logical request took 52,983 ms; its HTTP attempt took 437 ms. The process stalled after the response. Cause not identified.
- **Re-listed editions pages (D-05, open):** a work in two subjects has its editions page listed again by the second cohort (3 requests).
- **Where the catalogue lives:** a local Docker database (`alexandria_m02t06_live`) and the capture. The test database container is not a durable store; the capture can rebuild it with `live-cohort.ts replay`.
- **Maturity:** stays L3. Whether one bounded field test justifies L4 ("integrated") is for the M02-end review.

**Decisions for the founder**
1. The M02-end independent review, then M02 sign-off.
2. Whether to keep the live catalogue as the M03 working set. M03-T07 needs a live-harvested catalogue; it currently exists only locally.
3. C-14 and C-15 remain open.

## 2026-12-01 — M02-end independent review (Chief Engineering Agent)

**Assignment**
- The M02-end independent review, started on the founder's "Start the review" after the first push of `main` to the public GitHub remote.

**Commits**
- `fc7c43b`: fixes for all 22 findings of the two auditors, migration 0005 (`harvest_item.settled`, `harvest_cohort.run`), `request-quota.ts`, stricter mutation runner.
- `345acea`: fixes for the re-audit's findings (N1–N4, B-M1 and B-M2 remainders) and the mutation survivors; the kill switch and quota per HTTP request, reserved before the rate slot.
- `0c63a22`: removes a redundant status check in the quota statement (an equivalent mutant) and documents the transition condition as defence in depth.
- The records commit follows.

**What ran**
- Auditor A (transport, connector, mapper) and auditor B (harvest, quota, jobs, identity, live evidence): independent read-only agent sessions with scratch reproductions; no network. Auditor B read the live databases with SELECT only.
- Re-audit of `fc7c43b` by a third session (PGlite only).
- Offline replay of the live capture with the review code (`0c63a22`), killed three times and resumed: equal to an uninterrupted replay. Against the live database it adds two creators the mathematics cohort had missed (B-H1 on real data; `live-cohort-restart.txt` §4). The live report gained the shared-records line (B-L7).
- Full suites at `345acea` and again at `0c63a22`: PGlite 212 pass + 5 skipped; PostgreSQL 19.0 218/218. Mutations: 93 mutations on PostgreSQL at `345acea`: 91 caught; the 2 survivors were equivalent mutants (one redundant check removed in `0c63a22`, one defence-in-depth condition kept and documented); the 6 quota mutations re-run at `0c63a22`: 6/6 caught.

**Know this**
- **Shared source records.** Source records are shared by every cohort of a source, so per-cohort effects are tracked per cohort (`harvest_item.settled`) and a `settle` step catches up a cohort whose shared work another cohort finalized. Sequential cohorts never need it (tested).
- **Lock mode.** The step guard locks the source record `FOR NO KEY UPDATE`. `FOR UPDATE` also blocked other cohorts' foreign-key checks and hung the new two-connection test.
- **Quota order.** The quota unit is reserved before the rate-limiter slot. In between, a database round trip shifted sends closer than the interval (35 ms at 50 ms under load); this was introduced by the first fix and caught by the rate test.
- **CI (D-08), fixed.** The PostgreSQL job failed on the first two pushes. CI now reports failing tests as public check-run annotations (`2afbb0b`), which named the cause: a rate-limiter test stamped sends after the limiter resumed them and saw 49.99 ms at a 50 ms interval. The limiter was right; the test now checks its granted starts exactly (`7141af4`). Both CI jobs passed on `90507d3`.
- **Open (D-07, low):** a harvest job dead-lettered by `claim()` leaves its cohort `running` without a job; recover with `pauseCohort` and `resumeCohort`.
- **Not re-audited:** the corrections in `345acea`.
- **Maturity:** both auditors and the CEA find L3 the right level; nothing above it is claimed.

**Decisions for the founder**
1. M02 sign-off.
2. (Done: pushed through `90507d3`; CI green.)
3. Whether to keep the live catalogue as the M03 working set (M03-T07 needs one).
4. C-14 and C-15 remain open.

## 2026-12-01 — M02 approved; M03 started (Chief Engineering Agent)

**Founder decision:** "M02 approved, start M03".

**M03 order:**
- T01 (search_document builder) and T03 (gold query set, committed before any evaluation) do not depend on each other and start first.
- T02 (search API) follows T01; T04 (federation), T05 (web app) and T06 (accessibility) follow T02; T07 (end-to-end) comes last.

**Founder decisions (2026-12-01, answered before T01):**
- **T04:** federation looks up identifiers only (ISBN and OLID, through the approved `/isbn/` and `/works/` endpoints). Free-text federation is out of scope and shown as partial coverage. The envelope is unchanged.
- **Working set:** the live M02 catalogue (`alexandria_m02t06_live`, rebuildable offline from the capture). The T03 gold set is labelled against it.
- **T07:** the link check requests the record's approved `.json` URL and verifies that the UI link points at that record's page. No HTML request is made.
- **T05/T06 downloads:** approved: Next.js and React from npm (exact pinned versions, lockfile committed), and `npx playwright install chromium`.

**Questions that were open when M03 started:**
- **T04:** the approved Open Library envelope has no free-text endpoint (robots.txt disallows `/search`), so federation can only look up identifiers (ISBN, OLID).
- **T05/T06:** the Next.js version pin (ADR-002), and a browser download for automated accessibility checks.
- **T07:** checking that an outbound link answers 200 means one HTML page request to openlibrary.org, which the envelope excludes.
- **Working set:** whether the live M02 catalogue is M03's working set.
- **C-14 and C-15:** still open; the conservative readings stay in force.

## 2026-12-01 — M03-T01 derived search documents (Chief Engineering Agent)

**Assignment**
- M03-T01, first task of M03 after the founder's "M02 approved, start M03" and the four M03 decisions.

**Commits**
- One commit: migration 0006, `search/documents.ts`, the harvest event, `search.rebuild` permission, tests, `tools/m03/`, ADR-006 and the records. Local only; `4aa4032`, `471f5a0`, `72645e8` and this commit await the founder's push approval.

**What was built**
- **Migration 0006 and ADR-006:** `search_document`, `search_index_build`, `search_consumer_state`, and the immutable SQL function `search_tsv`.
- **Builder:** canonical tables and rights evaluations only.
  - A work is indexed only while it is active and `index_metadata` is allowed, with no jurisdiction, so any country's denial applies (C-14).
  - Edition fields and source records appear only while each of them is indexable.
- **Consumer and rebuild:**
  - The consumer delivers work, rights and source events in batches. A failing batch falls back to `drain` with dead-lettering.
  - Each cycle also runs a time pass for decisions that expired or became effective.
  - The rebuild runs in one transaction, is recorded and is audited.
- **Harvest:** links and withheld-state changes now publish `work.changed` (`observed`).

**Interpretations the founder should know**
- **The `indexed` record state is not used.** The presence of a work's document is its index state, so the derived index never writes canonical state.
- **"Prohibited fields"** is read field by field:
  - an edition's title, language, publisher, dates, identifiers and contributors;
  - a source record's listing.
  A denial of the work removes the whole document. Snippets and caches do not exist yet, so `search_document` is the only thing purged.
- **Rights are evaluated without a jurisdiction** (any country's denial applies). A per-country index is a T02 or later question, if wanted.

**Results**
- **Tests:** search 6/6 on PGlite and PostgreSQL 19.0. Full suite: PGlite 218 pass + 5 skipped; PostgreSQL 19.0 224/224.
- **Working set:**
  - Incremental delivery of 27,257 events equals a rebuild and a second rebuild (997 documents, one set hash).
  - A rebuild takes 51 s; incremental delivery of the whole history took 176 s.
- **Mutation checks:** 13/13 caught.
  - Four earlier survivors showed test gaps: a record linked to an existing work, field-level record rights, events vs the time pass, and a stale split survivor. Each now has a test.
  - One defect was found: `finished_at` took the transaction start.

**Know this**
- **The M02 live database is gone.**
  - The test container keeps its data on tmpfs. It was stopped at 16:36 UTC by a fast shutdown, not by the CEA, and every database in it was lost.
  - The CEA restarted the container and replayed the capture offline into `alexandria_m03_working`: the same 3,311 responses, the current code, no network.
  - This replay includes the two creators the live run had missed (B-H1), so the T03 gold set will be labelled against this replay, not the original live database.
  - Anything stored only in that container is lost whenever it stops. The capture under `var/live/` is the durable source.
- The search tests' cohort recordings are unchanged.
- **Harvest event volume:** the harvest now publishes about one `observed` event per linked record, which doubles a harvest's outbox volume.

**Next**
- M03-T03: commit the gold query set, labelled against `alexandria_m03_working`, before any evaluation.
- M03-T02: search API, with `pg_trgm` and ranking.

## 2026-12-01 — M03-T03 gold query set and evaluation harness (Chief Engineering Agent)

**Assignment**
- M03-T03, after M03-T01 and the founder's "Yes, continue". CI was green on `6aa0214` (both jobs) before starting.

**Commits**
- One local commit: the gold set, README, thresholds, selection and pools under `verification/benchmarks/m03-search/`, `search/evaluation.ts` and its tests, `tools/m03/gold-select.ts`, `tools/m03/gold-pool.ts`, and the records. It must land before any M03-T02 evaluation run (Doc IX commit order).

**What was built**
- **Gold set:**
  - 62 queries, 107 judgements, keyed by Open Library work id.
  - Targets are drawn by seed from SQL pools.
  - Queries are written from their targets by a fixed rule per category.
  - Candidate works are listed by simple rules (identifier, title and creator words, source subject) and graded on a 3/2/1 scale.
- **Harness:** a library that scores any search function. It has no command line yet: T02 adds the runner once a search exists.
- **Thresholds (founder's choice, before any run):**
  - identifier work first 12/12;
  - recall@10 ≥ 0.80 and nDCG@10 ≥ 0.70 overall;
  - known-item titles ≥ 0.90; names ≥ 0.80;
  - p50 ≤ 100 ms and p95 ≤ 250 ms;
  - no repeated works and no failures.
  - Topic and absent queries are reported, not gated.

**Interpretations the founder should know**
- **The judge is the CEA,** which will also build the search. Drawing targets by seed, writing queries by rule and freezing the set before any ranking limit the bias. A human review of the set before T02's run would remove it.
- **Topic judgements follow Open Library's subject tags.** Subjects are not in the search documents (ADR-006), so topic queries are expected to score low; they are reported, not gated.
- **The pool rules were corrected once,** after the first draw and before any query was written:
  - the surname parsing;
  - one person recorded twice is no longer counted as an ambiguity;
  - a source date error (Sartor resartus dated year 19) is excluded.
  The README records each correction.

**Results**
- The selection reproduces byte for byte. All 104 judged works are active in the working set. The absent works were confirmed absent by Open Library id, title and ISBN.
- Harness tests 8/8. An oracle scores 1 on every scored query.
- Mutation checks 14/14 caught. Two first-run survivors were redundant checks, now removed; two were test gaps, now covered.
- Full suite: PGlite 226 pass + 5 skipped; PostgreSQL 19.0 232/232.

**Know this**
- **Run the T02 benchmark against version 1 of the gold set.** Any change to the set after the first run makes a new version.
- **Results are reported unedited**, every gate listed whether it passes or not.
- **The working set lives on the test container's tmpfs.** Rebuild it from the capture before the benchmark if the container has stopped.

**Next**
- M03-T02: the search API (FTS, trigram, identifiers, filters, cursor pagination, result contract). Then the first benchmark against these thresholds.

## 2026-12-01 — M03-T02 versioned search API and first benchmark (Chief Engineering Agent)

**Assignment**
- M03-T02, after M03-T03 and the founder's "proceed".

**Commits**
- `1c231d5` (local): migration 0007, the query module, the HTTP API, contract tests and the benchmark runner. Committed before the first gold-set run, so the run names a clean commit.
- A second local commit: the run's outputs (`verification/benchmarks/m03-search/runs/run-1.*`), the evidence and the records.
- Neither is pushed. Origin is at `6aa0214`; `8f54fd1` (T03) is also local.

**What was built**
- **Index:** `pg_trgm`, a derived `titles_normalized` column (every title, accent-free), trigram indexes. Index version 2.
- **Query:** identifiers matched exactly, otherwise full text plus title and creator trigrams with a fixed score; five filters; keyset cursors bound to query and filters; explained zero results; every result `local`.
- **HTTP:** `/api/v1/search` and `/api/v1/health` on `node:http` (no new dependency), correlation ids, explicit error codes, a request log without queries. `node packages/core/src/api/serve-cli.ts` serves on 127.0.0.1:8787.

**Results**
- Contract tests 10/10 on PGlite and PostgreSQL 19.0. Mutations 32/32 caught (the first run's survivor, the exact-title term, now has a test).
- Full suite: PGlite 236 pass + 5 skipped; PostgreSQL 19.0 242/242.
- Gold-set run 1: all 9 gates pass (recall@10 0.891, nDCG@10 0.896, p50 35.7 ms, p95 55.5 ms). Every known-item and name category scored 1.000; topic 0.211.

**Interpretations the founder should know**
- **The perfect known-item scores are not a measure of general quality.** The queries were written by rule from the stored titles, and the same agent wrote the gold set and the search. They show that the catalogue's own words find their works. A human-written query set would test more.
- **Design changes before the run, while writing tests:** the trigram threshold went from 0.4 to 0.3 (a two-typo query scored 0.33), and "ISBN 123…" without a colon is now read as an ISBN. Both happened before `1c231d5`; nothing was changed after the run.
- **D-09 (open, low):** a text query with no real match returns approximate matches (3 of 4 absent queries did), each labelled `approximate`, but the page does not say that nothing matched exactly. Proposed fix: an `approximate_only` explanation and a UI notice (T05). A ranking change would need a new, separately reported run.
- **`run-1.json` says `uncommittedChanges: true`.** At that moment the only change in the tree was the run's own output directory, created when the run started.

**Know this**
- After migrating any database to 0007, run `node tools/m03/search-index.ts rebuild` (index version 2).
- The working set is on the test container's tmpfs. If the container stops, replay the capture and rebuild before any further run.

**Next**
- M03-T04: federation by identifier (founder decision: identifiers only).
- M03-T05: the Next.js web app over this API (downloads approved); show approximate matches as such (D-09).

## 2026-12-02 — M03-T04 bounded federation by identifier (Chief Engineering Agent)

**Assignment**
- M03-T04, after the founder's "Start T04". Scope from the founder's M03 decision: identifiers only, approved JSON record endpoints only.

**Commits**
- `2022538` (local): migration 0008, `search/federation.ts`, API wiring, contract tests and the live check tool. Committed before the live check, so the check names a clean commit.
- A second local commit: the live check's outputs, the evidence, ADR-007 and the records.
- Neither is pushed. Origin is at `dd062ee`.

**What was built**
- An identifier query the catalogue does not hold is asked of Open Library within 2.5 s, through the approved registry transport (same limiter and daily budget as the harvest).
- Answers come back as `external_results`, separate from local results: held_locally false, the Open Library page link, retrieval time. No work is created.
- Every search response now has `coverage` (what each source did) and `partial_coverage`. Text and filtered queries are not federated and say so.
- A cache of permitted metadata only (24 h found, 1 h not found; failures never cached; withdrawn with the source).

**Results**
- Contract tests 13/13 on PGlite and PostgreSQL 19.0; 36/36 mutation checks caught.
- Full suite: PGlite 249 pass + 5 skipped; PostgreSQL 19.0 255/255.
- Live check (3 requests): see `verification/evidence/M03/federation.txt` §5.

**Interpretations the founder should know**
- **D-10 (open, medium): a first ISBN lookup usually times out.** Open Library answers `/isbn/` with a redirect, so a lookup is two requests, and the approved 1 request/second limit spaces them by a second; live, the answer took about 3.45 s against the 2.5 s budget. The page says Open Library did not answer in time, the late answer is cached, and asking again shows it. Options: a longer budget, a "check again" action in the UI, or a higher approved rate. This is your choice.
- **Partial coverage is shown on every text query.** Open Library is never searched by text (your decision), so every text response says so. The UI (T05) should show this quietly, not as an error.
- **Open Library's own data is shown as stated,** e.g. "1853" as the first publish date of Pride and Prejudice.

**Know this**
- After migrating a database to 0008 nothing needs rebuilding; the cache fills as identifiers are asked.
- `serve-cli.ts` asks Open Library only when `ALEXANDRIA_HTTP_CONTACT` is set; otherwise responses say Open Library is unavailable.

**Next**
- M03-T05: the Next.js web app over this API (show external results, partial coverage, D-09 and D-10 states).

**Founder decision after T04 (2026-12-02):** D-10 is handled in the UI: "Check again in UI". The 2.5 s budget and the approved rate stay. T05 shows a "check again" action for a source with status `timed_out`; asking again joins the lookup still running or is answered from the cache.

## 2026-12-02 — M03-T05 web app: search and work pages (Chief Engineering Agent)

**Assignment**
- M03-T05, after the founder's "Start T05". Includes the founder's D-10 decision (a "check again" action) and the D-09 notice.

**Commits**
- One local commit with the code, tests, evidence and records. Not pushed; origin is at `6209c2c`.

**What was built**
- `packages/web`: a Next.js 16.4.6 app (pinned exactly with React 19.3.1, as approved; ADR-008). It is a client of the core API and renders on the server. Next.js telemetry is switched off for every run.
- Search page: filters, results with source and access labels, the API's explanation, per-source coverage, "Check Open Library again" for a source that timed out, external results in their own section marked "Not held by this library", paging, and error states that never read as "no results".
- Work page: a Knowledge Passport subset from the new `GET /api/v1/works/{id}`: about the work, editions, sources with retrieval time and SHA-256, rights per action, assessments and links. Every missing field says why (Unknown, Not assessed, Not held, Not available yet).
- API additions: the `approximate_only` explanation (D-09 fixed, ranking unchanged), and `source_name` and `record_kind` on each result source.
- Gates: a no-mock-data check of the app code, and web state tests against the production build, in `npm run verify` and in both CI jobs.

**Results**
- Web state tests 13/13 on PGlite and PostgreSQL 19.0; 25/25 mutation checks caught. Full suite: PGlite 253 pass + 5 skipped (an earlier full run failed one T04 timing test under parallel load, 717 ms against 700 ms; D-12, open); PostgreSQL 19.0 259/259; web state tests 13/13 on both.
- 12 screenshots (375, 768 and 1440 px) on the working set, visual evidence only: `verification/evidence/M03/screenshots/`.

**Interpretations the founder should know**
- **Design tokens are a DRAFT** (ivory, ink navy, restrained gold, system fonts). They need your approval of the brand identity before they are frozen (Doc VI). The screenshots show them.
- **D-11 (open, low): a missing work's 404 page needs JavaScript.** Next.js 16.4.6 answers 404 correctly but sends an empty HTML body for `notFound()` and draws the text in the browser; I reproduced it with a one-line page. Fix options are in KNOWN_DEFECTS; to be decided with T06 (accessibility).
- **Search results count edition records instead of listing them.** A work with 20 editions showed 20 source links per result and made a phone page 11,920 px tall. Each result now links the work's own source record and says "N edition records", linking to the work page's provenance table.
- **Phones: the work page no longer scrolls sideways.** The screenshots showed it 905 px wide at 375 px (the provenance table stretched the page). Fixed in CSS; the screenshot tool now fails if any page is wider than its viewport.
- **Text searches show a quiet note** that Open Library is not searched by text (your decision), styled as a notice, not as an error.

**Know this**
- Run the API, then the web app: `ALEXANDRIA_API_URL=http://127.0.0.1:8787 npm run start -w @alexandria/web` after `npm run build:web`.
- `npm run test:web` builds the app and starts its own API and database; it needs no running services.
- Screenshots: `tools/m03/web-screenshots.ts` (federation off, so nothing leaves the machine).

**Next**
- M03-T06: accessibility (axe scan, keyboard journey, computed contrast of the draft tokens), and the D-11 decision.

## 2026-12-02 — M03-T06 accessibility (Chief Engineering Agent)

**Assignment**
- M03-T06, after the founder's "Start T06". Founder decisions at the start: install axe-core 4.14.1, and fix D-11 with Next.js Proxy.

**Commits**
- One local commit with the code, tests, evidence and records. Not pushed; origin is at `88f6d9b` (CI green on it).

**What was built**
- Accessibility tests (`packages/web/e2e/accessibility.test.ts`, Chromium through Playwright):
  - an axe-core scan of 16 page states at 1440, 375 and 320 px, with a reflow check;
  - the keyboard-only journey search → filter → open work → follow source link, with and without JavaScript;
  - the computed contrast of every rendered text.
- Token contrast (`contrast.test.ts`, `contrast-pairs.ts`): every colour pair the stylesheet uses, computed from `globals.css` against WCAG 2.2 AA.
- D-11 fixed: `packages/web/proxy.ts` answers a missing work before React renders, so the 404 page is in the server HTML.
- `tools/m03/web-a11y-scan.ts` runs the same scan on the working set; `tools/m03/mutation-check-t06.mjs` holds the 17 mutants.

**Results**
- axe: 0 violations of any impact in 48 test scans and 24 working-set scans. Keyboard journey: complete in both runs, with a visible focus at every stop. Contrast: 26/26 token pairs meet AA (lowest text pair 4.88:1, the gold label); every rendered text meets its ratio. 17/17 mutation checks caught.
- Full suite: PGlite 253 pass + 5 skipped; PostgreSQL 19.0 259/259; web tests 20/20 on both.

**Interpretations the founder should know**
- **This is automated checking, not a conformance claim.** No screen reader was used and no person reviewed the pages; axe finds only part of WCAG failures. A screen-reader pass is the natural next check.
- **The gold accent is the tightest pair** (4.88:1 against 4.5:1 needed). If the brand palette lightens the gold, the tests will fail and say which pair.
- **The gate is stricter than asked:** the test fails on any axe violation, not only serious or critical ones. One moderate one was found and fixed (no level-1 heading on the work page when the API fails).
- **The work page now makes two API requests** (the Proxy's existence check, then the page). That is the cost of D-11's fix.
- **CI now downloads Chromium** (Playwright's pinned build) in both jobs, which adds time to each run.

**Know this**
- `npm run test:web` now runs 20 tests and needs Playwright's Chromium (`npx playwright install chromium`, already done on this machine).
- With `ALEXANDRIA_A11Y_EVIDENCE=<dir>` the web tests write the scan, the journey and the contrast tables as JSON.

**Next**
- M03-T07: the end-to-end journey against the live-harvested catalogue (a known work found, its source link answering HTTP 200 at test time, an outage shown in the UI).

## 2026-12-02 — M03-T07 end-to-end journey (Chief Engineering Agent)

**Assignment**
- M03-T07, after the founder's "Start T07". Founder decision from the M03 start: the link check requests the record's approved `.json` URL and checks that the UI link points at the record page; no HTML request.

**Commits**
- One local commit with the code, tests, evidence and records. Not pushed; origin is at `94d8551` (CI green on it, run 46857052393).

**What was built**
- `tools/m03/journey-e2e.ts`: the end-to-end journey on the M03 working set (the replay of the M02 live capture), in Chromium against the production build. It types gold query Q13 into the search page, checks the known work's result, source label, work page and provenance row against its source_record, follows the source link (answered locally), makes one live request to the record's `.json` endpoint, then simulates an Open Library outage (HTTP 503, then a dropped connection) and checks the warning on screen. On every search page it visits it runs the AX-106.03 check.
- The search page offers "Check {source} again" for a source that could not be asked (`failed`), not only for one that answered too late.
- Tests: an outage switch in the web test harness; "a source outage is a partial-source warning with check again" and "a count of matches is shown only above a working result list (AX-106.03)" in `pages.test.ts`; an outage state in the accessibility scan. `tools/m03/mutation-check-t07.mjs` holds 8 mutants.

**Results**
- Live journey (2026-12-02 10:13 UTC): 18/18 checks pass. Q13 found at rank 1 of 3; `GET https://openlibrary.org/works/OL606930W.json` → HTTP 200 in 1,229 ms, the same bytes as harvested. Outage: warning and check-again on screen in both modes, no error, no results.
- 8/8 mutation checks caught. Full suite: PGlite 253 pass + 5 skipped; PostgreSQL 19.0 259/259; web tests 22/22 on both.

**Interpretations the founder should know**
- **Check again now also follows an outage.** Your D-10 decision covered a source that answered too late. I extended the link to a source that could not be asked at all (an HTTP error or a network failure), since the next try may succeed and failures are never cached. A source that is not permitted, or cannot take the query, still gets no link. Say if you want it limited to timeouts again.
- **The outage is simulated.** It is injected at the transport the federation uses; Open Library was not down. Only the link check was live, and only for one work.
- **Gold query Q62 was not used for the outage.** Its answer has been cached since the T04 probe (until 2026-12-03 04:51 UTC), so the outage would never reach the source. An ISBN that is neither held nor cached (9780140449136) was used instead, and the tool asserts both.
- **A mislabelled counter in the evidence.** `journey.json` says "Open Library requests today: 3314 → 3315"; those are totals over all days. Today's row went 3 → 4 (the 3 are the T04 probe). The check is still right: exactly one request was made. The tool is fixed; I did not spend a second live request just to relabel it.
- **Two things I noticed on the work page, not changed:** the provenance table lists the work record after its edition records, and its "State" column reads "External only" for a harvested record, which a reader may take to mean the record is not held here.

**Know this**
- Running the journey again makes one request to openlibrary.org and needs `ALEXANDRIA_HTTP_CONTACT` at run time; `--dry-run` skips the live request.
- AX-106.03 also requires a deployed environment, which does not exist; the ledger records it as partially implemented.

**Next**
- M03 is complete in code: T01 to T07 are verified within scope. Next is the M03-end review and the founder's M03 decision. Pushing `main` needs your approval.

## 2026-12-02 — M03-end independent review (Chief Engineering Agent)

**Assignment**
- The M03-end independent review, started on the founder's "Start the M03-end review", run like M02's. Steps: read-only auditors, CEA confirmation of each finding, fixes with regression tests, a re-audit by a third session, records.

**Commits**
- `b292307`: fixes for the 18 findings of the two auditors (migrations 0009 and 0010).
- `c5f377f`: fixes for the re-audit's N1–N12 and survivors S1–S4 (migration 0011); two corrected tests for survivors in the mutation run.
- `80506ab`: the records. Pushed on the founder's approval (2026-12-02); CI green on `80506ab`, both jobs (run 46900742710).

**What ran**
- Auditor A covered search documents, the query API, federation, the passport and the gold-set method. Auditor B covered the web app, the no-mock gate, accessibility and the journey evidence. Both were independent read-only agent sessions with scratch reproductions; neither contacted openlibrary.org.
- The re-audit of `b292307` ran with PGlite, its own PostgreSQL databases and the real `next start` build, and tried mutants on a copy of the repository.
- Mutation checks: 58/58 caught (`review-mutation-checks.txt`). The re-audit mutants ran on PostgreSQL 19.0 so the races run. Full suite at c5f377f: PGlite 275 pass + 6 skipped; PostgreSQL 19.0 285/285; web tests 30/30 on both. Three earlier full runs failed only D-12’s timing test, while the machine ran every test 2 to 4 times slower (D-12).
- `alexandria_m03_working` was migrated to 0011 (nothing pending; the read-time check costs 0.011 ms). Gold-set run 2 at index version 3 has the same means and gates as run 1.

**Know this**
- **Read-time rights.** Before every search and work page, the API applies every pending rights event, merge and split (`search_read_time_event`, filled by a trigger), then the time pass. It waits at most 3 s for the writer lock.
- **Fail closed.** While a rights event cannot be applied, searches and work pages answer 503. Rights events are never dead-lettered. That was my interpretation of your A-H1 decision; say if you want it otherwise. Recovery is by hand, and only a log line says so: there is no alerting.
- **One document writer at a time.** Every writer takes advisory lock 7300301 and evaluates rights at the clock it reads after taking it. Without that, a loop batch that started before a denial could undo the read-time check, and nothing would correct it (N1, the re-audit's high finding).
- **Shared send slot.** It spaces the starts the database grants. An arrival at the source can be closer than one interval (opening a connection, a stall); the rate per minute and one at a time hold. It has been tested with two transports in one process, not across operating-system processes or live.
- **Held identifiers (N4, your decision).** An identifier on a local work, edition or record that no shown work carries is not looked up, and the page does not say why. Cached answers for a work's identifiers are deleted when a rights event for it is applied.
- **Races.** The races (N1, N7, S2b) are tested on PostgreSQL only.
- **Not re-audited.** The corrections in `c5f377f` were not re-audited by a fourth session. They are covered by regression tests and 20/20 mutants.

**Decisions for the founder**
1. M03 sign-off.
2. (Done: pushed through `80506ab`; CI green.)
3. Whether the N5 interpretation (503 until fixed by hand) stands.
4. C-14 and C-15 still await your confirmation (C-14 implemented on the conservative reading, C-15 per the M01-T11 acceptance).

## 2026-12-02 — M03 approved; M04 started (Chief Engineering Agent)

**Founder decision:** "M03 approved, start M04".

**Founder decisions at M04 start (2026-12-02):**
- **Storage:** a filesystem adapter for development, plus an S3 adapter. Both pass one contract suite, run against a local MinIO container (exact pinned image, download approved). No cloud account or bucket before M05.
- **First artifact source:** Project Gutenberg (ADR-004). Its terms, licence and trademark notice, and robot policy are reviewed first (M04-T01). Nothing beyond those policy pages is requested until you approve the envelope.
- **Parsing:** plain text, HTML and EPUB, parsed in TypeScript in a separate process with time, memory and size limits and no network. No Python yet; PDF, images and OCR wait until a source needs them (ADR-002 updated when a parser ADR is written).
- **Uploaders:** named staff (you and reviewers), with signed session tokens issued from the command line. No public sign-up; no passwords or email collected.

**M04 tasks and order:**
- Tasks:
  - T01: the Gutenberg policy review, which ends in your approval.
  - T02: artifact storage and fixity.
  - T03: the isolated parser.
  - T04: Gutenberg artifacts.
  - T05: the reader.
  - T06: staff sign-in and contribution.
  - T07: rights denial and takedown.
  - T08: the report and correction queue.
  - T09: end-to-end on a small genuine corpus.
- Order:
  - T01 and T02 do not depend on each other and start first; T01 waits on your approval before T04.
  - T03 follows T02. T05 and T06 follow T03; T04 follows T01, T02 and T03. T07 follows T04, T05 and T06; T08 follows T05; T09 comes last.

**Interpretation for you to check:** private bookmarks, highlights and notes (AX-027.01) need reader accounts. Under staff-only accounts I left them to M06's personal library: M04 readers are anonymous. Say if you want them for staff in M04.

**Next:** M04-T01 (Gutenberg policy review) and M04-T02 (storage).

## 2026-12-02 — M04-T02 artifact storage; M04-T01 blocked (Chief Engineering Agent)

**Founder decision:** the S3-compatible test server is Versity S3 Gateway v1.11.0 (Apache-2.0), pinned by digest, because MinIO images could not be pulled.

**M04-T02: VERIFIED WITHIN SCOPE.**
- What it does:
  - Artifact bytes are kept in every configured object store, under keys derived from their SHA-256.
  - Each copy is checked when it is written and on every read.
  - Bad or missing copies are repaired from a good one.
  - Nothing that differs from the record is ever served.
- Storing needs the admin permission `artifact.store` and a granted acquire decision. The rights evaluation is kept with the artifact.
- Design and limits are in ADR-009 (`architecture/decisions/ADR-009-artifact-storage.md`).
- Tests:
  - The contract suite ran on the filesystem and on the S3 server.
  - The artifact tests ran on two filesystem stores and on a filesystem primary with an S3 replica.
  - 25/25 mutation checks caught.
  - PGlite 302 pass + 6 skipped; PostgreSQL 19.0 with the S3 server 334/334.
- Evidence:
  - `verification/evidence/M04/storage-tests.txt`
  - `verification/evidence/M04/storage-mutation-checks.txt`
- Limits for you to know:
  - Synthetic bytes only; no real artifact is stored until T04.
  - Local stores only (no cloud provider or second location before M05).
  - Objects up to 64 MiB, held in memory.
  - Bytes are written before the database transaction, so a failed transaction can leave an unreferenced object. It is harmless and listable, but there is no cleanup job.
  - Good reads are not logged.
  - No scheduled scan or alerting.

**M04-T01: BLOCKED (B-03).**
- Every Gutenberg policy page answered HTTP 503, with Retry-After 21600 (6 hours).
- This held from the command line, the built-in browser and a second network.
- Nothing beyond the policy pages was requested.
- Next attempt: the policy pages only, after the window.

**To run the S3 tests locally:** `docker compose -f docker-compose.test.yml up -d s3`, then set `ALEXANDRIA_TEST_S3=http://127.0.0.1:55470`.

**Next:**
- M04-T03 (the isolated parser), which depends only on T02.
- Re-probe Gutenberg's policy pages for T01.

## 2026-12-03 — M04-T03 isolated parser (Chief Engineering Agent)

**M04-T03: VERIFIED WITHIN SCOPE.**
- What it does:
  - Plain text, HTML and EPUB originals are turned into a safe reader document: title, language, table of contents, sections of clean XHTML and stable anchors.
  - Parsing runs in a separate process that cannot use the network, read other files, start programs or see the application's settings. It has a time limit, a memory limit and size limits.
  - Anything dangerous is removed: scripts, event handlers, styles, embedded and external resources. Images become their description text. Only ordinary web links stay, and a browser follows them only when clicked.
  - Inputs that cannot be read safely (zip bombs, broken or tricky archives, binary or oversized files) are quarantined with a stated reason, never retried.
  - A crash, timeout or memory exhaustion leaves the original untouched and the request marked failed with its reason. Staff can retry a failure.
  - Each derivative is stored like an original and records the parser version, the input and output hashes, its creation time and the rights decision that allowed it. Parsing needs a granted "transform" decision.
- No new dependency: the HTML tokenizer, ZIP reader and EPUB reader are written here (about 1,950 lines). Design and limits: ADR-010 (`architecture/decisions/ADR-010-isolated-parser.md`).
- Tests:
  - 65/65 on PGlite and on PostgreSQL 19.0: 43 hostile inputs, 7 isolation and failure cases, 8 document cases (including identical output from two processes), 7 job cases.
  - 26/26 mutation checks caught; T02's checks re-run after the storage change, 25/25.
  - Full suite: PGlite 367 pass + 6 skipped; PostgreSQL 19.0 with the S3 server 399/399; web tests 30/30.
- Evidence:
  - `verification/evidence/M04/parser-tests.txt`
  - `verification/evidence/M04/parser-mutation-checks.txt`
  - `verification/evidence/M04/storage-mutation-recheck-t03.txt`
- Limits for you to know:
  - Tested on synthetic hostile inputs only: no fuzzing and no real EPUB yet (real texts come with T04).
  - Chapter detection in plain text and the legacy-encoding fallback are guesses, and each document notes them.
  - No styling or pictures in the reader's text.
  - The isolation is Node's permission model, not an operating-system sandbox. Before anyone outside staff can upload, an OS-level sandbox could be added.
  - Gutenberg's licence header and footer are not removed yet (T04).
- Found on the way:
  - D-14 (low, tests only): after a failing test on the S3 path, the test process can stay alive. The mutation runners now force an exit and record durations.
  - D-12 seen again: on a busy machine three timing-bound tests of earlier tasks failed. The re-run on an idle machine passed.

**Next:**
- Re-probe Gutenberg's policy pages for T01 (still blocked, B-03).
- Without T01, the next unblocked work is M04-T06 (staff sign-in and contribution), which depends on T02 and T03. The reader (T05) also needs only T03 and M03-T05.
- Pushing `790298a` and the T03 commit needs your approval.

## 2026-12-03 — M04-T06 staff sign-in and contribution (Chief Engineering Agent)

**M04-T06: VERIFIED WITHIN SCOPE.**
- Your decisions of today are built as given: API and staff web pages; publication only after a rights review by a second reviewer (not the uploader); files and pasted text, with URL fetch and bulk import left for later.
- What it does:
  - A library administrator adds a staff member and issues a token from the command line (`node packages/core/src/identity/staff-cli.ts`; commands add, issue, revoke, disable, list). The token is shown once; it can be revoked, and a member disabled, from the next request on.
  - Staff sign in by pasting the token at `/staff/sign-in`. The browser keeps it in a cookie scripts cannot read.
  - To contribute, staff first say where the material comes from, why it may be used (public domain, own work, open licence, permission, unknown) and give consent. Only then can files or pasted text be uploaded. Wrong types, oversized files and programs are refused before anything is stored.
  - Each upload is parsed safely in the background. The page always says where things stand: "Uploaded; text extraction pending.", quarantined and why, extraction failed with a retry, ready.
  - Staff correct the title, authors, language, date and the rest; every correction is kept with who made it and why. New content is a new version; old versions stay.
  - Possible duplicates are shown, never merged by themselves.
  - When ready, the uploader submits it. Another reviewer reviews the rights and approves (publishing the record and text, or the record only) or asks for changes. The uploader cannot approve their own. The database itself refuses any other way to publish.
- How to run it: the API needs `ALEXANDRIA_SESSION_SECRET` and `ALEXANDRIA_STORE_DIR` (and optionally `ALEXANDRIA_STORE_REPLICA_DIR`); without them the staff routes answer 503 and nothing else changes. Design: ADR-011.
- Tests:
  - 19 core tests on PGlite and PostgreSQL 19.0, and 2 browser tests that take the whole journey with JavaScript off and scan 17 page states for accessibility (no violation).
  - 27/27 mutation checks caught. The earlier tasks' checks were run again because shared code changed: storage 25/25, parser 26/26, the M03 API 10/10.
  - Full suite: PGlite 386 pass + 6 skipped; PostgreSQL 19.0 418/418; web tests 32/32.
- Evidence: `verification/evidence/M04/contribution-tests.txt`, `contribution-mutation-checks.txt` (and the first run), `storage-mutation-recheck-t06.txt`, `parser-mutation-recheck-t06.txt`, `api-mutation-recheck-t06.txt`.
- Limits for you to know:
  - A token works like a key until it expires (12 hours by default, at most 30 days) or is revoked. Give tokens through a private channel.
  - No virus scanner: files are checked for program signatures and parsed in isolation, nothing more.
  - The parser suggests only the title and language.
  - Withdrawal of consent and takedown (T07) and corrections after publication (T08) are not built yet; a published contribution cannot be changed here.
  - Synthetic content only; no independent review or screen-reader check yet.
- Found on the way:
  - Two mutation checks of earlier tasks had to follow the code: one T03 pattern (the rights check is now named `evaluation`) and the T02 duplicate-index check, which now edits migration 0014, where the index is recreated. Both are caught again.
  - The first T06 mutation run had one equivalent mutant (the API's own "no token" check, which the token check below it repeats); it was replaced by removing the signature check, which is caught.
  - Next.js reports its own address as localhost when started on 127.0.0.1, so the staff forms compare the browser's Origin with the Host header, and redirects are relative.

**Next:**
- Your approval to push `3546400` and the T06 commit.
- M04-T05 (the reader) and M04-T07 (rights denial and takedown), which can now start; T04 still waits for Gutenberg (B-03).
