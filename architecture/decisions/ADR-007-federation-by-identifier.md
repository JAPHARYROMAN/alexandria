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
   - Each lookup uses a transport built from the approved registry record, so the source's rate (60/min, concurrency 1) and daily request budget apply. One attempt, timeout no longer than the time left. *(Amended at the M03-end review: as first written the rate limiter was one per process, not shared with a harvest in another process; see the amendment below.)*
   - A lookup that outlives its query's budget finishes in the background and is cached; concurrent queries for the same identifier share one lookup.

## Consequences
- With Open Library's `/isbn/` redirect and the 1 request/second limit, a first ISBN lookup needs more than the 2.5 s budget (live check: about 3.45 s). It times out and the next query shows the cached answer (D-10, founder choice pending).
- One source, identifiers only. Merging external with local results, ranking them together, creator names on external results, and adding a federated record to the catalogue are later work.

## Alternatives considered
- **Federated free-text search** through `/search.json`: refused by the approved envelope (robots.txt; founder decision).
- **Storing answers as `source_record` rows:** would make a transient answer look like a harvested, held record and bypass the harvest's rights and identity steps.
- **No cache:** every repeated miss would spend the source's rate and daily budget.

## Amendment: M03-end review (2026-12-02)
Founder decisions at the review (`verification/evidence/M03/review-findings.md`, A-M2, A-M3, A-M4):
- **The rate holds across processes.** Every request a registry transport sends takes a send slot and its start time from the database (`source_send_slot`, `source_send_pace`, migration 0009), after the in-process limiter. The API's federation and a harvest in another process together stay within 60/min and one request at a time. A slot is held under a lease, so a process that dies holding one blocks the source only until the lease ends.
- **Federation has its own share of the daily budget:** at most 1,000 of Open Library's 10,000 daily requests (`source.federation_daily_request_budget`, set in the approved policy). A policy without a share lets federation send nothing. The harvest keeps the rest.
- **Bounded waiting.** At most 4 lookups per source wait at once; a further query reports the source as not asked (retryable). A lookup still waiting for its slot when its query's time is up is not sent, and its quota unit is given back.
- **Withdrawal.** A source's cache is deleted in the same transaction as a policy that no longer permits `discover` or `index_metadata`, and as its disabling; an answer that arrives after the withdrawal is not stored; expired answers are purged every 10 minutes by the API process.

Re-audit of the review's corrections (founder decision N4; N9):
- **An identifier this library holds but may not show is not looked up.** This covers an identifier on a work, an edition or a source record that no shown work carries. No source is asked and no cached answer is served. The response says the identifier "cannot be looked up here", without saying why. Otherwise a denied edition would come back as an external result with the same title and ISBN.
- **Cache purge on rights changes.** Applying a rights event deletes the cached answers for every identifier of the affected works.
- **Transports are closed.** Each lookup closes the transport it built when the lookup ends.
- **Stated limit of the shared pace.** The database spaces the starts it grants. A request can reach the source later than its start, by a process stall or by opening a connection, so two can arrive closer than one interval. The rate over any minute and one request at a time still hold.
