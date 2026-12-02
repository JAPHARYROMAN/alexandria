# ADR-006 — Derived search documents (migration 0006)

Status: **ACCEPTED within delegated authority.** It is an ordinary reversible decision inside the scope approved for M03 (Doc II Art. 67), and follows ADR-002 ("PostgreSQL full-text + trigram for initial search; search documents are derived and rebuildable"). It is listed for founder visibility in the M03 handover.
Date: 2026-12-01 · Milestone: M03 (T01) · Requirements: AX-091.02, AX-043.02

## Decision
1. **One derived row per indexable work** (`search_document`)
   - A work gets a row only when it is active and its metadata may be indexed (`evaluateRights(work, index_metadata)`, no jurisdiction: any country's denial applies, C-14 conservative reading).
   - The row is built only from canonical tables and rights evaluations (`packages/core/src/search/documents.ts`). It holds nothing that is not in the catalogue, so it can be dropped and rebuilt at any time.
   - Canonical fields stay in canonical tables. The document is a denormalized copy (`document` jsonb) plus query columns: title, normalized title and creators, languages, `type:value` identifiers, source ids, form, access status, created and published ranges, edition count, and a `tsvector`.
2. **Field-level rights**
   - An edition's fields (title, language, publisher, dates, identifiers, contributors) appear only while that edition is indexable.
   - A source record is listed only while it is indexable.
   - A rights change on a work, an edition or a source record therefore changes or removes the document at its next build.
3. **Text by language**
   - Every text field is indexed once with the `simple` configuration (exact words, any language).
   - Titles are also indexed with the stemming configuration of each language the work's editions are in (ISO 639-1 and 639-2/B and T codes mapped to PostgreSQL's built-in configurations).
   - A language with no configuration is not stemmed; nothing is guessed.
   - The vector is built by the immutable SQL function `search_tsv` from the parts the builder lists, so equal inputs give equal vectors.
4. **Two build paths that must agree**
   - **Incremental:** outbox consumer `search-document` on `work.changed`, `rights.decided`, `rights.revoked` and `source.changed`.
     - Events are delivered in batches: the receipts, and each affected work rebuilt once, commit in one transaction.
     - A failing batch is retried one event at a time through `drain`, which records failures and dead-letters a poison event.
     - Each cycle also re-evaluates works whose rights decisions expired (or became effective) since the previous cycle, because no event announces that.
   - **Full:** `rebuildSearchDocuments` deletes and rebuilds every document in one transaction (readers see the old set or the new one). It requires `search.rebuild` and is recorded in `search_index_build` and the audit trail.
   - **Agreement:** the hash of the whole set (work ids and document hashes) must be identical after both. This is the M03-T01 acceptance test.
5. **Every catalogue change that a document reflects publishes an event**
   - The harvest now announces `work.changed` (`observed`) in the step's transaction when a record is linked to a work or edition, or enters or leaves a state that withholds it from indexing (withdrawn, restricted, quarantined).
   - Before this, linking an observation to an existing work changed no event, so an incremental index would have drifted from a rebuild.
6. **`indexed` record state is not used**
   - The presence of a work's document is the index state.
   - Records stay `external_only`, so the derived index never writes canonical state and a rebuild never needs to undo anything.

## Consequences
- **Consistency:** documents are eventually consistent: a change shows once a consumer cycle runs.
- **Cost:** a rebuild costs one rights evaluation per work, edition and source record. On the M03 working set (997 works, 12,631 editions, 14,923 source records) a full rebuild took 51 s on one machine. Delivering the whole harvest history incrementally (27,257 events) took 176 s, with an identical set hash (`verification/evidence/M03/search-documents-working-set.txt`). Batch rights evaluation is the lever if this grows.
- **Event volume:** the harvest's `observed` events roughly double the outbox volume of a harvest (13,628 of 27,257 events on the working set).
- **Access status:** `metadata_only` or `unknown` (an artifact exists but access is not evaluated before M04).
- **Trigram matching (`pg_trgm`)** was added by M03-T02 (migration 0007) with a derived `titles_normalized` column (every title of the work through `normalizeTitle`), which raised the index version to 2. A version change needs a full rebuild (`tools/m03/search-index.ts rebuild`); the consumer only rewrites documents it is told about.

## Verification
`packages/core/test/search/documents.test.ts`, on PGlite and PostgreSQL 19.0; 13/13 mutation checks caught; the working-set comparison; all in `verification/evidence/M03/`. Operations: `tools/m03/search-index.ts rebuild|cycle|hash`.

## Rollback
Forward-only: a later migration drops the tables. Nothing canonical depends on them.

## Amendment: M03-end review (2026-12-02)
Founder decision at the review (A-H1, "loop + read-time check"; `verification/evidence/M03/review-findings.md`), and the re-audit's corrections (N1, N2, N5, N6, N7; founder decision N3):
- **Consistency is no longer only eventual.** The API process runs the consumer every few seconds. Before answering a search or a work page, it applies every recorded rights decision and revocation, merge and split, and every rights change by time up to now (`applyRecordedRightsChanges`). A revocation recorded before a request is never served by it.
- **What is applied before a read.** The events still to apply are kept in `search_read_time_event` (migration 0011). A trigger adds each one in the transaction that publishes it; the transaction that applies it deletes it. With nothing pending, the check is one existence query on that table.
- **One writer at a time.** Every transaction that writes documents takes one advisory lock first and evaluates rights at the database clock read after taking it, not at its own start. Writers are the loop's batches, the time pass, the read-time delivery and the rebuild. A request waits at most 3 s for the lock.
- **Fail closed.** Rights events, merges and splits are never dead-lettered. While one cannot be applied, or the lock is not free in time, the API answers 503 `unavailable`, not the documents.
- **Limit (founder decision N3).** A source policy change is applied by the loop's next cycle, not before every read.
- Index version 3 (B-M1): documents say whether source records were withheld; a record the source itself withdrew does not count (N12).
