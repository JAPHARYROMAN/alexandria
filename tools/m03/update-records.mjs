// Records M03 task outcomes in engineering/tasks.yaml and engineering/ledger.yaml.
// Format-preserving and re-runnable (same method as tools/m02/update-records.mjs).
// Usage (repo root): node tools/m03/update-records.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { parse, parseDocument, stringify } from "yaml";

const E = "verification/evidence/M03";
const S = "packages/core/src/search";
const T = "packages/core/test/search";

const T01 =
  "M03-T01: derived search documents (migration 0006, search/documents.ts, ADR-006): incremental consumer and full rebuild give identical document sets in tests (PGlite and PostgreSQL 19.0, full suite PGlite 218 pass + 5 skipped, PostgreSQL 19.0 224/224) and on the M03 working set (997 works, 27,257 events; incremental = rebuild = second rebuild, set sha256 0e50578a…); 13/13 mutation checks caught (verification/evidence/M03/); not yet queried by any API or UI";

const TASKS = {
  "M03-T01": [
    "VERIFIED WITHIN SCOPE",
    [
      "Migration 0006: search_document (one row per indexable work: query columns, a denormalized jsonb document, a weighted tsvector built by the immutable SQL function search_tsv, and a document hash), search_index_build and search_consumer_state. ADR-006 (accepted within delegated authority).",
      "Builder (search/documents.ts): reads only canonical tables and rights evaluations. A work gets a document only while active and indexable (index_metadata, no jurisdiction: any country's denial applies, C-14). Field-level rights: an edition's fields appear only while that edition is indexable; a source record is listed only while it is indexable. Text is indexed once with 'simple' and, for titles, with the stemming configuration of each edition language (ISO 639-1/2 codes mapped to PostgreSQL's built-in configurations; none guessed).",
      "Incremental path: outbox consumer search-document on work.changed, rights.decided, rights.revoked and source.changed, delivered in batches (receipts and each affected work rebuilt once, in one transaction; a failing batch falls back to drain, which dead-letters a poison event). Each cycle also re-evaluates works whose rights decisions expired or became effective since the last cycle. Full path: rebuildSearchDocuments (permission search.rebuild) deletes and rebuilds every document in one transaction and records search_index_build and an audit event. tools/m03/search-index.ts runs rebuild, cycle and hash.",
      "The harvest now publishes work.changed ('observed') in a transition's transaction when a record is linked to a work or edition, or enters or leaves withdrawn, restricted or quarantined. Without it, a record linked to an existing work changed no event and the incremental set drifted from a rebuild (shown by a test and a mutation check).",
      "Acceptance 1 (drop and rebuild = incremental, hash compare): compared after two harvested cohorts with cycles interleaved, after a merge and split, and after edition, record and source-disable rights changes; the stored document equals a fresh build after every commit of a harvest that links to an existing work. On the working set: incremental over 27,257 events = rebuild = second rebuild (997 documents); a rebuild takes 51 s there.",
      "Acceptance 2 (revocation purges within one consumer cycle): an edition denial removes its title, ISBN and record in one cycle and revoking it restores them; a revoked grant removes a grant-only work; a record denied while its edition is granted leaves on its own; a denial of the work's only work record removes the document; delivered by events alone (time-pass watermark ahead). An expired grant is purged by the next cycle with no event.",
      "Mutation checks 13/13 caught. Earlier runs found four survivors, each closed by a new or sharper test, and one defect (search_index_build.finished_at took the transaction start; fixed).",
      "Limitations: no query API or ranking yet (M03-T02); pg_trgm not yet enabled (T02). The record state 'indexed' is not used: the presence of a document is the index state. Access status is metadata_only or unknown (access is M04). Snippets and caches do not exist yet, so the purge covers search_document only. The working set is a replay of the M02 live capture (the live database was lost with the test container's tmpfs). Mutation checks were ad hoc on PGlite.",
    ],
    [
      `${E}/search-documents-tests.txt`,
      `${E}/search-documents-working-set.txt`,
      `${E}/mutation-checks.txt`,
      "architecture/decisions/ADR-006-search-documents.md",
    ],
  ],
  "M03-T03": [
    "VERIFIED WITHIN SCOPE",
    [
      "Gold query set verification/benchmarks/m03-search/gold-queries.yaml (version 1): 62 queries and 107 judgements over 104 works of the working set (alexandria_m03_working, 997 works). Categories: 12 identifier (ISBN-13, ISBN-10, work and edition OLIDs, some with an 'isbn' prefix), 10 English titles, 10 non-English titles (German, French, Latin, an Arabic edition), 4 ambiguous names, 4 authors, 6 obscure works, 8 topics, 4 early works (editions before 1600), 4 absent works (recorded fixtures not in the working set). Works are keyed by Open Library work id, stable across rebuilds.",
      "Provenance: targets drawn by tools/m03/gold-select.ts from SQL pools with seed 20261201 (selection.json reproduces byte for byte); each query written from its target by its category's fixed rule; candidates listed by tools/m03/gold-pool.ts (pools.txt) and graded 3/2/1 by a written scale, unlisted works 0; same-creator siblings checked for duplicate records; 104/104 judged works confirmed active. Pool rules were corrected once, after the first draw and before any query was written (README).",
      "Harness packages/core/src/search/evaluation.ts: validates a gold set, scores any search function with capped recall@10, graded nDCG@10, nearest-rank latency p50/p95, repeated works, failed searches (scored 0, not dropped) and absent queries returning works, overall and per category; assessThresholds checks the founder's thresholds gate by gate.",
      "Thresholds set by the founder on 2026-12-01 before any evaluation run (thresholds.md): identifier work first 12/12, mean recall@10 ≥ 0.80, nDCG@10 ≥ 0.70, known-item titles ≥ 0.90, names ≥ 0.80, latency p50 ≤ 100 ms and p95 ≤ 250 ms, 0 repeated works, 0 failures; topic and absent queries reported, not gated.",
      "Acceptance: the query set, judgements and thresholds are committed before the first evaluation run, which belongs to M03-T02 (no search ranking exists yet); the commit order is verifiable in git. Results will be recorded unedited by the harness report.",
      "Tests: evaluation 8/8 (hand-computed metric values, validation, the committed set's coverage and an oracle scoring 1, the threshold gates). Mutation checks 14/14 caught; two earlier survivors were redundant checks, now removed, and two were test gaps, now covered.",
      "Limitations: the judge is an AI agent (the one that will build the search), not a human; queries are rule-written, not from real users; topic judgements follow source subject tags, which the search documents do not contain (ADR-006); no non-Latin-script query; one source, so source coverage is measured later (T04, T07).",
    ],
    [
      "verification/benchmarks/m03-search/gold-queries.yaml",
      "verification/benchmarks/m03-search/README.md",
      "verification/benchmarks/m03-search/thresholds.md",
      "verification/benchmarks/m03-search/selection.json",
      "verification/benchmarks/m03-search/pools.txt",
      `${E}/gold-set.txt`,
    ],
  ],
};

