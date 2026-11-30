// M01 ledger update: records what M01 actually implemented, per requirement paragraph.
// Status vocabulary: Doc II Art. 66. Maturity: Doc II Art. 12 (L3 = functional, locally
// tested; not integrated with a live source or deployed). Re-runnable (idempotent).
// Usage (repo root): node tools/m01/update-ledger.mjs <commit>
import { readFileSync, writeFileSync } from "node:fs";
import { parseDocument } from "yaml";

const commit = process.argv[2];
if (!commit) throw new Error("usage: update-ledger.mjs <commit>");
const LEDGER = "engineering/ledger.yaml";
const T = "packages/core/test";
const S = "packages/core/src";

/** id → [implementation paths, tests, limitation]. All become PARTIALLY IMPLEMENTED / L3. */
const M01 = {
  "AX-024.01": [
    [`${S}/catalogue/works.ts`, "db/migrations/0001_canonical_catalogue.sql"],
    [`${T}/catalogue/schema.test.ts`],
    "Work/Edition/Artifact/Source/Agent/Identifier implemented; Claim, Evidence, Concept, Relationship, Question, Experience deferred to M08.",
  ],
  "AX-024.03": [
    [`${S}/catalogue/works.ts`],
    [`${T}/catalogue/schema.test.ts`],
    "Gate fixture passes at database level; search/edition selector is M03.",
  ],
  "AX-026.01": [
    [`${S}/catalogue/identity-resolution.ts`],
    [`${T}/catalogue/identity-resolution.test.ts`],
    "Conservative/reversible resolution implemented; not yet exercised on live source data (M02).",
  ],
  "AX-026.02": [
    [`${S}/catalogue/identity-resolution.ts`, `${S}/catalogue/identifiers.ts`],
    [`${T}/catalogue/identity-resolution.test.ts`, `${T}/catalogue/identifiers.test.ts`],
    "Similarity is token Jaccard over title/creators/date; thresholds unvalidated against real data.",
  ],
  "AX-026.03": [
    [`${S}/catalogue/identity-resolution.ts`],
    [`${T}/catalogue/identity-resolution.test.ts`],
    "Merge/split with manifest, LIFO splits, candidate propose/reject/reopen; merges refused while the merged work has an active rights denial. Grouped search display is M03; conflicting-assertion recording beyond retaining the merged row is not implemented.",
  ],
  "AX-020.02": [
    [`${S}/catalogue/historical-date.ts`],
    [`${T}/catalogue/historical-date.test.ts`],
    "Original expression, interval, precision and circa stored; calendar context (Julian/other calendars) and certainty beyond circa NOT implemented.",
  ],
  "AX-022.01": [
    ["db/migrations/0001_canonical_catalogue.sql"],
    [`${T}/catalogue/schema.test.ts`],
    "Axes are structurally separate (work_assessment vs rights_decision); no assessment workflow or UI yet.",
  ],
  "AX-034.01": [
    [`${S}/discovery/source-registry.ts`],
    [`${T}/discovery/source-registry.test.ts`],
    "Identity, policy refs, permitted operations, hosts, rate/concurrency/budget, approve/disable implemented; credentials reference, health state, cursor and steward fields not yet.",
  ],
  "AX-041.01": [
    ["db/migrations/0001_canonical_catalogue.sql"],
    [],
    "States are defined and constrained; transition logic and crash-per-transition tests are M02-T05.",
  ],
  "AX-041.02": [
    [`${S}/compute/jobs.ts`],
    [`${T}/compute/jobs.test.ts`],
    "Idempotency keys, per-claim fencing tokens, safe retry, error class and retry schedule implemented; acquisition steps are M02/M04.",
  ],
  "AX-044.03": [
    [`${S}/compute/jobs.ts`, `${S}/discovery/source-registry.ts`],
    [`${T}/compute/jobs.test.ts`, `${T}/discovery/source-registry.test.ts`],
    "Pause/resume, disable-source kill switch, claim-time source policy gate, leases, retry limits, dead letter implemented; cancel and budget controls and remote operation (PC off) are M05. Concurrency unproven on real PostgreSQL (B-01).",
  ],
  "AX-089.03": [
    [`${S}/platform/audit.ts`, `${S}/platform/outbox.ts`, `${S}/identity/authz.ts`],
    [`${T}/platform/audit-outbox.test.ts`, `${T}/identity/authz.test.ts`],
    "Authorization, idempotency, provenance fields, audit, outbox with consumer dead-letter implemented; structured logging, backups, rate limits not yet. Outbox ordering under concurrent publishers unverified (B-01).",
  ],
  "AX-090.01": [
    ["db/migrations/0001_canonical_catalogue.sql"],
    [`${T}/catalogue/schema.test.ts`],
    "Relational model with FKs; collections, annotations, comments, moderation deferred.",
  ],
  "AX-090.02": [
    ["db/migrations/0001_canonical_catalogue.sql"],
    [`${T}/catalogue/schema.test.ts`],
    "Implemented: work, edition, artifact, source, source_record, agent(creator), work_agent, identifier, rights_decision, job, user(principal), audit_event. Deferred: concept, category, relationship, claim, evidence_link, processing_job, collection, annotation, moderation_event, search_document.",
  ],
  "AX-090.03": [
    [`${S}/platform/migrations.ts`, "db/migrations/0001_canonical_catalogue.sql"],
    [`${T}/platform/migrations.test.ts`],
    "Versioned checksummed migrations (0001, 0002), unique constraints, FKs, audit implemented; retention and purge workflows NOT implemented.",
  ],
  "AX-100.02": [
    [`${S}/admission/rights.ts`],
    [`${T}/admission/rights.test.ts`],
    "Decision record and default-deny evaluation implemented (point-in-time; deny wins when jurisdiction is unknown); restrictions beyond action/jurisdiction/expiry are free text only. Interpretation of 'global' vs unspecified jurisdiction awaits founder confirmation (CONFLICT_REGISTER C-14).",
  ],
  "AX-100.03": [
    [`${S}/admission/rights.ts`, `${S}/platform/outbox.ts`],
    [`${T}/admission/rights.test.ts`],
    "rights.revoked event emitted atomically; downstream purge consumers (search, caches, exports) are M03+.",
  ],
  "AX-101.03": [
    [`${S}/identity/authz.ts`, `${S}/identity/session.ts`],
    [`${T}/identity/authz.test.ts`],
    "Role-based authorization and signed sessions implemented; authentication method and account recovery NOT implemented (ADR-005 deferred).",
  ],
  "AX-103.02": [
    [`${S}/identity/authz.ts`, `${S}/platform/audit.ts`],
    [`${T}/identity/authz.test.ts`, `${T}/platform/audit-outbox.test.ts`],
    "Least privilege, authenticated mutations and audit logs implemented; network allowlists, redirect checks, isolation are M02/M04.",
  ],
  "AX-099.02": [
    [`${S}/platform/migrations.ts`],
    [`${T}/platform/migrations.test.ts`],
    "Automated tests for migrations and permissions exist; CI workflow committed but UNVERIFIED (no remote); real-PostgreSQL environment blocked (B-01).",
  ],
};

