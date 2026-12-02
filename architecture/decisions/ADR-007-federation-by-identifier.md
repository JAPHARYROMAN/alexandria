# ADR-007 — Bounded federation by identifier (migration 0008)

Status: **ACCEPTED within delegated authority.** The scope (identifiers only, approved JSON record endpoints only) is the founder's decision at M03 start; the design inside it is an ordinary reversible decision (Doc II Art. 67), listed for founder visibility in the M03 handover.
Date: 2026-12-02 · Milestone: M03 (T04) · Requirements: AX-042.01, AX-042.02, AX-042.03, AX-043.01

## Decision
1. **When a source is asked**
   - Only for an identifier query that matches nothing in the local catalogue (no match, no filtered-out match, first page) and carries no filters.
   - Text queries, filtered queries and identifier types a source cannot look up are not sent; the response says so and marks coverage partial.
   - Sources are asked in parallel within one budget (`FEDERATION_BUDGET_MS`, 2,500 ms from the start of federation).
2. **What comes back**
   - External results are a separate list (`external_results`), never mixed into the local `results`, which keep their cursor, count and ranking unchanged.
   - Each carries `result_kind: "external"`, `held_locally: false`, the source and the source's own record page, and when it was retrieved. No work id is created for a transient answer (AX-042.03).
   - Every search response carries `coverage` (one entry per source with a status and a message) and `partial_coverage`. A timeout or failure says the source may hold records that are not shown; it never reads as "no results".
3. **Cache of permitted metadata** (`federation_cache`, migration 0008)
   - Only a fixed projection is stored and served: record kind and id, page link, title, subtitle, date as stated with its years, languages, publishers, identifiers, the source's work ids.
   - Expiry from retrieval: 24 h for a record found, 1 h for "no such record". Failures and timeouts are never cached.
   - Served only while the source is approved; a source that is no longer approved has its rows deleted. A source without `index_metadata` is asked but not cached; without `discover` it is not asked.
4. **Open Library adapter**
   - `/isbn/{n}.json`, `/books/{id}.json`, `/works/{id}.json` only (the M02 allowlist checks every URL and redirect hop).
   - Each lookup uses a transport built from the approved registry record, so the harvest's rate limiter (60/min, concurrency 1) and daily request budget apply. One attempt, timeout no longer than the time left.
   - A lookup that outlives its query's budget finishes in the background and is cached; concurrent queries for the same identifier share one lookup.

## Consequences
- With Open Library's `/isbn/` redirect and the 1 request/second limit, a first ISBN lookup needs more than the 2.5 s budget (live check: about 3.45 s). It times out and the next query shows the cached answer (D-10, founder choice pending).
- One source, identifiers only. Merging external with local results, ranking them together, creator names on external results, and adding a federated record to the catalogue are later work.

## Alternatives considered
- **Federated free-text search** through `/search.json`: refused by the approved envelope (robots.txt; founder decision).
- **Storing answers as `source_record` rows:** would make a transient answer look like a harvested, held record and bypass the harvest's rights and identity steps.
- **No cache:** every repeated miss would spend the source's rate and daily budget.