TASKS["M03-T02"] = [
  "VERIFIED WITHIN SCOPE",
  [
    "Migration 0007: pg_trgm, search_document.titles_normalized (every title of the work, accent-free) and trigram indexes on titles and creators; PGlite loads pg_trgm. Search index version 2; the working set was rebuilt (997 documents, set sha256 8f51f089…).",
    "Query (search/query.ts): identifier queries matched exactly (ISBN-10/13 in either form, hyphenated or prefixed; Open Library work and edition ids; DOI; type:value); text matched by full text (unstemmed and stemmed in every configuration), trigram similarity to every title (threshold 0.3) and to creators; a fixed score with order by score then work id. Filters: language (with code aliases), publication years, form, access status, source; unknown values refused. Opaque keyset cursors bound to query, filters and index version. Results: work_id, title, creators, form, languages, years, access_status, sources with retrieved_at (the source record's observation time), result_kind 'local', match kind and score. Zero results: HTTP 200 with an explanation (no_match, identifier_not_held, filtered_out with the unfiltered count, end_of_results) stating that federation was not queried.",
    "HTTP (api/http.ts, node:http, no new dependency): GET /api/v1/search and /api/v1/health; correlation id from X-Correlation-Id (validated) or a new UUID, in header and body; explicit error codes (invalid_query, invalid_filter, invalid_cursor, invalid_parameter, not_found, method_not_allowed, unavailable, internal_error) without internal detail; the request log never holds the query. api/serve-cli.ts serves on 127.0.0.1.",
    "Acceptance: contract tests 10/10 on PGlite and PostgreSQL 19.0: exact ISBN gives the owning work at rank 1 in every written form; typo and accent-free queries find the work in the top 10; full pagination gives every match once in order (23 tied scores, five page sizes); each filter has a negative test; a zero-result response is a 200 with an explanation. Mutation checks 32/32 caught (one survivor in the first run closed by a new test). Full suite at 1c231d5: PGlite 236 pass + 5 skipped; PostgreSQL 19.0 242/242.",
    "First gold-set run (M03-T03 set, founder thresholds; code committed at 1c231d5 before the run; recorded unedited in verification/benchmarks/m03-search/runs/run-1.*): all 9 gates pass. Identifier 12/12, mean recall@10 0.891, nDCG@10 0.896, known-item recall 1.000, names 1.000, latency p50 35.7 ms and p95 55.5 ms over HTTP, 0 repeated works, 0 failures. Topic recall@10 0.211 (subjects not indexed); 3 of 4 absent queries returned loosely similar works (finding D-09).",
    "Limitations: local catalogue only (federation M03-T04); the known-item scores reflect rule-written queries taken from the stored titles and a search written by the same agent; text queries with no real match return approximate matches instead of the zero-result explanation (D-09, open); no snippets, no subjects, no semantic search; latency measured on the development machine, one query at a time; mutation checks ad hoc on PGlite.",
  ],
  [
    `${E}/search-api.txt`,
    "verification/benchmarks/m03-search/runs/run-1.json",
    "verification/benchmarks/m03-search/runs/run-1.txt",
    "db/migrations/0007_search_trigram.sql",
  ],
];

const T02 =
  "M03-T02: versioned search API (migration 0007 pg_trgm, search/query.ts, api/http.ts): exact identifiers, full text and trigram matching, five filters, opaque keyset cursors, correlation ids and explicit error codes; contract tests 10/10 on PGlite and PostgreSQL 19.0 (ISBN at rank 1, typo in top 10, complete pagination, a negative test per filter, explained zero results); 32/32 mutation checks caught; full suite PGlite 236 pass + 5 skipped, PostgreSQL 19.0 242/242; first gold-set run passes all 9 founder gates (recall@10 0.891, nDCG@10 0.896, p95 55.5 ms; verification/evidence/M03/search-api.txt)";

TASKS["M03-T04"] = [
  "VERIFIED WITHIN SCOPE",
  [
    "Federation (search/federation.ts, migration 0008, ADR-007): an identifier query that matches nothing locally (no match, no filtered-out match, first page, no filters) is asked of every source with an adapter in parallel within one budget (2,500 ms). Open Library adapter: /isbn/, /books/, /works/ JSON records only (M02 allowlist on every hop); ISBN-13 preferred; 404/410 and /type/delete are no record; /type/redirect followed once; the answer must carry the ISBN asked for. Production lookups use the approved registry transport (60/min limiter shared with the harvest, concurrency 1, daily budget), one attempt, timeout within the time left; without ALEXANDRIA_HTTP_CONTACT the source is unavailable.",
    "Responses: external_results (result_kind external, held_locally false, source page link, retrieved_at, from_cache; no work id invented), never merged into the local results; coverage per source (queried, cached, not_needed, not_supported, timed_out, failed, unavailable) with a message; partial_coverage unless every source answered or was not needed; the explanation names what each source said and never reads a failure as no results. Text, filtered and unsupported identifier queries are not sent and are marked partial (founder decision: identifiers only).",
    "Cache (federation_cache): a fixed projection of permitted metadata; found 24 h, not found 1 h from retrieval; failures and timeouts never cached; older adapter versions not served; expired rows removed on write; a source no longer approved has its rows deleted; no 'discover' = not asked; no 'index_metadata' = not cached. Late answers are cached; concurrent lookups shared.",
    "Acceptance: contract tests 13/13 on PGlite and PostgreSQL 19.0 on RECORDED responses (and SYNTHETIC /type/redirect and /type/delete bodies): with the source reachable, external results are labelled external and carry the source link; with the source blocked by fault injection in a real HttpTransport (DNS failure, private address, DNS never answering), local results return with partial_coverage=true within the 400 ms test budget (each < 700 ms, over HTTP too); the cache honours expiry with an injected clock. Mutation checks 36/36 caught. Full suite at 2022538: PGlite 249 pass + 5 skipped; PostgreSQL 19.0 255/255.",
    "Live check (tools/m03/federation-probe.ts on the working set, code committed at 2022538 first, recorded unedited; 3 requests): an absent work id answered in 2.0 s with one external work and its link; a held ISBN and a text query were not sent; an absent ISBN timed out at 2,523 ms (budget 2,500) with partial_coverage true, its answer arrived at about 3.45 s, was cached, and the repeat query returned it from the cache. Finding D-10: /isbn/ costs two requests 1 s apart under the approved limiter, so a first ISBN lookup usually exceeds the budget.",
    "Limitations: one source; identifiers only; external results listed apart from local ones, not merged or ranked together; no creator names on external results; budget and TTLs are engineering defaults; one live run of five queries; mutation checks ad hoc on PGlite; a first ISBN lookup usually times out (D-10, open).",
  ],
  [
    `${E}/federation.txt`,
    `${E}/federation-live.json`,
    `${E}/federation-live.txt`,
    "db/migrations/0008_federation_cache.sql",
    "architecture/decisions/ADR-007-federation-by-identifier.md",
  ],
];

