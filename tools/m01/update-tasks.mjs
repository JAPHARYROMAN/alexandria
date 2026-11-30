// Records M01 task outcomes in engineering/tasks.yaml (Doc II Art. 66 vocabulary).
// Format-preserving and re-runnable. Usage (repo root): node tools/m01/update-tasks.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { parse, stringify } from "yaml";

const E = "verification/evidence/M01";
const COMMON = [
  `${E}/clean-clone-055a851.txt`,
  `${E}/clean-clone-f4c8add.txt`,
  `${E}/postgres16-floor.txt`,
  `${E}/mutation-checks.txt`,
  `${E}/review-findings.md`,
];

/** id → [status, notes]. Notes state limitations and deviations; evidence files are COMMON. */
const OUTCOMES = {
  "M01-T01": [
    "VERIFIED WITHIN SCOPE",
    [
      "Fresh clone: npm ci, typecheck, lint, test all exit 0.",
      "Lockfile committed; all versions pinned exactly.",
      "CI workflow .github/workflows/ci.yml committed, UNVERIFIED (no remote).",
      "Deviation: only packages/core was scaffolded; apps/api, workers/ and packages/db are created when they first hold code (M03), not as empty shells.",
    ],
  ],
  "M01-T02": [
    "VERIFIED WITHIN SCOPE",
    [
      "Migrate-to-head, idempotent re-run, checksum mismatch, failed-migration rollback and missing-file detection tested on PGlite.",
      "Same files verified on PostgreSQL 19.0 and 16.16 (every test database is migrated by the runner).",
    ],
  ],
  "M01-T03": [
    "VERIFIED WITHIN SCOPE",
    [
      "Named-constraint tests and the AX-024 Principia gate pass; schema refined by migration 0002 (review fixes).",
    ],
  ],
  "M01-T04": [
    "VERIFIED WITHIN SCOPE",
    [
      "Listed forms round-trip; 2,000-case property test now also generates decades, centuries, millennia, ranges and named months.",
      "Calendar context (Julian etc.) not implemented (AX-020.02 remains partial).",
    ],
  ],
  "M01-T05": [
    "VERIFIED WITHIN SCOPE",
    [
      "0 automatic merges and 100% exact-identifier linking on a SMALL SYNTHETIC fixture (3 exact cases, 9 resolution cases); not a measure of real-world precision.",
      "Merge/split restores a snapshot that includes candidates, rights and assessments; shared identifiers/authors and LIFO splits covered.",
    ],
  ],
  "M01-T06": [
    "VERIFIED WITHIN SCOPE",
    [
      "Every action x {unknown, granted, revoked, expired} table-driven; point-in-time and jurisdiction rules tested.",
      "Unspecified-jurisdiction semantics (deny wins) pending founder confirmation: CONFLICT_REGISTER C-14.",
    ],
  ],
  "M01-T07": [
    "VERIFIED WITHIN SCOPE",
    [
      "4 workers on independent connections x 1,000 jobs on PostgreSQL 19.0: 0 double-claims, 0 lost jobs, one effect per job, all 4 workers active; also passes on 16.16.",
      "Removing FOR UPDATE SKIP LOCKED makes the contention test fail (mutation check).",
      "Kill test passes on both PGlite (file reopen) and PostgreSQL (SIGKILLed child holding a server connection).",
    ],
  ],
  "M01-T08": [
    "VERIFIED WITHIN SCOPE",
    [
      "Atomic commit (fault-injected rollback), replay idempotence, poison-event dead-letter tested.",
      "Concurrent publishers (PostgreSQL): a late-committing lower-seq event is delivered late, never lost. Order follows commit visibility, not seq.",
    ],
  ],
  "M01-T09": [
    "VERIFIED WITHIN SCOPE",
    [
      "UPDATE/DELETE/TRUNCATE on audit_event rejected by trigger.",
      "One audit row per mutation asserted for T05 (propose, merge, split) and T06 (decide, revoke).",
      "T10 has no mutation endpoints yet (no HTTP API until M03/M04), so nothing to audit there.",
    ],
  ],
  "M01-T10": [
    "VERIFIED WITHIN SCOPE",
    [
      "Role x permission matrix tested at the service layer; anonymous mutations 0 successes.",
      "Missing or weak session secret refused (length and byte variety).",
      "No HTTP endpoints exist yet; the authentication method is deferred (ADR-005).",
    ],
  ],
  "M01-T11": [
    "VERIFIED WITHIN SCOPE",
    [
      "Unapproved/disabled sources get 0 jobs; policy narrowing fails already-queued jobs at claim time; disabled sources keep records and metadata searchability; admin-only approval.",
      "Health, cursor and credential-reference fields not yet modelled.",
    ],
  ],
  "M01-T12": [
    "VERIFIED WITHIN SCOPE",
    [
      "docker-compose.test.yml pins postgres@sha256:cac45fb4…6e06f (PostgreSQL 19.0); npm run test:pg runs the full suite there: 91/91 pass.",
      "Without DATABASE_URL the real-PostgreSQL tests report SKIPPED (counted), and test:pg refuses to run.",
      "CI job verify-postgres committed with the same digest; UNVERIFIED until a remote exists.",
    ],
  ],
};

const FILE = "engineering/tasks.yaml";
// Text insertion (not re-serialization) so untouched tasks keep their exact formatting.
let text = readFileSync(FILE, "utf8");
const NL = "\n";
for (const [id, [status, notes]] of Object.entries(OUTCOMES)) {
  const begin = text.indexOf(`- id: ${id}${NL}`);
  if (begin < 0) throw new Error(`task ${id} not found`);
  const next = text.slice(begin + 1).search(/^(- id: |#)/m);
  const end = next < 0 ? text.length : begin + 1 + next;
  let block = text.slice(begin, end);
  // This script appends status/status_notes/evidence last; drop a previous run's copy.
  const previous = block.indexOf(`${NL}  status: `);
  if (previous >= 0) block = block.slice(0, previous + 1);
  if (!block.endsWith(NL)) block += NL;
  const fragment = stringify(
    { status, status_notes: notes, evidence: COMMON },
    { lineWidth: 0, indentSeq: false },
  )
    .split(NL)
    .filter((l) => l.length > 0)
    .map((l) => `  ${l}${NL}`)
    .join("");
  text = text.slice(0, begin) + block + fragment + text.slice(end);
}
const parsed = parse(text);
const updated = parsed.tasks.filter((t) => OUTCOMES[t.id] && t.status === OUTCOMES[t.id][0]).length;
if (updated !== Object.keys(OUTCOMES).length)
  throw new Error(`expected ${Object.keys(OUTCOMES).length}, verified ${updated}`);
writeFileSync(FILE, text);
console.log(`tasks updated: ${updated} (${parsed.tasks.length} tasks parse)`);
