// M04-T06 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// The T06 invariants: only a valid, unrevoked, unexpired staff token of an active member is accepted,
// on every staff route; provenance, a rights claim and consent come before anything is stored; type
// and size are checked first; content changes are new versions and corrections are recorded edits;
// unsafe content is quarantined and never published; publication needs an approving rights review of
// the current version and description by someone other than the uploader, and the database refuses
// every other way; forms from another site are refused. Each mutant applies exact replacements (each
// pattern must occur exactly once), runs the named tests and restores the original bytes. A mutant of
// the web app rebuilds it before its test and again after the restore.
//   node tools/m04/mutation-check-t06.mjs [name filter] > verification/evidence/M04/contribution-mutation-checks.txt
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const T = "packages/core/test";
const AUTH = `${T}/identity/staff-auth.test.ts`;
const API = `${T}/contribution/staff-api.test.ts`;
const FLOW = `${T}/contribution/contributions.test.ts`;
const WEB = "packages/web/e2e/staff.test.ts";
const S = "packages/core/src";
const STAFF = `${S}/identity/staff-auth.ts`;
const SESSION = `${S}/identity/session.ts`;
const CONTRIB = `${S}/contribution/contributions.ts`;
const PJOB = `${S}/processing/parse-job.ts`;
const MIG = "db/migrations/0014_m04_staff_contributions.sql";
const WEBLIB = "packages/web/lib/staff.ts";