const T04 =
  "M03-T04: bounded federation by identifier (migration 0008, search/federation.ts, ADR-007): an identifier not held locally is asked of Open Library (/isbn/, /books/, /works/ JSON only) within a 2.5 s budget; answers are external results (held_locally false, source link), coverage per source and partial_coverage on every response, a permitted-metadata cache with expiry; contract tests 13/13 on PGlite and PostgreSQL 19.0 (reachable: labelled external with link; blocked by fault injection: partial_coverage within the budget; expiry with an injected clock); 36/36 mutation checks caught; full suite PGlite 249 pass + 5 skipped, PostgreSQL 19.0 255/255; one live check of five queries (verification/evidence/M03/federation.txt; D-10 open)";

const T03 =
  "M03-T03: gold query set (62 queries, 107 judgements, provenance recorded; verification/benchmarks/m03-search/) and evaluation harness (search/evaluation.ts: recall@10, nDCG@10, latency p50/p95, duplicates, failures, per category; founder thresholds checked gate by gate); committed before any evaluation run; harness tests 8/8, 14/14 mutation checks caught; full suite PGlite 226 pass + 5 skipped, PostgreSQL 19.0 232/232 (verification/evidence/M03/gold-set.txt); no search has been evaluated yet (M03-T02)";

const LEDGER = {
  "AX-091.02": {
    tag: "M03-T01:",
    note: T01,
    paths: [`${S}/documents.ts`, "db/migrations/0006_search_document.sql", "tools/m03/search-index.ts"],
    tests: [`${T}/documents.test.ts`],
    limitation:
      "Implemented: field normalization, tokenization by language (simple plus per-edition-language stemming), permitted-field extraction with field-level rights, derived search documents with an index version, atomic full rebuilds and incremental updates from outbox events, and purge of prohibited fields on rights change within one consumer cycle. Not yet: extracted full text (no artifacts until M04), snippets and caches (none exist), publication to a separate index (PostgreSQL only, ADR-002), query side (M03-T02).",
  },
  "AX-043.02": {
    tag: "M03-T01:",
    note: T01,
    paths: [`${S}/documents.ts`, "db/migrations/0006_search_document.sql"],
    tests: [`${T}/documents.test.ts`],
    limitation:
      "The CPU-first index side exists: PostgreSQL full-text vectors (weighted title, creators, editions, publishers) and metadata indexes (identifiers, languages, sources, publication range) over deduplicated works. Trigram matching, ranking, filters and the query API are M03-T02; no semantic search.",
  },
  "AX-041.01": {
    tag: "M03-T01:",
    note: T01,
    merge: true,
    paths: ["packages/core/src/discovery/harvest.ts"],
    tests: [`${T}/documents.test.ts`],
    limitation:
      "Transactional, audited transitions implemented for candidate → metadata_accepted → identity_resolved | identity_unresolved → external_only | acquisition_authorized, and to quarantined and restricted; rights evaluations are recorded separately (observation_rights). Since M03-T01 a transition that links a record to a work or edition, or moves it into or out of withdrawn, restricted or quarantined, publishes work.changed ('observed') for the search index. The 'indexed' state is not used (a search document's presence is the index state, ADR-006). Policy review, fetch in progress, processed, published, deferred, withdrawn and superseded have no transitions yet (M04). Tested on recorded Open Library data and a replay of the live capture.",
  },
  "AX-100.03": {
    tag: "M03-T01:",
    note: T01,
    merge: true,
    paths: [`${S}/documents.ts`],
    tests: [`${T}/documents.test.ts`],
    limitation:
      "rights.decided and rights.revoked are emitted atomically (M01). Since M03-T01 the search index consumes them: a rights change removes or restores the affected fields of search documents within one consumer cycle, and expiring decisions are picked up by time. Previews, downloads, exports and mirrors do not exist yet (M04+); no reporting or contact route yet.",
  },
  "AX-043.03": {
    tag: "M03-T03:",
    note: T03,
    paths: [`${S}/evaluation.ts`, "tools/m03/gold-select.ts", "tools/m03/gold-pool.ts"],
    tests: [`${T}/evaluation.test.ts`],
    limitation:
      "A diverse gold set exists (exact identifiers, obscure works, non-English titles, topics, ambiguous names, early works, works absent from the catalogue) with a harness for retrieval success (recall@10, nDCG@10), duplicates and latency. Not yet: any search evaluated (M03-T02), click-through to accessible sources (no UI, M03-T05), source coverage (one source), human judges, real user queries.",
  },
  "AX-110.02": {
    tag: "M03-T03:",
    note: T03,
    merge: true,
    paths: [`${S}/evaluation.ts`],
    tests: [`${T}/evaluation.test.ts`],
    limitation:
      "Measured for one live cohort: successful discovery (requests and records with denominators), unique works, duplicates prevented and duplicate rows, merge candidates (0 automatic merges; false-merge rate not yet assessed by a reviewer), latency and bytes. Since M03-T03 a search benchmark is defined on representative data (the live working set) with thresholds set before any run: retrieval success, multilingual retrieval by category, search latency and duplicates. Not measured yet: search itself (M03-T02), source coverage, rights-review backlog, retraction propagation, reading, restoration, contribution quality, cost, and any review by region or device.",
  },
};

