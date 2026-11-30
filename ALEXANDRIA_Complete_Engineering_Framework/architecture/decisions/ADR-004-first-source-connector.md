# ADR-004 — First source connector and first artifact source

Status: **PROPOSED — requires founder approval of the source (Doc VIII M02: "one approved real source")**
Date: 2026-11-30 · Milestone: M00 → M02/M04 · Requirements: AX-033, AX-034, AX-035, AX-038, AX-026 · Conflict: C-01

## Context
- Doc VIII's first vertical slice needs three things:
  - an approved public metadata source;
  - a bounded batch;
  - a rights-reviewed artifact.
- M00 field probes (`verification/evidence/M00/field-probes.txt` and `stack-spike/run-output.txt`) were taken on 2026-11-30 at about 14:40 UTC:

| Source | Probe | Result |
|---|---|---|
| Open Library | `search.json`, `/works/{id}/editions.json` | 200 in about 1.3–1.5 s. Real work OL104736W (Newton, *Principia*, first published 1687) with 104 editions, including Latin 1972 and English 1850 editions. |
| OpenAlex | `/works?search=` | 200 in about 2.2 s |
| Internet Archive | `advancedsearch.php` | 200 in about 2.3 s |
| Crossref | `/works?query=` | 200 in about 3.0 s |
| Project Gutenberg | policy pages, `pg_catalog.csv` | **503 "Temporarily Down for Maintenance"** |

## Decision (proposed)
1. **M02 connector: Open Library** (works, editions, authors).
   - Its work/edition split maps directly onto the canonical Work/Edition model, and identity resolution (AX-026) is exercised from day one.
   - Its typed identifiers (OLID, ISBN-10/13 at edition level, OCLC, LCCN, `ocaid`) exercise the alias model.
   - It offers documented bulk dumps for later scale (AX-038.03).
   - Scope is a bounded cohort, e.g. ≤ 1,000 works from named subjects, through the API with a durable cursor.
2. **M04 artifact source: Project Gutenberg**, once it is reachable and its licence and robot-access policy have been reviewed.
   - Its explicit public-domain distribution model is the strongest candidate for the first rights-reviewed artifact. Alternative: an Internet Archive public-domain item linked from an Open Library edition `ocaid`.
3. **Before activation (M02-T01), record:**
   - current terms and documentation URLs;
   - metadata licence;
   - rate guidance;
   - User-Agent and contact policy;
   - cover-image rights (separate from metadata rights).
   These go into `operations/source-registry.yaml` with the review date and the reviewer. **No harvest runs until the founder approves that record.**

## Not yet verified
- Open Library's current terms of use, rate limits and metadata licence. They were not read in M00.
- Gutenberg's current licence page; it was unreachable during M00.

## Approver
Founder (source activation is a policy decision under Doc XI).