/** [name, file, [[find, replace], ...], test arguments, rebuild the web app?] */
const MUTATIONS = [
  // Staff tokens.
  [
    "token: expiry not checked",
    STAFF,
    [
      ["if (exp <= Math.floor(now.getTime() / 1000))", "if (false)"],
      ["if (expiresAt.getTime() <= now.getTime())", "if (false)"],
    ],
    [AUTH],
  ],
  ["token: revocation ignored", STAFF, [["if (row.revoked_at !== null) throw", "if (false) throw"]], [AUTH]],
  [
    "token: not tied to its record's principal",
    STAFF,
    [["if (!row || row.principal_id !== sub)", "if (!row)"]],
    [AUTH],
  ],
  [
    "token: disabled member not told apart",
    STAFF,
    [["if (e instanceof UnknownPrincipalError)\n", "if (false)\n"]],
    [AUTH],
  ],
  [
    "db: token lifetime unbounded",
    MIG,
    [
      [
        "check (expires_at > issued_at and expires_at <= issued_at + interval '30 days'),",
        "check (expires_at > issued_at),",
      ],
    ],
    [AUTH],
  ],
  // The signature. (Removing the API's own "no Bearer token" check is an equivalent mutant: the
  // token check below it refuses a missing token as malformed, so the answer is still 401. It
  // survived the first run and was replaced by this one, which removes the check that matters.)
  [
    "token: signature not checked",
    SESSION,
    [["if (expected.length !== given.length || !timingSafeEqual(expected, given)) {", "if (false) {"]],
    [AUTH, API],
  ],
  // Before anything is stored.
  [
    "contribute: consent not needed",
    CONTRIB,
    [["if (c.store !== true || c.process !== true)", "if (false)"]],
    [FLOW],
  ],
  [
    "content: size unchecked",
    CONTRIB,
    [["if (bytes.byteLength > MAX_CONTRIBUTION_BYTES)", "if (false)"]],
    [FLOW],
  ],
  ["content: executables accepted", CONTRIB, [["if (startsWith(bytes, sig))", "if (false)"]], [FLOW]],
  // Versions and edits.
  ["version: the same content twice", CONTRIB, [["if (same) throw", "if (false) throw"]], [FLOW]],
  [
    "edit: a stale edit accepted",
    CONTRIB,
    [["if (input.expectedRevision !== c.metadata_revision)", "if (false)"]],
    [FLOW],
  ],
  [
    "db: history rewritable",
    MIG,
    [["raise exception '% is append-only', tg_table_name using errcode = '55000';", "return old;"]],
    [FLOW],
  ],
  // Submission.
  [
    "submit: an unparsed version submitted",
    CONTRIB,
    [['if (p?.status !== "succeeded")', "if (false)"]],
    [FLOW],
  ],
  [
    "submit: without consent to publication",
    CONTRIB,
    [["if (!c.consent.publish)\n", "if (false)\n"]],
    [FLOW],
  ],
  // Review and publication.
  [
    "review: the uploader reviews (code)",
    CONTRIB,
    [["if (c.uploader_id === actor.id)", "if (false)"]],
    [FLOW],
  ],
  [
    "review: a stale review accepted (code)",
    CONTRIB,
    [
      [
        "if (input.version !== c.current_version || input.metadataRevision !== c.metadata_revision)",
        "if (false)",
      ],
    ],
    [FLOW],
  ],
  [
    "publish: record-only review publishes the text",
    CONTRIB,
    [
      [
        'metadata_only: ["acquire", "preserve", "transform", "discover", "index_metadata"],',
        'metadata_only: ["acquire", "preserve", "transform", "discover", "index_metadata", "redistribute"],',
      ],
    ],
    [FLOW],
  ],
  [
    "publish: every version moves to the edition",
    CONTRIB,
    [
      [
        "where contribution_id = $1 and (id = $3 or derived_from = $3) returning id::text",
        "where contribution_id = $1 and $3::uuid is not null returning id::text",
      ],
    ],
    [FLOW],
  ],
  ["db: the uploader reviews", MIG, [["if c.uploader_id = new.reviewer_id then", "if false then"]], [FLOW]],
  [
    "db: a review without the role",
    MIG,
    [
      [
        "if not exists (select 1 from principal p join principal_role r",
        "if false and not exists (select 1 from principal p join principal_role r",
      ],
    ],
    [FLOW],
  ],
  [
    "db: publication without an approving review",
    MIG,
    [
      [
        "if not exists (select 1 from contribution_review r",
        "if false and not exists (select 1 from contribution_review r",
      ],
    ],
    [FLOW],
  ],
  [
    "db: publication of an unparsed or quarantined version",
    MIG,
    [
      [
        "raise exception 'publication needs a successfully parsed current version' using errcode = '23514';",
        "null;",
      ],
    ],
    [FLOW],
  ],
  [
    "db: a contribution created already published",
    MIG,
    [
      [
        "if new.status <> 'draft' or new.current_version <> 0 or new.metadata_revision <> 0 then",
        "if false then",
      ],
    ],
    [FLOW],
  ],
  [
    "db: a contributed artifact leaves before publication",
    MIG,
    [
      [
        "if old.contribution_id is not null and new.contribution_id is distinct from old.contribution_id then",
        "if false then",
      ],
    ],
    [FLOW],
  ],
  [
    "db: rights granted on a contributed artifact",
    MIG,
    [
      [
        "if new.decision = 'granted' and new.artifact_id is not null and exists (",
        "if false and new.decision = 'granted' and new.artifact_id is not null and exists (",
      ],
    ],
    [FLOW],
  ],
  // Processing: an unpublished contribution is parsed on its recorded consent, not on rights grants.
  [
    "parse: contribution consent not used",
    PJOB,
    [['if (owner.kind === "contribution") {', "if (false) {"]],
    [FLOW],
  ],
  // The web app.
  [
    "web: forms from another site accepted",
    WEBLIB,
    [["return origin !== null && origin === siteOrigin(request);", "return true;"]],
    ["--test-name-pattern=forms from another site", WEB],
    true,
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, { ...options, encoding: "utf8", timeout: 900_000, shell: cmd === "npm" });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const buildWeb = () => {
  const b = run("npm", ["run", "build:web"]);
  if (b.status !== 0) throw new Error(`web build failed:\n${b.stdout}\n${b.stderr}`);
};

const files = [...new Set(MUTATIONS.map((m) => m[1]))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();
console.log(
  `# M04-T06 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T06 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);

const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
for (const [name, file, edits, tests, web] of chosen) {
  const original = readFileSync(file, "utf8");
  const counts = edits.map(([find]) => original.split(find).length - 1);
  if (counts.some((c) => c !== 1)) {
    console.log(`${name.padEnd(54)} -> NOT APPLIED (pattern counts ${counts.join(",")})`);
    survived++;
    continue;
  }
  let result;
  try {
    writeFileSync(
      file,
      edits.reduce((text, [find, replace]) => text.replace(find, () => replace), original),
    );
    if (web) buildWeb();
    const started = Date.now();
    result = run(process.execPath, ["--test", "--test-force-exit", ...tests]);
    result.seconds = Math.round((Date.now() - started) / 1000);
  } finally {
    writeFileSync(file, original);
    if (web) buildWeb(); // no mutated build is left behind
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const which = tests
    .filter((t) => !t.startsWith("--"))
    .map((t) => t.replace(`${T}/`, "").replace("packages/web/", "web/"))
    .join(" + ");
  const first = /^\s*✖ (.+?) \(\d[\d.]*ms\)$/m.exec(result.stdout ?? "")?.[1] ?? "";
  console.log(
    `${name.padEnd(54)} -> ${which}: exit ${result.status}, ${failed} failed, ${result.seconds} s${result.error ? `, ${result.error.code ?? result.error.message}` : ""}  ${caught ? "CAUGHT" : "SURVIVED"}${first ? `\n    first failing test: ${first}` : ""}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
console.log(`# files byte-identical after the run: ${restored}`);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored ? 0 : 1;
