// Records M02 task outcomes in engineering/tasks.yaml and engineering/ledger.yaml.
// Format-preserving and re-runnable. Usage (repo root): node tools/m02/update-records.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { parse, parseDocument, stringify } from "yaml";

const E = "verification/evidence/M02";
const S = "packages/core/src/discovery";
const T = "packages/core/test/discovery";

const TASKS = {
  "M02-T02": [
    "VERIFIED WITHIN SCOPE",
    [
      "Connector contract (capabilities, list with typed checkpoints, fetch, pure map to canonical drafts, health) and a framework-free contract suite with 12 checks, including the five the acceptance names: schema drift, missing fields, deleted record, pagination boundary, malformed payload.",
      "The suite passes a synthetic reference connector and catches all 15 deliberately broken variants on their targeted check (contract-matrix).",
      "Exercised only against a SYNTHETIC connector so far; the first real connector (Open Library, M02-T04) must pass the same suite with recorded fixtures.",
      "Content retrieval (AX-038.02 'retrieve permitted content') is declared in capabilities but has no method yet; artifacts are M04. Incremental listing is typed (since marker) but no connector implements it yet.",
    ],
    [`${E}/connector-contract.txt`],
  ],
  "M02-T03": [
    "VERIFIED WITHIN SCOPE",
    [
      "Against a local fault-injection server: 429 Retry-After 1 s honoured (gap within 1000 ms ±10%); 500 retried exactly maxRetries times; hung server and trickling body aborted at the deadline; declared, streamed and decompressed (gzip bomb) bodies over the cap aborted without retry.",
      "Redirects to 127.0.0.1, [::1] (trap servers: 0 arrivals), 10.0.0.1 and 169.254.169.254 (0 requests issued), plus decimal/hex/IPv4-mapped loopback, rebinding names, mixed DNS answers, non-allowlisted hosts, other schemes and URL credentials are all refused before any connection.",
      "60-request runs at a 1,200/min limit: server-measured rate 1,100/min or less, minimum send gap at least 50 ms, sequential and concurrent.",
      "transportForSource builds a client only for an approved source from its approved allowlist and rate, and only with ALEXANDRIA_HTTP_CONTACT set (B-05).",
      "20/20 mutation checks caught. The stricter send-gap test found and fixed a real limiter flaw under concurrency before commit.",
      "Limitations: the HTTPS path (TLS hostname verification against the pinned IP) is not exercised locally (no test certificate); it is first exercised in M02-T06. The rate limiter is per process: one worker per source queue is assumed. Content-type limits are not enforced.",
    ],
    [`${E}/http-transport-tests.txt`, `${E}/mutation-checks.txt`],
  ],
  "M02-T04": [
    "VERIFIED WITHIN SCOPE",
    [
      "18 RECORDED fixtures from openlibrary.org (22 logged requests, 23 HTTP requests with one ISBN redirect hop; 0 retries, 0 blocked), each stored with URL, final URL, retrieval time and sha256 of the bytes, and each matched to a line of ol-request-log.txt by a test. Requests were made through the M02-T03 transport under the approved envelope, with the founder-supplied contact set only at run time.",
      "Multi-edition work: OL104736W lists 104 editions over three recorded pages, resumable from a checkpoint. Translation: OL25646595M maps translatedFrom lat, language eng, translator A. Motte. Malformed dates: 'xxxx' and '/1993' map to null with an unparsed_date issue and the source text kept. No author: all 104 Principia edition records name no author and map without one.",
      "No real author-less WORK was found among 350 subject-listed works in 7 subjects (ol-no-author-search.txt); the work-level case is a SYNTHETIC derivation of the recorded Principia work, labelled as such.",
      "Lossless: all 224 recorded records (216 listing entries, 8 single records) map; every source field is either represented completely or kept verbatim in unmapped. Edition identifiers (ISBN, OCLC, LCCN, IA) appear only on edition drafts; ISBN fields added to a work record stay unmapped.",
      "Author records are minimised at fetch by an allowlist (policy review §3.2): biography, photos and links are never stored. The recorded Newton fixture keeps the raw bytes (a 311-character Wikipedia-sourced biography of a person who died in 1727) to prove this.",
      "Contract suite 12/12 for an edition harness and a work harness; 15 new mutation checks caught (35/35 overall).",
      "Limitations: /type/delete and /type/redirect bodies follow Open Library's data model and are not yet observed live. Listing offsets above 9999 are refused by the endpoint allowlist. Edition-level author links and VIAF/ISNI/Goodreads ids have no canonical slot and stay in unmapped. The harvest may fetch each edition separately; using the editions listing's full entries to save requests is a decision for M02-T05.",
    ],
    [
      `${E}/open-library-tests.txt`,
      `${E}/mutation-checks.txt`,
      `${E}/ol-request-log.txt`,
      `${E}/ol-no-author-search.txt`,
    ],
  ],
  "M02-T05": [
    "VERIFIED WITHIN SCOPE",
    [
      "Bounded harvest job on RECORDED Open Library data (32 recorded requests in all; 10 new cohort recordings for this task). A cohort names subjects and/or works with maxWorks, maxEditionsPerWork and maxRequests; each step makes at most one source request and commits in one transaction with its audit event, so the cursor is written in the same transaction as the page it records.",
      "Workflow states (AX-041): candidate → metadata_accepted → identity_resolved | identity_unresolved → external_only (the 'indexed-ready' state for metadata-only records; M03 moves them to indexed), plus quarantined (malformed or rejected by the mapper), restricted (rights denied), and deletions and redirects marked gone on the cohort item.",
      "'Rights decision recorded per observation' is implemented as a recorded EVALUATION per observation (observation_rights: index_metadata and acquire, with allowed, reason and the decision ids it relied on). rights_decision rows need a named human reviewer, so the harvest does not write them. On the approved Open Library source: index_metadata source_policy ×106, acquire unknown_rights (denied) ×106 in the directed cohort.",
      "Crash acceptance: killed after every one of the subject cohort's transitions and replayed, and also killed inside every transaction: 0 duplicate source_records, state, cursors, rights and audit trail equal to an uninterrupted run, and the same multiset of requests. Cursor resume: after the first committed editions page only offsets 50 and 100 are requested. On PostgreSQL, real worker processes were SIGKILLed 19 times inside a transaction and 19 times after a commit; the result equals an uninterrupted run.",
      "Re-running a completed cohort, directly and through the job queue (stable idempotency key), creates 0 new rows in 17 tables and makes 0 requests. A new cohort over harvested records adds 0 catalogue rows and refetches no record. A second worker that commits between a step's plan and its commit leaves the same state as one worker.",
      "Gates: the request budget and the source kill switch pause the cohort before the next request, including a step already planned when the kill switch lands. A stream whose bound is already filled closes without a request. 13 new mutation checks caught; the completion guard is not mutation-tested (only a race between two planner reads can reach it).",
      "Limitations: no live run (M02-T06, needs B-05). Subjects, work subtitles and agent life dates have no schema columns and stay in the raw payload. Name-only contributors are not deduplicated. A changed hash on re-observation is not handled (continuous sync, AX-041.03). requests_used counts committed requests: a request whose step was rolled back or lost a race is sent but not counted. Requires a source that permits retaining raw payloads.",
    ],
    [`${E}/harvest-tests.txt`, `${E}/mutation-checks.txt`, `${E}/ol-request-log.txt`],
  ],
  "M02-T06": [
    "VERIFIED WITHIN SCOPE",
    [
      "Live field test on openlibrary.org, 2026-12-01 09:27–10:27 UTC: four cohorts (subjects philosophy, mathematics, african_literature, medieval_literature; 250 works each, first 20 editions per work) through the M02-T05 harvest and the M02-T03 transport, under the approved envelope with the founder-supplied contact set at run time only. The founder reported submitting the use-case registration (B-05) before the run.",
      "Requests: 3,311 attempted, 3,311 succeeded (HTTP 200), 0 failed, 0 retries, 0 blocked; 3,308 distinct URLs (3 repeats, defect D-05). 59.9 min from first to last request; 24.0 MiB of decoded bodies; latency per HTTP attempt p50 415 ms, p95 734 ms; per logical request including rate waits p50 944 ms, p95 1,055 ms (max 52,983 ms: a process stall after the response, cause not identified). Every send at least 1,000 ms after the previous one in its process; busiest minute 60.",
      "Catalogue: 1,000 cohort works = 997 unique works (3 shared between subjects, reused without a request); 12,632 edition records, 12,631 canonical editions (1 quarantined: no title in the source), all linked to their work; 1,294 author records; 1,647 agents (353 from name-only contributors, not deduplicated); 34,108 identifiers. Identity: 27 open merge candidates (26 works unresolved), 594 editions unresolved by an ISBN another edition also carries; 0 automatic merges. Duplicates prevented: 11 observations reused across cohorts; 0 duplicate source_records.",
      "Restart mid-run: the live run was SIGKILLed inside its 5,000th transaction and after its 20,000th commit and resumed. Compared with an uninterrupted replay of the captured responses: records, items, cursors, rights and cohorts equal, 0 duplicate rows, but 1 merge candidate differed (27 vs 26). Cause: the identity-resolution similarity pool was 'limit 50' with no order (an M01 defect, D-06), not the restart. Fixed in 388ce3a with a regression test; with the fix, a restarted and an uninterrupted offline run from the same responses are equal in every part, and both equal the live database.",
      "Quota: the per-source daily request budget was recorded but not enforced before this task. It is now reserved before each request (migration 0004) and pauses the job at the ceiling: live with an approved ceiling of 3, the cohort paused after exactly 3 requests and a second run sent 0.",
      "Limitations: one bounded field test, one source, one day; the per-process rate limiter does not span process restarts (896 ms and 937 ms from the last response to the next request at the two restarts); listing pages for a work shared by two cohorts are fetched twice (D-05); maturity stays L3 pending the M02-end review.",
    ],
    [
      `${E}/live-cohort-report.txt`,
      `${E}/live-cohort-restart.txt`,
      `${E}/live-cohort-quota.txt`,
      `${E}/live-cohort-requests.tsv`,
      `${E}/mutation-checks.txt`,
    ],
  ],
};