const LEDGER_T02 = {
  "AX-043.01": {
    tag: "M03-T02:",
    note: T02,
    paths: [`${S}/query.ts`, "packages/core/src/api/http.ts", "db/migrations/0007_search_trigram.sql"],
    tests: [`${T}/query.test.ts`],
    limitation:
      "Implemented for permitted local records: exact titles, authors and identifiers, research filters (language, publication years, form, access status, source), results identifying the work, source, dates, language, form and access status, and empty states that explain what was and was not searched. Not yet: external sources through federation (M03-T04), quotations and full text (no text until M04), semantic queries and questions, excerpts, version-level results and an action to read or visit (no UI until M03-T05). Text queries with no real match return approximate matches rather than the explanation (D-09).",
  },
  "AX-091.01": {
    tag: "M03-T02:",
    note: T02,
    paths: [`${S}/query.ts`, `${S}/documents.ts`, "db/migrations/0007_search_trigram.sql"],
    tests: [`${T}/query.test.ts`, `${T}/evaluation.test.ts`],
    limitation:
      "PostgreSQL full-text search, trigram search, title and author indexes and metadata filters exist and are benchmarked on the gold set (relevance, latency, multilingual categories). Not yet: OCR text (no artifacts until M04), embeddings (pgvector), any external search engine, storage and update-lag benchmarks, and a demonstrated rollback after an indexing failure beyond the full rebuild.",
  },
  "AX-043.02": {
    tag: "M03-T02:",
    note: T02,
    merge: true,
    paths: [`${S}/query.ts`, "db/migrations/0007_search_trigram.sql"],
    tests: [`${T}/query.test.ts`],
    limitation:
      "CPU-first lexical search exists: PostgreSQL full-text vectors and trigram indexes over deduplicated works with metadata filters and a fixed, benchmarked ranking. No semantic search, no subjects in the documents (topic recall@10 0.211 on the gold set), one source.",
  },
  "AX-091.02": {
    tag: "M03-T02:",
    note: T02,
    merge: true,
    paths: ["db/migrations/0007_search_trigram.sql"],
    tests: [`${T}/query.test.ts`],
    limitation:
      "Implemented: field normalization (titles_normalized since index version 2), tokenization by language, permitted-field extraction with field-level rights, derived search documents with an index version, atomic full rebuilds and incremental updates from outbox events, purge of prohibited fields on rights change within one consumer cycle, and a query side (M03-T02). Not yet: extracted full text (no artifacts until M04), snippets and caches, publication to a separate index (PostgreSQL only, ADR-002). An index version change needs a manual rebuild.",
  },
  "AX-043.03": {
    tag: "M03-T02:",
    note: T02,
    merge: true,
    paths: ["tools/m03/evaluate.ts"],
    tests: [`${T}/evaluation.test.ts`],
    limitation:
      "A diverse gold set and harness exist, and the M03 search has been evaluated once against it (all founder gates pass; topic and absent queries weak). Not yet: click-through to accessible sources (no UI, M03-T05), source coverage (one source), human judges, real user queries.",
  },
  "AX-110.02": {
    tag: "M03-T02:",
    note: T02,
    merge: true,
    paths: ["tools/m03/evaluate.ts"],
    tests: [`${T}/evaluation.test.ts`],
    limitation:
      "Measured for one live cohort: successful discovery (requests and records with denominators), unique works, duplicates prevented and duplicate rows, merge candidates (0 automatic merges; false-merge rate not yet assessed by a reviewer), latency and bytes. Since M03-T02 the M03 search is measured on representative data with thresholds set before the run: retrieval success, multilingual retrieval by category, search latency and duplicates (run 1: all gates pass). Not measured yet: source coverage, rights-review backlog, retraction propagation, reading, restoration, contribution quality, cost, and any review by region or device.",
  },
};

const LEDGER_T04 = {
  "AX-042.01": {
    tag: "M03-T04:",
    note: T04,
    paths: [`${S}/federation.ts`, "db/migrations/0008_federation_cache.sql"],
    tests: [`${T}/federation.test.ts`],
    limitation:
      "Both capabilities exist side by side: the local catalogue (harvested records, stable work ids) and federation that asks an external index without storing its contents (only a cached projection of permitted metadata, with expiry). Not yet: more than one source, free-text federation (identifiers only, founder decision), federation nodes exchanging queries between institutions.",
  },
  "AX-042.02": {
    tag: "M03-T04:",
    note: T04,
    paths: [`${S}/federation.ts`, "packages/core/src/api/http.ts", "db/migrations/0008_federation_cache.sql"],
    tests: [`${T}/federation.test.ts`],
    limitation:
      "Implemented for one adapter: identifier queries mapped to the source's record endpoints, a latency budget, the source's approved rate and daily budget, normalised results, source attribution and local/external/cached labels, partial results with a coverage notice that never reads a failure as no results, a cache of permitted metadata honouring expiry and withdrawal. Not yet: mapping text or filters to source queries, grouping duplicates across sources, ranking external results with local ones (listed separately), more than one source. A first ISBN lookup usually exceeds the 2.5 s budget (D-10).",
  },
  "AX-042.03": {
    tag: "M03-T04:",
    note: T04,
    paths: [`${S}/federation.ts`],
    tests: [`${T}/federation.test.ts`],
    limitation:
      "A transient federated answer gets no Alexandria id (it carries the source's id and link only), and sources are reached through a documented adapter contract (FederationAdapter) rather than a shared storage engine. Not yet: promoting a federated record into the catalogue (it can only arrive through a harvest), acquisition, inter-institution federation contracts.",
  },
  "AX-043.01": {
    tag: "M03-T04:",
    note: T04,
    merge: true,
    paths: [`${S}/federation.ts`],
    tests: [`${T}/federation.test.ts`],
    limitation:
      "Implemented for permitted local records: exact titles, authors and identifiers, research filters (language, publication years, form, access status, source), results identifying the work, source, dates, language, form and access status, and empty states that explain what was and was not searched. Since M03-T04, identifiers the catalogue does not hold are looked up at Open Library and shown as external records with their source link and coverage. Not yet: external text search (identifiers only), quotations and full text (no text until M04), semantic queries and questions, excerpts, version-level results and an action to read or visit (no UI until M03-T05). Text queries with no real match return approximate matches rather than the explanation (D-09).",
  },
};