// parseDocument + toString preserves the existing formatting of untouched entries.
/** Paragraphs whose remaining acceptance needs real PostgreSQL (multi-connection concurrency, CI DB). */
const BLOCKED_BY_B01 = new Set(["AX-044.03", "AX-099.02"]);

const doc = parseDocument(readFileSync(LEDGER, "utf8"));
const entries = doc.get("entries");
let n = 0;
for (const item of entries.items) {
  const id = item.get("id");
  const m = M01[id];
  if (!m) continue;
  const [paths, tests, limitation] = m;
  const note = `M01 ${commit}: npm test pass + 15/15 mutation checks caught (verification/evidence/M01/); locally tested, not field-validated`;
  const prior = (item.get("evidence")?.toJSON() ?? []).filter((x) => !String(x).startsWith("M01 "));
  item.set("status", "PARTIALLY IMPLEMENTED");
  item.set("maturity", "L3");
  item.set("evidence", doc.createNode([...prior, note]));
  item.set("implementation_paths", doc.createNode(paths));
  item.set("test_ids", doc.createNode(tests));
  item.set("limitations", doc.createNode([limitation]));
  item.set("owner", "CEA");
  if (BLOCKED_BY_B01.has(id)) item.set("blockers", doc.createNode(["B-01"]));
  n++;
}
if (n !== Object.keys(M01).length)
  throw new Error(`expected ${Object.keys(M01).length} entries, updated ${n}`);
writeFileSync(LEDGER, doc.toString({ lineWidth: 0, indentSeq: false, flowCollectionPadding: false }));
console.log(`ledger entries updated: ${n}`);
