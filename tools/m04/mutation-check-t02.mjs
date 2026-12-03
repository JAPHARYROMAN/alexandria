// M04-T02 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// The T02 invariants: an original is never replaced by other bytes; bytes are checked on the way in
// and on every read; a bad or missing copy is never served, is recorded and is rewritten from a good
// copy; status changes only on evidence; storing needs permission and a granted acquire decision;
// the stored record is complete; the fixity log is append-only. Each mutant applies one or more exact
// replacements (each pattern must occur exactly once), runs the named tests and restores the
// original bytes. Run with ALEXANDRIA_TEST_S3 set, or the S3 mutants cannot be caught (they are
// then reported as SURVIVED).
//   node tools/m04/mutation-check-t02.mjs [name filter] > verification/evidence/M04/storage-mutation-checks.txt
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const T = "packages/core/test/storage";
const STORE_T = `${T}/object-store.test.ts`;
const ART_T = `${T}/artifacts.test.ts`;
const S = "packages/core/src/storage";
const FS = `${S}/fs-store.ts`;
const S3 = `${S}/s3-store.ts`;
const OBJ = `${S}/object-store.ts`;
const ART = `${S}/artifacts.ts`;
const MIG = "db/migrations/0012_m04_artifact_storage.sql";
// 0013 (M04-T03) replaced 0012's stored-record check with one that exempts derivatives.
const MIG13 = "db/migrations/0013_m04_parsed_derivatives.sql";
// M04-T06 (migration 0014) recreated artifact_original_uq with the contribution as a third owner;
// the live index is defined there, so its mutant edits 0014 (editing 0012 had become equivalent).
const MIG14 = "db/migrations/0014_m04_staff_contributions.sql";