TASKS["M03-T05"] = [
  "VERIFIED WITHIN SCOPE",
  [
    "Web app (packages/web, ADR-008): Next.js 16.4.6 and React 19.3.1 pinned exactly (founder-approved install), validated with next build and next start; telemetry off through packages/web/next-cli.mjs; types checked by the repository's TypeScript 7.0.2. The app is a client of the core HTTP API (ALEXANDRIA_API_URL): pages render on the server per request and never read the database. Design tokens (app/globals.css) are a DRAFT pending founder approval of the brand identity (Doc VI); system font stacks, no web fonts.",
    "Search page: query form with filters (language, years, access); results from GET /api/v1/search with a title link to the work page, creators, years, languages, form, access label and match label ('Similar spelling' for approximate matches), the work's source record linked and its edition records counted; the API's explanation shown (including approximate_only, D-09); per-source coverage when partial and 'Check {source} again' for a timed-out source (founder decision on D-10); external results in their own section labelled 'Not held by this library' with source link and retrieval time; next-page and back links; an error state that names an unavailable catalogue (never 'no results'), shows the correlation id and offers a retry; a refused search shows the API's reason.",
    "Work page and Knowledge Passport subset (catalogue/passport.ts, GET /api/v1/works/{id}): generated from the work's search document (rights applied field by field), its source records (retrieval time, SHA-256 of the bytes received, connector version, state), domains, current assessments and rights evaluated for every action. Every optional field is known or missing with a reason (unknown, not assessed, not held, not available yet); raw payloads and withheld editions never appear. A merged work answers 404 with moved_to and the page links to the survivor; unknown, invalid and unindexable ids are 404.",
    "Search API additions: explanation approximate_only when no result on the page is an identifier or full-text match (D-09 fixed, ranking unchanged); each result source carries source_name and record_kind.",
    "Acceptance 1 (real records, no hardcoded results): the web state tests compare every rendered result and source hash with the API's answer for the same request, on a database seeded through the real harvest (RECORDED Open Library incunabula cohort), catalogue and rights code. tools/check-no-mock-data.mjs fails on made-up-data words, fixture or test imports, data-file imports or literal record arrays in app code (9 planted variants caught); it runs in npm run verify and CI.",
    "Acceptance 2 (states): packages/web/e2e/pages.test.ts 13/13 on PGlite and PostgreSQL 19.0 against next start: empty, results, no results, approximate only, partial source (a source answering 900 ms late against a 600 ms budget) with check again then the external result from the cache, API 503 / dropped connection / unreadable body shown as errors, refused filter, work page known and unknown fields, unmatched address, unknown / invalid / unindexable / merged work, work page with the API down.",
    "Acceptance 3 (screenshots): 12 full-page screenshots (empty, results, approximate only, work page; 375, 768 and 1440 px) from the production build on the M03 working set with federation off, with a manifest of hashes; labelled visual evidence only.",
    "Mutation checks 25/25 caught (core passport, route and search additions; web states). Full suite: PGlite 253 pass + 5 skipped (an earlier full run failed one T04 timing test under parallel load, 717 ms against 700 ms; D-12, open); PostgreSQL 19.0 259/259; web state tests 13/13 on both.",
    "Limitations: a missing work's 404 body is drawn by the browser (Next.js 16.4.6; D-11, open); design tokens are a draft; no loading or offline state; no reading or access actions (M04); accessibility not yet checked (M03-T06); no deployed environment; screenshots on the development machine only; mutation checks ad hoc on PGlite.",
  ],
  [
    `${E}/web.txt`,
    `${E}/web-mutation-checks.txt`,
    `${E}/screenshots/README.md`,
    `${E}/screenshots/manifest.json`,
    "architecture/decisions/ADR-008-web-app-nextjs.md",
  ],
];

const T05 =
  "M03-T05: web app (packages/web, Next.js 16.4.6 pinned, ADR-008) with a search page and a work page showing a Knowledge Passport subset (catalogue/passport.ts, GET /api/v1/works/{id}) generated from normalised records with explicit missing fields; approximate_only explanation (D-09 fixed); check again for a timed-out source (D-10); web state tests 13/13 on PGlite and PostgreSQL 19.0 against the production build and the real API; no-mock gate in verify and CI; 25/25 mutation checks caught; 12 screenshots at 375/768/1440 px as visual evidence only (verification/evidence/M03/web.txt; D-11 open)";

const LEDGER_T05 = {
  "AX-024.02": {
    tag: "M03-T05:",
    note: T05,
    paths: [
      "packages/core/src/catalogue/passport.ts",
      "packages/core/src/api/http.ts",
      "packages/web/app/works/[id]/page.tsx",
    ],
    tests: ["packages/core/test/catalogue/passport.test.ts", "packages/web/e2e/pages.test.ts"],
    limitation:
      "Implemented as a subset for one work at a time, as a page and as JSON (GET /api/v1/works/{id}, passport_version 1): title, original title, creators, domains, form, original language, dates with precision, editions, source references with retrieval time and hash, rights per action for the work, identifiers, access status, assessments and preservation priority; every missing field says why. Not yet: rights per edition or artifact (only the work's), hashes of stored content (none is stored), related works and citations (marked not yet available), a public export format, contributor privacy rules beyond not exposing reviewer identities.",
  },
  "AX-065.02": {
    tag: "M03-T05:",
    note: T05,
    paths: ["packages/web/app/globals.css", "packages/web/app/layout.tsx", "packages/web/app/ui.tsx"],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "A first set of semantic tokens (colour, type, spacing, radius, focus ring, motion with reduced motion) and two surfaces (Search, Work/Passport); navigation exposes nothing else. The tokens are a DRAFT pending founder approval of the brand identity (Doc VI). Not yet: a component state catalogue, a keyboard interaction spec and accessibility verification (M03-T06), the other core surfaces.",
  },
  "AX-065.03": {
    tag: "M03-T05:",
    note: T05,
    paths: [
      "packages/web/app/page.tsx",
      "packages/web/app/ui.tsx",
      "packages/web/app/works/[id]/page.tsx",
      "packages/web/app/error.tsx",
      "packages/web/app/not-found.tsx",
    ],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "Source type, access and match kind are distinguished with a few labels (source name and record, 'Description only', 'Similar spelling', 'Not held by this library'); empty, no-results, approximate-only, partial-source, error and not-found states exist and are tested; page content is rendered on the server, without client JavaScript. Not yet: loading and offline states, a restricted state (nothing restricted is shown), generated summaries and evidence status (none exist), measurement on affordable phones or slow connections, accessibility checks (M03-T06). A missing work's 404 body needs JavaScript (D-11).",
  },
  "AX-043.01": {
    tag: "M03-T05:",
    note: T05,
    merge: true,
    paths: ["packages/web/app/page.tsx", "packages/core/src/search/query.ts"],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "Implemented for permitted local records: exact titles, authors and identifiers, research filters (language, publication years, form, access status, source), results identifying the work, source, dates, language, form and access status, and empty states that explain what was and was not searched, including when only similar spellings matched (D-09 fixed). Identifiers the catalogue does not hold are looked up at Open Library and shown as external records with their source link and coverage. Since M03-T05 a search page shows all of this and links each result to its work page. Not yet: external text search (identifiers only), quotations and full text (no text until M04), semantic queries and questions, excerpts, version-level results and an action to read (M04).",
  },
};