const T02 = `M02-T02: contract suite 12/12 checks on the synthetic reference connector, 15/15 broken variants caught; full suite PGlite 108 pass + 4 skipped, PostgreSQL 19.0 112/112 (${E}/connector-contract.txt); locally tested, no live source`;
const T03 = `M02-T03: outbound client tested against a local fault-injection server (${E}/http-transport-tests.txt); 20/20 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 133 pass + 4 skipped, PostgreSQL 19.0 137/137; no live source`;

const OLS = `${S}/connectors/open-library`;
const T04 = `M02-T04: Open Library connector and mapper on 18 RECORDED fixtures (${E}/open-library-tests.txt, 46/46); 35/35 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 154 pass + 4 skipped, PostgreSQL 19.0 158/158; no harvest has run`;

const T05 = `M02-T05: bounded harvest on RECORDED Open Library data (${E}/harvest-tests.txt, 18/18 on PostgreSQL 19.0; 38 real worker SIGKILLs); 48/48 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 171 pass + 4 skipped, PostgreSQL 19.0 176/176; no live harvest has run`;
const T06 = `M02-T06: live Open Library cohort, 3,311/3,311 requests succeeded, 997 works, 12,631 editions, 0 duplicate rows after two mid-run SIGKILLs (${E}/live-cohort-report.txt, ${E}/live-cohort-restart.txt); live quota pause at a ceiling of 3 (${E}/live-cohort-quota.txt); 53/53 mutation checks caught; full suite PGlite 176 pass + 4 skipped, PostgreSQL 19.0 181/181; one field test, not field-validated`;
const LIVE = ["tools/m02/live-cohort.ts", "db/migrations/0004_source_daily_quota.sql"];
const HV = [`${S}/harvest.ts`, "db/migrations/0003_bounded_harvest.sql"];
const HVT = [`${T}/harvest.test.ts`];

