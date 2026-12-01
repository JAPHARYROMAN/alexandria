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
};

const T02 = `M02-T02: contract suite 12/12 checks on the synthetic reference connector, 15/15 broken variants caught; full suite PGlite 108 pass + 4 skipped, PostgreSQL 19.0 112/112 (${E}/connector-contract.txt); locally tested, no live source`;
const T03 = `M02-T03: outbound client tested against a local fault-injection server (${E}/http-transport-tests.txt); 20/20 mutation checks caught (${E}/mutation-checks.txt); full suite PGlite 133 pass + 4 skipped, PostgreSQL 19.0 137/137; no live source`;

/** id → { tag, note, paths, tests, limitation, merge }. merge keeps earlier paths and tests. */
const LEDGER = {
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