TASKS["M03-T06"] = [
  "VERIFIED WITHIN SCOPE",
  [
    "Founder decisions (2026-12-02): install axe-core 4.14.1 (exact pin, dev only, injected through the pinned Playwright); fix D-11 with Next.js Proxy.",
    "Acceptance 1 (axe): packages/web/e2e/accessibility.test.ts runs axe-core 4.14.1 (WCAG 2.0, 2.1 and 2.2 A and AA, and best practices) in Chromium on 16 page states (search: empty, results, filters open, no results, approximate only, a source timed out with check again, an external result, catalogue unavailable, refused filter; work: controlled, harvested, little recorded, merged, not found, catalogue unavailable; an unmatched address) at 1440, 375 and 320 px: 0 violations of any impact (48 scans), and no page wider than its window (reflow, SC 1.4.10). Gate: 0 serious or critical, and also 0 moderate or minor. On the M03 working set (tools/m03/web-a11y-scan.ts, 997 works): 8 pages × 375/768/1440 px, 0 violations. Fixed: the work page's error state had no level-1 heading (axe page-has-heading-one, moderate).",
    "Acceptance 2 (keyboard journey): search → filter → open work → follow source link, with keyboard input only after the first page load, with and without JavaScript (1280×800): skip link, search field, Search, Filters (opened with Enter), the four filter fields, access chosen with ArrowDown, submitted with Enter; Tab to the work's result, Enter; Tab to its Open Library source link, Enter. 30 steps per run; every stop shows a 3 px focus outline with 13.51 or 14.44:1 contrast against its surroundings and is inside the viewport; the outbound request is answered by the test, so nothing reaches Open Library. Recorded step by step in verification/evidence/M03/accessibility/keyboard-journey.json.",
    "Acceptance 3 (contrast, computed): packages/web/e2e/contrast.test.ts reads the colour tokens from app/globals.css and computes the WCAG 2.2 ratio of the 26 pairs the stylesheet uses (14 text, 12 component and focus pairs): all meet AA, lowest text pair 4.88:1 (accent label on its soft background), lowest component pair 7.04:1. Every token is measured or recorded as decorative (border and notice border: frames whose content is identified by text), and the stylesheet uses no colour outside the tokens. The rendered contrast of every visible text and placeholder on every scanned page is computed in the browser (backgrounds composited) and meets its ratio, and each rendered pair is one the token table measures.",
    "D-11 fixed: packages/web/proxy.ts asks the API before the work page renders; a 404 without moved_to is rewritten to an address that matches no route, which Next.js renders in full on the server (HTTP 404, noindex, the address kept). With JavaScript disabled a missing work's page shows 'Not in this catalogue'. Cost: one extra API request per work-page view.",
    "Mutation checks 17/17 caught (focus ring removed or near the page colour, skip link target, unlabelled search field, page language, zoom disabled, low-contrast tokens and texts, placeholder colour, heading structure, source link, the contrast table and formula, the D-11 proxy). Full suite: PGlite 253 pass + 5 skipped; PostgreSQL 19.0 259/259; web tests 20/20 on both (13 state, 3 accessibility, 4 contrast).",
    "Limitations: automated checks and one scripted journey only: no screen reader (NVDA, VoiceOver) or human review; Chromium only; axe cannot judge everything (it left the colour of table cells scrolled out of view at 375 px for review, which the computed sweep measured); the draft tokens are checked as they stand and will be measured again when the brand is approved; no high-contrast or text-size settings of our own (the browser's zoom is not blocked); no performance budget, low-end device or slow-network test (AX-075).",
  ],
  [
    `${E}/accessibility.txt`,
    `${E}/accessibility-mutation-checks.txt`,
    `${E}/accessibility/axe-scan.json`,
    `${E}/accessibility/keyboard-journey.json`,
    `${E}/accessibility/contrast-tokens.json`,
    `${E}/accessibility/contrast-rendered.json`,
    `${E}/accessibility/working-set-scan.json`,
    "architecture/decisions/ADR-008-web-app-nextjs.md",
  ],
];

const T06 =
  "M03-T06: accessibility of the search and work pages: axe-core 4.14.1 (WCAG 2.2 A/AA and best practices) finds 0 violations in 16 states at 1440, 375 and 320 px (no page wider than its window) and on 8 working-set pages at 375/768/1440 px; the keyboard-only journey search → filter → open work → follow source link completes with and without JavaScript, with a visible 3 px focus indicator (≥13.5:1) at every stop; the 26 token colour pairs meet WCAG 2.2 AA (computed; lowest text 4.88:1) and every rendered text meets its ratio; D-11 fixed (missing work rendered on the server via Next.js Proxy); 17/17 mutation checks caught (verification/evidence/M03/accessibility.txt)";

