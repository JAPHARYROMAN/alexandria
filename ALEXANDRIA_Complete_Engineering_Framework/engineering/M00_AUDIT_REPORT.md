# M00 — Repository Audit and Engineering Baseline

| | |
|---|---|
| Date | 2026-11-30 |
| Author | Chief Engineering Agent (CEA) |
| Baseline commit | `90847ad678277667fa51eb073dc4e85d901902a3` |
| Milestone status | **IMPLEMENTED — awaiting founder approval** (exit criterion "approved scope" is open; see §8) |
| Independence | One agent did the work. Two read-only subagents assisted: one with the Doc I analysis, one with the prototype audit. I spot-verified their key claims. **No independent auditor** has reviewed this (Doc II Art. 49). |

## 1. Documents read
- AGENTS.md, CLAUDE.md, README and Copilot instructions: read in full.
- Documents II and IV–XII: read in full.
- Document III:
  - Read in full: execution contract; G1 discovery and search chapters (AX-033–044); architecture, operations and governance chapters (AX-089–111); implementation order.
  - Sampled for structure: AX-024/026 and Appendix G (G.01–G.09).
  - All 111 groups and 334 paragraphs were parsed mechanically for generation tags.
- Document I (5,627 lines): read in full by an analysis subagent, which reported line-referenced findings. I relied on that report for §5; I did not personally read every line.
- The `.docx` edition has the same text (56,832 words on both sides). Its only additions are 157 images, which the `.md` links to but which are missing (defect D-02).

## 2. Actual state of this repository
- **No application code exists.**
- Before M00, the folder was not a git repository. It contained the 34-file governance package and nothing else.
- Every Document III requirement is therefore **NOT STARTED**. The ledger has been updated from UNASSESSED to NOT STARTED (maturity L0), with this audit as the evidence.
- Scaffolding gaps found in the package:
  - `test-matrix.yaml` is empty.
  - `tasks.yaml` held one task.
  - The registry has no `generation`/`dependencies` fields, which the Doc III ledger schema requires. These are now supplied by `requirements/milestone-map.yaml`.
  - Each of the 334 entries' acceptance text is generic and inherited from its chapter. It is not measurable, so the atomic tasks in `engineering/tasks.yaml` carry the measurable criteria.

## 3. Prior Alexandria work found elsewhere on this machine
Doc III L627 and L1527 refer to an earlier implementation that "showed counts without useful search results". I found two prototypes outside this repository and audited them read-only:

| | A: `C:\Users\user\My Projects\alexandria\alexandria` (Mar 2025) | B: `C:\Users\user\My Projects\alexandria 2.0` (Mar 2025) |
|---|---|---|
| Stack | Express/TypeScript backend + Next.js 14 frontend | CRA/craco React, plus Rust/WASM fragments; no backend |
| Data model | Notes, bookmarks, collections and users (Mongoose). No work, edition, source, rights or identifiers. | Domain nodes carrying "epistemic weight", and an IndexedDB store. No work, edition or rights. |
| Real integrations | None | None. Search runs over an empty corpus. `SearchContext.jsx:81-90` generates 15 mock results with `Math.random` scores **(verified)**. |
| Database | Contradictory: MongoDB in `index.ts`, Neo4j in `server.ts`, PostgreSQL in the README | None (browser IndexedDB) |
| Tests | 0 test files. Jest exit 1; backend `tsc` exit 2 with 21 errors | 0 tests. Jest exit 1 |
| Security | Hardcoded JWT fallback secret at `middleware/auth.ts:27` **(verified)** | Mock OAuth token exchange |

**Disposition:**
- Neither prototype is imported or migrated. Each would require a rewrite of its data model, search and security, so building fresh on the governed model costs less and carries less risk.
- Reusable as *reference only*:
  - B's accessibility primitives (focus trap, skip links, live announcements);
  - B's design-token structure;
  - A's TanStack Query/Tailwind patterns.
- The prototypes are left untouched.

**Side observation, for the founder:** `C:\Users\user` (the whole home folder) is a git working tree whose history belongs to a third-party starter template. That risks accidentally committing personal files from the home folder. I changed nothing there.

## 4. Environment and stack validation
Evidence is in `verification/evidence/M00/`.

