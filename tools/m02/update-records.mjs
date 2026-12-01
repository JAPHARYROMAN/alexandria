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
};

const LEDGER = {
  "AX-038.02": [
    [`${S}/connector.ts`, `${S}/connector-contract.ts`, `${S}/fixture-transport.ts`],
    [`${T}/connector-contract.test.ts`],
    "Contract covers capabilities, list/fetch, mapping to canonical drafts, typed durable-checkpoint values (page token vs incremental marker vs record dates), health, idempotent fetch hashing and job-failure mapping; rights evaluation stays in the platform (operations declared per method). Checkpoint persistence is the harvest job (M02-T05); content retrieval is M04. Exercised only against a synthetic connector.",
  ],
  "AX-038.03": [
    [`${S}/connector-contract.ts`],
    [`${T}/connector-contract.test.ts`],
    "The suite tests malformed payloads, pagination boundaries, deleted records, rate limits (429/Retry-After), network failure and schema drift, and refuses checkpoints from another connector version. Bulk snapshots, incremental harvest and a schema-change rollback plan are not implemented.",
  ],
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
let n = 0;
for (const item of doc.get("entries").items) {
  const id = item.get("id");
  const m = LEDGER[id];
  if (!m) continue;
  const [paths, tests, limitation] = m;
  const note = `M02-T02: contract suite 12/12 checks on the synthetic reference connector, 15/15 broken variants caught; full suite PGlite 108 pass + 4 skipped, PostgreSQL 19.0 112/112 (${E}/connector-contract.txt); locally tested, no live source`;
  const prior = (item.get("evidence")?.toJSON() ?? []).filter((x) => !String(x).startsWith("M02-T02:"));
  item.set("status", "PARTIALLY IMPLEMENTED");
  item.set("maturity", "L3");
  item.set("evidence", doc.createNode([...prior, note]));
  item.set("owner", "CEA");
  item.set("implementation_paths", doc.createNode(paths));
  item.set("test_ids", doc.createNode(tests));
  item.set("limitations", doc.createNode([limitation]));
  n++;
}
if (n !== Object.keys(LEDGER).length)
  throw new Error(`expected ${Object.keys(LEDGER).length} ledger entries, updated ${n}`);
writeFileSync(LEDGER_FILE, doc.toString({ lineWidth: 0, indentSeq: false, flowCollectionPadding: false }));
console.log(`tasks updated: ${Object.keys(TASKS).length}; ledger entries updated: ${n}`);