const LEDGER_T06 = {
  "AX-065.02": {
    tag: "M03-T06:",
    note: T06,
    merge: true,
    paths: ["packages/web/app/globals.css", "packages/web/e2e/contrast-pairs.ts"],
    tests: ["packages/web/e2e/accessibility.test.ts", "packages/web/e2e/contrast.test.ts"],
    limitation:
      "A first set of semantic tokens (colour, type, spacing, radius, focus ring, motion with reduced motion) and two surfaces (Search, Work/Passport); navigation exposes nothing else. Since M03-T06 the colour pairs are computed to meet WCAG 2.2 AA, and the keyboard interaction of the search-to-source journey is tested with a visible focus indicator at every stop. The tokens are a DRAFT pending founder approval of the brand identity (Doc VI), and are measured again when they change. Not yet: a component state catalogue, a written keyboard interaction spec beyond the tested journey, the other core surfaces.",
  },
  "AX-065.03": {
    tag: "M03-T06:",
    note: T06,
    merge: true,
    paths: ["packages/web/proxy.ts"],
    tests: ["packages/web/e2e/accessibility.test.ts"],
    limitation:
      "Source type, access and match kind are distinguished with a few labels (source name and record, 'Description only', 'Similar spelling', 'Not held by this library'); empty, no-results, approximate-only, partial-source, error and not-found states exist, are tested, and pass an automated accessibility scan (M03-T06); every page, including a missing work, is rendered on the server and reads without client JavaScript (D-11 fixed). Not yet: loading and offline states, a restricted state (nothing restricted is shown), generated summaries and evidence status (none exist), measurement on affordable phones or slow connections.",
  },
  "AX-075.02": {
    tag: "M03-T06:",
    note: T06,
    paths: ["packages/web/proxy.ts", "packages/web/app/page.tsx", "packages/web/app/works/[id]/page.tsx"],
    tests: ["packages/web/e2e/accessibility.test.ts", "packages/web/e2e/pages.test.ts"],
    limitation:
      "Pages are rendered on the server, and the search-to-source journey (search, filter, open a work, follow its source link) and the not-found page are tested with JavaScript disabled: the fallback stays usable when scripts fail. No images, media, graph views or model inference are loaded. Not yet: responsive images (none exist), caching of permitted assets, a service worker or offline state, IndexedDB or SQLite WASM packages, measured transfer sizes.",
  },
  "AX-075.03": {
    tag: "M03-T06:",
    note: T06,
    paths: ["packages/web/app/globals.css", "packages/web/app/layout.tsx", "packages/web/e2e/a11y.ts"],
    tests: ["packages/web/e2e/accessibility.test.ts", "packages/web/e2e/contrast.test.ts"],
    limitation:
      "For the search and work pages: screen-reader semantics checked by an automated scan (axe-core, WCAG 2.2 A/AA: landmarks, labels, headings, language, names), keyboard operation tested along the search-to-source journey, contrast computed to WCAG 2.2 AA, browser zoom not blocked and sizes in rem, and the core journey works without scripts or visual effects. Not yet: testing with a real screen reader or by people who use assistive technology, a high-contrast mode and text-size setting of our own, captions and transcripts (no media), performance budgets measured on affordable devices and constrained networks, the Lite mode itself (AX-075.01).",
  },
};

TASKS["M03-T07"] = [
  "VERIFIED WITHIN SCOPE",
  [
    "Founder decision (M03 start): the outbound-link check requests the record's approved JSON endpoint (<record page>.json) and checks that the UI's link points at the record page; no HTML request.",
    "Acceptance 1 (live, 2026-12-02, tools/m03/journey-e2e.ts on the M03 working set, Chromium against `next start`): gold query Q13 'division of labor in society' typed into the search page finds 'De la division du travail social' (OL606930W) at rank 1 of 3; its result's source label 'Open Library OL606930W' and link equal the source_record's source name, external id and URL; the work page's provenance row matches the source_record (record page, kind Work, SHA-256 of the harvested bytes); following the link reaches the record page (answered locally). One live request through the production transport: GET https://openlibrary.org/works/OL606930W.json → HTTP 200 in 1229 ms, key /works/OL606930W, no redirect, the same bytes (SHA-256) as harvested on 2026-12-01. 18/18 checks pass. The evidence's 'requests today 3314 → 3315' is an all-days total (tool bug, fixed after the run; today's row went 3 → 4); it still shows exactly one request.",
    "Acceptance 2 (outage, simulated at the transport): HTTP 503 and a dropped connection for an ISBN neither held nor cached (9780140449136; Q62 is cached since the T04 probe): the page shows on screen 'Open Library could not be asked (a network or server error), so it may hold records for this identifier that are not shown.' and 'Check Open Library again'; no error alert, no external or local results. The check-again link, offered in T05 only for a source that answered too late (D-10), is now offered for a source that could not be asked (coverage 'failed'): a CEA interpretation. Seeded tests in pages.test.ts (503 and reset) and an outage state in accessibility.test.ts (visible, 0 axe violations at 3 widths).",
    "Acceptance 3 (AX-106.03 release-blocker check): on all 8 search pages of the live journey and in 9 seeded states (including the outage, API failures and unreadable answers), a count of matches appears only above a non-empty result list whose every work link answers HTTP 200; with no count there are no work links.",
    "Mutation checks 8/8 caught (check-again not offered for an outage; outage classed as not retryable; explanation hidden; warning hidden on screen; harness 503 and reset made no-ops; count shown without results; result links that do not resolve). Full suite: npm run verify exit 0 (core PGlite 253 pass + 5 skipped; web tests 22/22); npm run test:pg 259/259 on PostgreSQL 19.0; web tests 22/22 on PostgreSQL 19.0.",
    "Limitations: one known work and one live request at one moment; the outage is simulated, not observed at Open Library; the catalogue is the working set (a replay of the M02 live capture), not a fresh harvest; Chromium only, development machine; no deployed environment (AX-106.03 also requires one).",
  ],
  [
    `${E}/journey.txt`,
    `${E}/journey-mutation-checks.txt`,
    `${E}/journey/journey.json`,
    `${E}/journey/journey-1-results.png`,
    `${E}/journey/journey-2-work.png`,
    `${E}/journey/journey-3-outage.png`,
  ],
];

const T07 =
  "M03-T07: end-to-end journey on the M02 live-harvested catalogue (working set): a known harvested work (gold Q13, OL606930W) found at rank 1 from the search page, its source label and link equal to its source_record, its provenance row matching, and its record answering HTTP 200 live (one request to the approved .json endpoint, same bytes as harvested); a source outage (HTTP 503 or a dropped connection, simulated at the transport) shown on screen as a partial-source warning with 'Check Open Library again', never an error; the AX-106.03 release-blocker check (no count of matches without a working result list) on 8 live and 9 seeded search pages; 8/8 mutation checks caught (verification/evidence/M03/journey.txt)";