/** id → { tag, note, paths, tests, limitation, merge }. merge keeps earlier paths and tests. */
const LEDGER = {
  "AX-035.02": {
    tag: "M02-T04:",
    note: T04,
    paths: [`${OLS}/connector.ts`, `${OLS}/mapper.ts`, `${OLS}/endpoints.ts`],
    tests: [`${T}/open-library.test.ts`],
    limitation:
      "Open Library work, edition and author records map to canonical drafts with typed identifiers (OLID, ISBN-10/13 on editions only, OCLC, LCCN, IA, Wikidata), publishers, publication dates, languages, translations and source page links (ref.url). Tested on recorded fixtures only: no harvest or persistence yet (M02-T05), no live cohort (M02-T06). Rights per representation are not evaluated here (connectors declare operations only). Bulk dumps, preferred at scale, are not used (separate approval).",
  },
  "AX-026.02": {
    tag: "M02-T04:",
    note: T04,
    merge: true,
    paths: [`${OLS}/mapper.ts`],
    tests: [`${T}/open-library.test.ts`],
    limitation:
      "Similarity is token Jaccard over title/creators/date; thresholds unvalidated against real data. Since M02-T04 the Open Library connector supplies explicit edition-specific identifiers (ISBN only on editions) and edition-to-work and translation links (works, translatedFrom); VIAF, ISNI, Goodreads and LibraryThing ids have no canonical type and stay in unmapped. Resolution has not yet run on harvested data.",
  },
  "AX-020.02": {
    tag: "M02-T04:",
    note: T04,
    merge: true,
    paths: [],
    tests: [],
    limitation:
      "Original expression, interval, precision and circa stored; calendar context (Julian/other calendars) and certainty beyond circa NOT implemented. Day forms with month names ('January 1, 1966', 'Oct 03, 2008', '25 December 1642') added in M02-T04 from real Open Library data; bracketed or questioned cataloguing forms ('[1483]', '1483?', 'c1934', '19--') and roman numerals are not parsed: they keep their source text and are reported as unparsed.",
  },
  "AX-038.02": {
    // First recorded by M02-T02 (its evidence line is kept); M02-T05 adds checkpoint persistence.
    tag: "M02-T05:",
    note: T05,
    merge: true,
    paths: [`${S}/connector.ts`, `${S}/connector-contract.ts`, `${S}/fixture-transport.ts`, ...HV],
    tests: [`${T}/connector-contract.test.ts`, ...HVT],
    limitation:
      "Contract covers capabilities, list/fetch, mapping to canonical drafts, typed durable-checkpoint values (page token vs incremental marker vs record dates), health, idempotent fetch hashing and job-failure mapping; rights evaluation stays in the platform (operations declared per method). Since M02-T05 checkpoints are persisted by the harvest in the transaction that writes their page, and a listing may carry its records inline (payloads, with the page's hash as container). Content retrieval is M04. Exercised with the Open Library connector on recorded data only.",
  },
  "AX-041.01": {
    tag: "M02-T05:",
    note: T05,
    merge: true,
    paths: HV,
    tests: HVT,
    limitation:
      "Transactional, audited transitions implemented for candidate → metadata_accepted → identity_resolved | identity_unresolved → external_only | acquisition_authorized, and to quarantined and restricted; rights evaluations are recorded separately (observation_rights) and no state publishes anything. Policy review, fetch in progress, processed, indexed, published, deferred, withdrawn and superseded have no transitions yet (M03/M04). Tested on recorded Open Library data only.",
  },
  "AX-041.02": {
    tag: "M02-T05:",
    note: T05,
    merge: true,
    paths: HV,
    tests: HVT,
    limitation:
      "Idempotency keys, per-claim fencing tokens, safe retry, error class and retry schedule implemented (M01). Since M02-T05 source identity and canonical metadata are persisted before any byte acquisition, and a crashed or repeated harvest replays to the same state; the harvest job's idempotency key is source, cohort and definition hash. Byte acquisition, verification, extraction, classification, indexing and publication are not implemented (M03/M04).",
  },
  "AX-033.02": {
    tag: "M02-T05:",
    note: T05,
    paths: HV,
    tests: HVT,
    limitation:
      "First version as a modular worker: source registry, durable job queue (harvest.cohort jobs) and common records, with the connector behind a contract. Implemented parts: API harvesting, rights and provenance (recorded evaluation per observation), deduplication by identifiers. Not implemented: source discovery, crawler, knowledge acquisition, extraction, continuous synchronization.",
  },
  "AX-033.03": {
    // First recorded by M02-T05 (its evidence line is kept); M02-T06 adds the live field test.
    tag: "M02-T06:",
    note: T06,
    merge: true,
    paths: [...HV, ...LIVE],
    tests: HVT,
    limitation:
      "Directed discovery implemented: cohorts of named subjects and works within a request budget, the source's daily quota and its permitted operations, producing actual candidate records with source links. Field-tested once live (M02-T06: 1,000 cohort works from four Open Library subjects). Autonomous (scheduled) maintenance of cohorts and on-demand discovery for a search are not implemented.",
  },
  "AX-094.01": {
    tag: "M02-T06:",
    note: T06,
    paths: [...HV, ...LIVE],
    tests: HVT,
    limitation:
      "Mode I elements implemented for one source: metadata-first processing (no bytes acquired), a bounded worker, and jobs that pause at the cohort request budget and at the source's daily quota. Verified free quotas of hosting providers, federated search, and Modes II and III are not implemented (M05+).",
  },
  "AX-094.03": {
    tag: "M02-T06:",
    note: T06,
    paths: [...HV, ...LIVE, `${S}/http-transport.ts`],
    tests: [...HVT, `${T}/http-transport.test.ts`],
    limitation:
      "Per source: rate limit and concurrency (transport), daily request limit with a hard stop (quota reservation before each request), per-cohort request budget, bounded retries; requests and bytes measured per run (live-cohort report). Not implemented: monthly limits, operator alerts, CPU/memory/storage/transfer accounting, a dry-run mode, and use of bulk exports (dumps need a separate approval). The rate limiter is per process.",
  },
  "AX-110.02": {
    tag: "M02-T06:",
    note: T06,
    paths: ["tools/m02/live-cohort.ts"],
    tests: [],
    limitation:
      "Measured for one live cohort: successful discovery (requests and records with denominators), unique works, duplicates prevented and duplicate rows, merge candidates (0 automatic merges; false-merge rate not yet assessed by a reviewer), latency and bytes. Not measured: source coverage, rights-review backlog, retraction propagation, search latency, reading, multilingual retrieval, restoration, contribution quality, cost, and any review by region or language.",
  },
  "AX-038.03": {
    tag: "M02-T02:",
    note: T02,
    paths: [`${S}/connector-contract.ts`],
    tests: [`${T}/connector-contract.test.ts`],
    limitation:
      "The suite tests malformed payloads, pagination boundaries, deleted records, rate limits (429/Retry-After), network failure and schema drift, and refuses checkpoints from another connector version. Bulk snapshots, incremental harvest and a schema-change rollback plan are not implemented.",
  },
  "AX-039.02": {
    tag: "M02-T03:",
    note: T03,
    paths: [`${S}/http-transport.ts`, `${S}/address-policy.ts`, `${S}/source-transport.ts`],
    tests: [`${T}/http-transport.test.ts`, `${T}/source-transport.test.ts`],
    limitation:
      "The fetcher part is implemented: identifiable agent with contact, Retry-After and backoff, response size, redirect count and time limits, no redirects into private or local networks (checked per hop, DNS-pinned). Not implemented: content-type limits, parsing, malicious-content handling, link candidates (crawler, M07). HTTPS path not exercised locally.",
  },
  "AX-103.02": {
    tag: "M02-T03:",
    note: T03,
    merge: true,
    paths: [`${S}/http-transport.ts`, `${S}/address-policy.ts`, `${S}/source-transport.ts`],
    tests: [`${T}/http-transport.test.ts`, `${T}/source-transport.test.ts`],
    limitation:
      "Least privilege, authenticated mutations, audit logs (M01), plus outbound network allowlists, restricted redirects (SSRF guard) and per-source rate limits (M02-T03) implemented. Isolation for document processing, object storage permissions, safe rendering, malware scanning and secrets management not yet (M04+).",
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
  // A blank line that separates the task from a following section comment stays after the status.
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
let n = 0;
for (const item of doc.get("entries").items) {
  const id = item.get("id");
  const m = LEDGER[id];
  if (!m) continue;
  const prior = (item.get("evidence")?.toJSON() ?? []).filter((x) => !String(x).startsWith(m.tag));
  const oldPaths = m.merge ? (item.get("implementation_paths")?.toJSON() ?? []) : [];
  const oldTests = m.merge ? (item.get("test_ids")?.toJSON() ?? []) : [];
  item.set("status", "PARTIALLY IMPLEMENTED");
  item.set("maturity", "L3");
  item.set("evidence", doc.createNode([...prior, m.note]));
  item.set("owner", "CEA");
  item.set("implementation_paths", doc.createNode(union(oldPaths, m.paths)));
  item.set("test_ids", doc.createNode(union(oldTests, m.tests)));
  item.set("limitations", doc.createNode([m.limitation]));
  n++;
}
if (n !== Object.keys(LEDGER).length)
  throw new Error(`expected ${Object.keys(LEDGER).length} ledger entries, updated ${n}`);
writeFileSync(LEDGER_FILE, doc.toString({ lineWidth: 0, indentSeq: false, flowCollectionPadding: false }));
console.log(`tasks updated: ${Object.keys(TASKS).length}; ledger entries updated: ${n}`);