/** [name, file, [[find, replace], ...], tests] */
const MUTATIONS = [
  ["fs: conditional write replaces", FS, [["if (options.ifAbsent) {", "if (false) {"]], [STORE_T]],
  [
    "fs: bytes not checked against sha256",
    FS,
    [["if (sha256Hex(bytes) !== options.sha256)", "if (false)"]],
    [STORE_T],
  ],
  [
    "fs: create is not exclusive (rename, not link)",
    FS,
    [["await link(tmp, target);", "await rename(tmp, target);"]],
    [STORE_T],
  ],
  ["keys: '..' allowed", OBJ, [['key.includes("..") ||', ""]], [STORE_T]],
  [
    "size: empty object accepted",
    OBJ,
    [["if (bytes.byteLength === 0) throw", "if (false) throw"]],
    [STORE_T],
  ],
  [
    "s3: conditional write replaces",
    S3,
    [['if (options.ifAbsent) headers["if-none-match"] = "*";', ""]],
    [STORE_T],
  ],
  [
    "s3: bytes not checked on the way in",
    S3,
    [
      ['"x-amz-checksum-sha256": Buffer.from(options.sha256, "hex").toString("base64"),', ""],
      ["payloadSha256: options.sha256 }", 'payloadSha256: "UNSIGNED-PAYLOAD" }'],
    ],
    [STORE_T],
  ],
  [
    "s3: missing key read as an error",
    S3,
    [
      [
        "if (res.status === 404) {\n      await res.arrayBuffer();\n      return null;",
        "if (false) {\n      await res.arrayBuffer();\n      return null;",
      ],
    ],
    [STORE_T],
  ],
  ["store: permission not checked", ART, [['authorize(actor, "artifact.store");', ""]], [ART_T]],
  ["store: acquire decision not checked", ART, [["if (!rights.allowed) throw", "if (false) throw"]], [ART_T]],
  [
    "store: write not read back",
    ART,
    [
      [
        "let check = (await checkCopy(store, key, sha256, context)).check;",
        'let check: Check = { store: store.name, context, observed: sha256, outcome: "ok" };',
      ],
    ],
    [ART_T],
  ],
  [
    "store: damaged object under the key kept",
    ART,
    [['if (!created && check.outcome !== "ok") {', "if (false) {"]],
    [ART_T],
  ],
  ["store: concurrent duplicate is an error", ART, [['=== "23505"', '=== "no-such-code"']], [ART_T]],
  [
    "store: no work.changed event",
    ART,
    [['{ change: "artifact_stored", artifactId: id }', '{ change: "other", artifactId: id }']],
    [ART_T],
  ],
  ["read: hash not compared", ART, [["return observed === expected", "return true"]], [ART_T]],
  [
    "read: withdrawn served",
    ART,
    [['if (a.lifecycle_status === "withdrawn") throw', "if (false) throw"]],
    [ART_T],
  ],
  ["read: bad copies not rewritten", ART, [['if (b.outcome === "error") continue;', "continue;"]], [ART_T]],
  [
    "read: failures not logged",
    ART,
    [
      [
        'if (context === "scan" || r.check.outcome !== "ok") checks.push(r.check);',
        'if (context === "scan") checks.push(r.check);',
      ],
    ],
    [ART_T],
  ],
  [
    "status: changed without evidence",
    ART,
    [
      [
        'const evidence = good || (bad.length > 0 && bad.every((b) => b.outcome !== "error"));',
        "const evidence = true;",
      ],
    ],
    [ART_T],
  ],
  [
    "status: damaged reported as missing",
    ART,
    [['bad.some((b) => b.outcome === "mismatch") ? "damaged" : "missing"', '"missing"']],
    [ART_T],
  ],
  [
    "scan: stops at the first good copy",
    ART,
    [['verifyAndRepair(db, stores, a, "scan", true)', 'verifyAndRepair(db, stores, a, "scan", false)']],
    [ART_T],
  ],
  ["scan: includes withdrawn", ART, [["and a.lifecycle_status <> 'withdrawn'", ""]], [ART_T]],
  [
    "db: fixity log editable",
    MIG,
    [["raise exception 'fixity_event is append-only';", "return null;"]],
    [ART_T],
  ],
  ["db: stored record may lack rights", MIG13, [["and acquisition_rights is not null)", ")"]], [ART_T]],
  [
    "db: same bytes stored twice for one owner",
    MIG14,
    [["create unique index artifact_original_uq", "create index artifact_original_uq"]],
    [ART_T],
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, { ...options, encoding: "utf8", timeout: 900_000 });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const files = [...new Set(MUTATIONS.map((m) => m[1]))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();
console.log(
  `# M04-T02 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T02 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);
console.log(
  `# S3-compatible server: ${process.env.ALEXANDRIA_TEST_S3 ? "yes (ALEXANDRIA_TEST_S3)" : "NOT SET: S3 tests skip"}`,
);

const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
for (const [name, file, edits, tests] of chosen) {
  const original = readFileSync(file, "utf8");
  const counts = edits.map(([find]) => original.split(find).length - 1);
  if (counts.some((c) => c !== 1)) {
    console.log(`${name.padEnd(46)} -> NOT APPLIED (pattern counts ${counts.join(",")})`);
    survived++;
    continue;
  }
  let result;
  try {
    writeFileSync(
      file,
      edits.reduce((text, [find, replace]) => text.replace(find, replace), original),
    );
    // --test-force-exit: a test that fails part-way can leave a handle open; the run must still end
    // with its tally (one run of this file hung three mutants until the outer timeout).
    const started = Date.now();
    result = run(process.execPath, ["--test", "--test-force-exit", ...tests]);
    result.seconds = Math.round((Date.now() - started) / 1000);
  } finally {
    writeFileSync(file, original);
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const which = tests.map((t) => t.replace(`${T}/`, "")).join(" + ");
  const first = /^\s*✖ (.+?) \(\d[\d.]*ms\)$/m.exec(result.stdout ?? "")?.[1] ?? "";
  console.log(
    `${name.padEnd(46)} -> ${which}: exit ${result.status}, ${failed} failed, ${result.seconds} s${result.error ? `, ${result.error.code ?? result.error.message}` : ""}  ${caught ? "CAUGHT" : "SURVIVED"}${first ? `\n    first failing test: ${first}` : ""}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
console.log(`# files byte-identical after the run: ${restored}`);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored ? 0 : 1;
