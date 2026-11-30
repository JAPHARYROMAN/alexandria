// Mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// Each mutation replaces exactly one occurrence of `find` in `file`, runs `test`, and restores
// the original bytes in a finally block. Run from the repo root on a clean tree:
//   node tools/m01/mutation-check.mjs > verification/evidence/M01/mutation-checks.txt
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const S = "packages/core/src";
const T = "packages/core/test";
const MUTATIONS = [
  // Original M01 checks (first run against ef846d7).
  [
    "deny-overrides-grant removed",
    `${S}/admission/rights.ts`,
    `if (denials.length > 0) return { allowed: false, reason: "denied", decisionIds: denials.map((r) => r.id) };`,
    "",
    `${T}/admission/rights.test.ts`,
  ],
  [
    "complete() lease check removed",
    `${S}/compute/jobs.ts`,
    `if (owned.rows.length !== 1) throw new LeaseLostError(`,
    `if (false) throw new LeaseLostError(`,
    `${T}/compute/jobs.test.ts`,
  ],
  [
    "identifier conflict detection removed",
    `${S}/catalogue/identity-resolution.ts`,
    `if (workIds.size > 1) return { outcome: "conflict"`,
    `if (false) return { outcome: "conflict"`,
    `${T}/catalogue/identity-resolution.test.ts`,
  ],
  [
    "unapproved-source enqueue gate removed",
    `${S}/discovery/source-registry.ts`,
    `if (s.status !== "approved")`,
    `if (false)`,
    `${T}/discovery/source-registry.test.ts`,
  ],
  [
    "audit append-only trigger removed",
    "db/migrations/0001_canonical_catalogue.sql",
    "before update or delete on audit_event",
    "before update or delete on outbox_event",
    `${T}/platform/audit-outbox.test.ts`,
  ],
  // Review fixes (055a851).
  [
    "H1 shared-identifier guard removed",
    `${S}/catalogue/identity-resolution.ts`,
    "and not exists (select 1 from identifier s where s.work_id = $2",
    "and not exists (select 1 from identifier s where false",
    `${T}/catalogue/identity-resolution.test.ts`,
  ],
  [
    "H2 merge denial guard removed",
    `${S}/catalogue/identity-resolution.ts`,
    "if (denials.rows.length > 0) {",
    "if (false) {",
    `${T}/catalogue/identity-resolution.test.ts`,
  ],
  [
    "H3 claim-time policy gate removed",
    `${S}/compute/jobs.ts`,
    "and (j.source_id is not null or j.queue like 'source:%')",
    "and false",
    `${T}/discovery/source-registry.test.ts`,
  ],
  [
    "M1 fencing token replaced by worker id",
    `${S}/compute/jobs.ts`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    "const token = `${o.workerId}#${randomUUID()}`;",
    "const token = o.workerId; void randomUUID;",
    `${T}/compute/jobs.test.ts`,
  ],
  [
    "M3 record-state filter removed",
    `${S}/admission/rights.ts`,
    "and sr.state not in ('withdrawn', 'restricted', 'quarantined')",
    "",
    `${T}/admission/rights.test.ts`,
  ],
  [
    "M4 unknown-jurisdiction deny-wins removed",
    `${S}/admission/rights.ts`,
    "or ($4::text is null and d.decision = 'denied')",
    "or false",
    `${T}/admission/rights.test.ts`,
  ],
  [
    "M5 LIFO split guard removed",
    `${S}/catalogue/identity-resolution.ts`,
    "if (later.rows.length > 0) {",
    "if (false) {",
    `${T}/catalogue/identity-resolution.test.ts`,
  ],
  [
    "M9 outbox dead-letter removed",
    `${S}/platform/outbox.ts`,
    "if (n >= maxAttempts) {",
    "if (false) {",
    `${T}/platform/audit-outbox.test.ts`,
  ],
  [
    "L2 revocation-time check removed",
    `${S}/admission/rights.ts`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    "or ${d}.revoked_at > coalesce($3::timestamptz, now()))",
    "and false)",
    `${T}/admission/rights.test.ts`,
  ],
  [
    "L5 day-precision schema check removed",
    "db/migrations/0002_m01_review_fixes.sql",
    "and (prec <> 'day' or earliest = latest)",
    "",
    `${T}/catalogue/schema.test.ts`,
  ],
  // Real PostgreSQL only (M01-T12): requires DATABASE_URL, otherwise reported NOT RUN.
  [
    "T07 SKIP LOCKED removed (real PostgreSQL)",
    `${S}/compute/jobs.ts`,
    "for update skip locked",
    "",
    `${T}/compute/jobs.pg.test.ts`,
  ],
];

const status = () =>
  spawnSync("git", ["status", "--porcelain", "--", "packages", "db"], { encoding: "utf8" }).stdout;
if (status().trim() !== "") throw new Error("packages/ or db/ has uncommitted changes; commit first");
const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).stdout.trim();
console.log(`# Mutation checks, ${new Date().toISOString().slice(0, 10)}, commit ${head}.`);
console.log("# Each invariant is broken in source; the named test file must then FAIL (non-zero exit).");
console.log(
  "# Original bytes restored after each run; `git status` for packages/ and db/ verified clean at the end.",
);
console.log(
  `# Database for *.pg.test.ts: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "none"}`,
);
let survived = 0;
let notRun = 0;
for (const [name, file, find, replace, test] of MUTATIONS) {
  if (test.endsWith(".pg.test.ts") && !process.env.DATABASE_URL) {
    console.log(`${name.padEnd(44)} -> NOT RUN (needs DATABASE_URL)`);
    notRun++;
    continue;
  }
  const original = readFileSync(file, "utf8");
  const count = original.split(find).length - 1;
  if (count !== 1) {
    console.log(`${name.padEnd(44)} -> NOT APPLIED (pattern found ${count} times)`);
    survived++;
    continue;
  }
  let code;
  try {
    writeFileSync(file, original.replace(find, replace));
    code = spawnSync(process.execPath, ["--test", test], { encoding: "utf8" }).status;
  } finally {
    writeFileSync(file, original);
  }
  const caught = code !== 0;
  if (!caught) survived++;
  console.log(
    `${name.padEnd(44)} -> ${test.replace(`${T}/`, "")} exit ${code}  ${caught ? "CAUGHT" : "SURVIVED"}`,
  );
}
const clean = status().trim() === "";
console.log(
  `# restored tree clean: ${clean}; mutations not caught or not applied: ${survived}; not run: ${notRun}`,
);
process.exit(clean && survived === 0 ? 0 : 1);