const LEDGER_T07 = {
  "AX-043.01": {
    tag: "M03-T07:",
    note: T07,
    merge: true,
    paths: ["tools/m03/journey-e2e.ts"],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "Implemented for permitted local records: exact titles, authors and identifiers, research filters (language, publication years, form, access status, source), results identifying the work, source, dates, language, form and access status, and empty states that explain what was and was not searched, including when only similar spellings matched (D-09 fixed). Identifiers the catalogue does not hold are looked up at Open Library and shown as external records with their source link and coverage. Since M03-T05 a search page shows all of this and links each result to its work page; since M03-T07 the journey from a typed query to a live source record is tested end to end on the live-harvested catalogue (one work), and a source outage is shown as a partial-source warning with check again. Not yet: external text search (identifiers only), quotations and full text (no text until M04), semantic queries and questions, excerpts, version-level results and an action to read (M04).",
  },
  "AX-043.03": {
    tag: "M03-T07:",
    note: T07,
    merge: true,
    paths: ["tools/m03/journey-e2e.ts", "packages/web/app/page.tsx"],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "A diverse gold set and harness exist, and the M03 search has been evaluated once against it (all founder gates pass; topic and absent queries weak). Click-through to an accessible source is checked once, live, for one gold work (its record answers HTTP 200), and the gate against counts without useful results is a tested release blocker (AX-106.03). Not yet: click-through measured across the gold set, source coverage (one source), human judges, real user queries.",
  },
  "AX-042.02": {
    tag: "M03-T07:",
    note: T07,
    merge: true,
    paths: ["packages/web/app/page.tsx"],
    tests: ["packages/web/e2e/pages.test.ts", "packages/web/e2e/accessibility.test.ts"],
    limitation:
      "Implemented for one adapter: identifier queries mapped to the source's record endpoints, a latency budget, the source's approved rate and daily budget, normalised results, source attribution and local/external/cached labels, partial results with a coverage notice that never reads a failure as no results, a cache of permitted metadata honouring expiry and withdrawal. Since M03-T07 a source outage (HTTP 503 or a dropped connection, simulated) is shown in the UI as a partial-source warning with check again. Not yet: mapping text or filters to source queries, grouping duplicates across sources, ranking external results with local ones (listed separately), more than one source, an outage observed live. A first ISBN lookup usually exceeds the 2.5 s budget (D-10, mitigated by check again).",
  },
  "AX-106.03": {
    tag: "M03-T07:",
    note: T07,
    paths: ["packages/web/app/page.tsx", "tools/m03/journey-e2e.ts"],
    tests: ["packages/web/e2e/pages.test.ts"],
    limitation:
      "The release blocker against counts without results is tested: the search page shows a count of matches only above a non-empty result list whose work links answer, in every seeded state and on the live-harvested catalogue; M03's acceptance tests run on real permitted data (the M02 live capture) and basic search uses no AI. Not yet: a deployed environment (nothing is deployed), operation without the local PC, the check in a deployed release gate.",
  },
};

// tasks.yaml: text insertion so untouched tasks keep their formatting.
const TASKS_FILE = "engineering/tasks.yaml";
let text = readFileSync(TASKS_FILE, "utf8");
for (const [id, [status, notes, evidence]] of Object.entries(TASKS)) {
  const begin = text.indexOf(`- id: ${id}\n`);
  if (begin < 0) throw new Error(`task ${id} not found`);
  const next = text.slice(begin + 1).search(/^(- id: |#)/m);
  const end = next < 0 ? text.length : begin + 1 + next;
  let block = text.slice(begin, end);
  const gap = /\n\n$/.test(block) ? "\n" : "";
  const previous = block.indexOf("\n  status: ");
  if (previous >= 0) block = block.slice(0, previous + 1);
  block = `${block.trimEnd()}\n`;
  const fragment = stringify({ status, status_notes: notes, evidence }, { lineWidth: 0, indentSeq: false })
    .split("\n")
    .filter((l) => l.length > 0)
    .map((l) => `  ${l}\n`)
    .join("");
  text = text.slice(0, begin) + block + fragment + gap + text.slice(end);
}
const parsedTasks = parse(text).tasks;
for (const id of Object.keys(TASKS))
  if (parsedTasks.find((t) => t.id === id)?.status !== TASKS[id][0]) throw new Error(`${id} not updated`);
writeFileSync(TASKS_FILE, text);

// ledger.yaml: parseDocument keeps untouched entries' formatting.
const LEDGER_FILE = "engineering/ledger.yaml";
const doc = parseDocument(readFileSync(LEDGER_FILE, "utf8"));
const union = (a, b) => [...new Set([...a, ...b])];
// Each task's map is applied in task order, so a paragraph a later task extends keeps the earlier
// task's evidence line and takes the later task's paths, tests and limitation.
let n = 0;
let expected = 0;
for (const map of [LEDGER, LEDGER_T02, LEDGER_T04, LEDGER_T05, LEDGER_T06, LEDGER_T07]) {
  expected += Object.keys(map).length;
  for (const item of doc.get("entries").items) {
    const m = map[item.get("id")];
    if (!m) continue;
    applyEntry(item, m);
    n++;
  }
}
function applyEntry(item, m) {
  const prior = (item.get("evidence")?.toJSON() ?? []).filter((x) => !String(x).startsWith(m.tag));
  const oldPaths = m.merge ? (item.get("implementation_paths")?.toJSON() ?? []) : [];
  const oldTests = m.merge ? (item.get("test_ids")?.toJSON() ?? []) : [];
  const milestones = item.get("milestones")?.toJSON() ?? [];
  // A cross-cutting paragraph (milestones [CROSS]) keeps its marker.
  if (!milestones.includes("M03") && !milestones.includes("CROSS"))
    item.set("milestones", doc.createNode([...milestones, "M03"], { flow: true }));
  item.set("status", "PARTIALLY IMPLEMENTED");
  item.set("maturity", "L3");
  item.set("evidence", doc.createNode([...prior, m.note]));
  item.set("owner", "CEA");
  item.set("implementation_paths", doc.createNode(union(oldPaths, m.paths)));
  item.set("test_ids", doc.createNode(union(oldTests, m.tests)));
  item.set("limitations", doc.createNode([m.limitation]));
}
if (n !== expected) throw new Error(`expected ${expected} ledger updates, made ${n}`);
writeFileSync(LEDGER_FILE, doc.toString({ lineWidth: 0, indentSeq: false, flowCollectionPadding: false }));
console.log(`tasks updated: ${Object.keys(TASKS).length}; ledger entries updated: ${n}`);
