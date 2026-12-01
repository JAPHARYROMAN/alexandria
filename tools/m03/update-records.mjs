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
};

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
let n = 0;
for (const item of doc.get("entries").items) {
  const id = item.get("id");
  const m = LEDGER[id];
  if (!m) continue;
  const prior = (item.get("evidence")?.toJSON() ?? []).filter((x) => !String(x).startsWith(m.tag));
  const oldPaths = m.merge ? (item.get("implementation_paths")?.toJSON() ?? []) : [];
  const oldTests = m.merge ? (item.get("test_ids")?.toJSON() ?? []) : [];
  const milestones = item.get("milestones")?.toJSON() ?? [];
  if (!milestones.includes("M03"))
    item.set("milestones", doc.createNode([...milestones, "M03"], { flow: true }));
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
