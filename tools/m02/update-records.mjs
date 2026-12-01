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
};

const T02 = `M02-T02: contract suite 12/12 checks on the synthetic reference connector, 15/15 broken variants caught; full suite PGlite 108 pass + 4 skipped, PostgreSQL 19.0 112/112 (${E}/connector-contract.txt); locally tested, no live source`;
const T03 = `M02-T03: outbound client tested against a local fault-injection server (${E}/http-transport-tests.txt); 20/20 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 133 pass + 4 skipped, PostgreSQL 19.0 137/137; no live source`;

const OLS = `${S}/connectors/open-library`;
const T04 = `M02-T04: Open Library connector and mapper on 18 RECORDED fixtures (${E}/open-library-tests.txt, 46/46); 35/35 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 154 pass + 4 skipped, PostgreSQL 19.0 158/158; no harvest has run`;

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
    tag: "M02-T02:",
    note: T02,
    paths: [`${S}/connector.ts`, `${S}/connector-contract.ts`, `${S}/fixture-transport.ts`],
    tests: [`${T}/connector-contract.test.ts`],
    limitation:
      "Contract covers capabilities, list/fetch, mapping to canonical drafts, typed durable-checkpoint values (page token vs incremental marker vs record dates), health, idempotent fetch hashing and job-failure mapping; rights evaluation stays in the platform (operations declared per method). Checkpoint persistence is the harvest job (M02-T05); content retrieval is M04. Exercised only against a synthetic connector.",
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
  const previous = block.indexOf("\n  status: ");
  if (previous >= 0) block = block.slice(0, previous + 1);
  if (!block.endsWith("\n")) block += "\n";
  const fragment = stringify({ status, status_notes: notes, evidence }, { lineWidth: 0, indentSeq: false })
    .split("\n")
    .filter((l) => l.length > 0)
    .map((l) => `  ${l}\n`)
    .join("");
  text = text.slice(0, begin) + block + fragment + text.slice(end);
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