**Workstation**
- Windows 11, 20 logical CPUs, 16 GB RAM.
- Node 26.13.1, npm 11.20.0, git 2.56.1.
- **Python, PostgreSQL and `gh` are not installed.**
- Docker 29.9.3 is installed, but its **daemon is stopped**.

**Clean-environment spike** (`stack-spike/`, exit 0, 9/9 checks pass)
- Node ran TypeScript natively.
- PGlite 0.6.1 (PostgreSQL 19.0 compiled to WASM) enforced FK and unique constraints, ran `tsvector` full-text search, gave a `pg_trgm` typo match (similarity 0.400), and ran `SKIP LOCKED` leasing and idempotent enqueue.
- A live Open Library search returned real work OL104736W (Newton, *Principia*). Its editions endpoint returned 104 editions.

**Live source probes** (14:40 UTC)

| Source | Result |
|---|---|
| Open Library | 200 |
| OpenAlex | 200 |
| Internet Archive | 200 |
| Crossref | 200 |
| **Project Gutenberg** | **503, "Temporarily Down for Maintenance"** |

**Verdict:** see ADR-002.
- Adopt: TypeScript modular monolith; PostgreSQL as the source of truth, with full-text and trigram search; PostgreSQL-backed jobs and outbox.
- Defer Python to M04 parsing/OCR.
- Next.js, object storage and real PostgreSQL remain **unvalidated**.

## 5. Architectural conflicts
Thirteen conflicts are recorded in `engineering/CONFLICT_REGISTER.md`. The material ones:
- **C-01:** one source connector (Doc VIII) vs "a handful" of sources (Doc I).
- **C-02 / C-03:** the scholarly cohort and the crawler are tagged G1 in Doc III, but Doc VIII places them in G2.
- **C-04:** federation is in G1 per Doc I, but in M07 per Doc VIII.
- **C-05:** Infinity, Lens and multilingual features appear in Doc I's G1 list but not in Doc VIII M06.
- **C-11:** the toolchain on this machine does not match Doc IV's proposal.
- **C-12:** the repository layout.

The documents agree on:
- the modular monolith;
- PostgreSQL search first;
- the founder's PC not being production compute;
- no account rotation;
- unknown rights defaulting to deny.

## 6. Requirement decomposition
- `requirements/milestone-map.yaml` allocates all **111 groups / 334 paragraphs** to milestones M00–M13 or to CROSS (cross-cutting).
  - It was generated reproducibly by `tools/m00/build-milestone-map.mjs` from Document III.
  - Two allocations fall outside their Doc III generation tag (AX-036, AX-039). Both are flagged as C-02 and C-03.
- `engineering/tasks.yaml`:
  - 6 M00 tasks;
  - 12 atomic M01 tasks, 6 atomic M02 tasks and 7 atomic M03 tasks, each with dependencies and measurable acceptance;
  - M04–M06 as epics, to be decomposed at the start of each milestone;
  - G2–G4 preserved but not yet decomposed (AX-110.03).

## 7. Risks added
See `operations/RISK_REGISTER.md`. The material new risks:
- prototype patterns being copied over (mock data, hardcoded secrets);
- the git working tree at the home folder;
- the single-agent review gap;
- dev/production PostgreSQL version skew (PGlite runs 19.0).

## 8. Exit criteria (Doc VIII M00)
| Criterion | State |
|---|---|
| Baseline commit | **Met.** `90847ad` |
| Clean setup | **Partially met.** The stack spike runs clean. The repository setup (`npm ci && npm test`) does not exist until M01-T01. |
| ADRs | **Proposed:** ADR-001 to ADR-004 |
| Atomic requirements | **Met for M01–M03.** M04+ are deferred by design. |
| Approved scope | **Open.** Founder decisions are needed (B-02): ADR-001, ADR-002, ADR-003, ADR-004 (activating Open Library), rulings on C-01 to C-06, and B-01 (real PostgreSQL). |

## 9. Explicitly not done or not verified
- No terms-of-use review of any source. This is M02-T01.
- No Gutenberg policy read; the site was down.
- No Next.js or object-storage validation.
- No real-PostgreSQL concurrency test.
- No CI run, because no remote exists.
- No independent audit.
- Nothing has been deployed.
