# ALEXANDRIA — Document VIII: Master Development Roadmap

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-001–111. Founder approval and field validation required for material decisions.

## Dependency-first milestones
| ID | Scope | Depends on | Exit evidence |
|---|---|---|---|
| M00 | Repository audit, ADRs, atomic requirements | None | Baseline commit, clean setup, approved scope |
| M01 | Canonical catalogue, identity, rights, jobs | M00 | Migrations, permission and restart tests |
| M02 | One approved real source connector | M01 | Live retrieval, normalization, dedup, persisted cursor |
| M03 | Search and work pages | M02 | Real results, filters, source labels, failure behavior |
| M04 | Authorized reader and contribution | M01,M03 | Actual file access, upload review, rights denial |
| M05 | Remote execution and zero-budget controls | M02 | Remote receipt, quota pause, recovery |
| M06 | G1 accessibility, media, public pages | M03,M04,M05 | Full journeys, mobile and accessibility checks |
| M07 | Broader source cohort and federation | M06 | Per-source field reports, dedup, partial failures |
| M08 | Evidence, graph, temporal and AI retrieval | M07 | Provenance, citation and historical cutoff tests |
| M09 | Babel, Pocket, advanced exploration | M06,M08 | Cross-language evaluation, offline test |
| M10 | Community, publishing, institutions | M06,M08 | Permission, moderation, collaboration tests |
| M11 | SDK, citizen science, global distribution | M10 | Versioned contracts, consent and adoption pilot |
| M12 | Federation protocol, Ark, volunteer compute | M07,M10 | Independent node, restore, sandbox and trust tests |
| M13 | Immersive and experimental capabilities | M08 | Validated model assumptions and user value |

## Execution rules
M00 is the first assignment; inspect the existing code before choosing greenfield or migration. Each milestone decomposes into atomic tasks with measurable acceptance and explicit dependencies. G1 is a bounded operational release, not completion of all Alexandria. G2–G4 remain preserved in the ledger. No calendar dates or staffing estimates are asserted without capacity evidence. A failed gate blocks dependent release, not independent safe work.

## First vertical slice
Use an approved public metadata source, a bounded batch and a rights-reviewed artifact. Retrieve remotely, persist observation, resolve work, index, display result, open authorized content or original link, and verify after restart. Establish actual counts and timings. Expand only after this path works.

## Release gates
G1 M00–M06; G2 M07–M09; G3 M10–M11; G4 M12–M13. Dependencies may cross generations through approved ADRs. Every release records scope, evidence, unresolved defects, rollback and founder authorization.
