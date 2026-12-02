// M03-T07 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// The T07 invariants: a source outage is a visible partial-source warning with check again, never an
// error or "not found there"; a count of matches only ever stands above a working result list
// (AX-106.03). Each mutant replaces exactly one occurrence of `find` in `file`, rebuilds the web app
// when the file is part of it, runs the named test files and restores the original bytes. Core
// mutants need no build: the test harness serves the API in-process from the core sources.
//   node tools/m03/mutation-check-t07.mjs [name filter] > verification/evidence/M03/journey-mutation-checks.txt
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const E2E = "packages/web/e2e";
const A11Y = `${E2E}/accessibility.test.ts`;
const PAGES = `${E2E}/pages.test.ts`;
const HARNESS = `${E2E}/harness.ts`;
const PAGE = "packages/web/app/page.tsx";
const FEDERATION = "packages/core/src/search/federation.ts";
const PROXY = "packages/web/proxy.ts";

/** [name, file, find, replace, tests] — files under packages/web/app or proxy.ts trigger a rebuild. */
const MUTATIONS = [
  [
    "outage: no check-again link",
    PAGE,
    '(c) => c.status === "timed_out" || c.status === "failed"',
    '(c) => c.status === "timed_out"',
    [PAGES, A11Y],
  ],
  [
    "outage: classed as not retryable",
    FEDERATION,
    'say(\n        "failed",',
    'say(\n        "not_supported",',
    [PAGES, A11Y],
  ],
  [
    "outage: explanation not shown",
    PAGE,
    "<p>{page.explanation.message}</p>",
    "<p>No works match.</p>",
    [PAGES, A11Y],
  ],
  [
    "outage: warning in the HTML but not on screen",
    PAGE,
    '<div className="notice" role="status">',
    '<div className="notice" role="status" hidden>',
    [A11Y],
  ],
  ["outage: harness simulates none (503)", HARNESS, 'if (this.outage === "503")', "if (false)", [PAGES]],
  ["outage: harness simulates none (reset)", HARNESS, 'if (this.outage === "reset")', "if (false)", [PAGES]],
  ["AX-106.03: count shown without results", PAGE, "{page.results.length > 0 ? (", "{true ? (", [PAGES]],
  [
    "AX-106.03: count above broken result links",
    PAGE,
    // The placeholder is split so the pattern is not read as a template.
    ["<a href={`/works/$", "{r.work_id}`}>"].join(""),
    ["<a href={`/works/$", "{r.work_id}x`}>"].join(""),
    [PAGES],
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, { ...options, encoding: "utf8", timeout: 900_000 });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const inApp = (file) => file.startsWith("packages/web/app/") || file === PROXY;
const build = () => run(process.execPath, ["next-cli.mjs", "build"], { cwd: "packages/web" });

const files = [...new Set(MUTATIONS.map((m) => m[1]))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();
console.log(
  `# M03-T07 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T07 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(
  "# Mutants in the web app (app/, proxy.ts) rebuild it first; test-side (e2e/) and core mutants do not need a build.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);

const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
let built = true; // the build on disk matches the sources (the caller built before running)
for (const [name, file, find, replace, tests] of chosen) {
  const original = readFileSync(file, "utf8");
  const count = original.split(find).length - 1;
  if (count !== 1) {
    console.log(`${name.padEnd(48)} -> NOT APPLIED (pattern found ${count} times)`);
    survived++;
    continue;
  }
  let result;
  let note = "";
  try {
    writeFileSync(file, original.replace(find, replace));
    if (inApp(file)) {
      built = false;
      const b = build();
      if (b.status !== 0) note = " (build failed)";
      result = b.status !== 0 ? b : run(process.execPath, ["--test", ...tests]);
    } else {
      if (!built) {
        if (build().status !== 0) throw new Error("rebuild from restored sources failed");
        built = true;
      }
      result = run(process.execPath, ["--test", ...tests]);
    }
  } finally {
    writeFileSync(file, original);
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const which = tests.map((t) => t.replace(`${E2E}/`, "")).join(" + ");
  // The spec reporter lists each failing test as "✖ <name> (<n>ms)".
  const first = /^✖ (.+?) \(\d[\d.]*ms\)$/m.exec(result.stdout ?? "")?.[1] ?? "";
  console.log(
    `${name.padEnd(48)} -> ${which}: exit ${result.status}, ${failed} failed${note}  ${caught ? "CAUGHT" : "SURVIVED"}${first ? `\n    first failing test: ${first}` : ""}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
const rebuilt = built || build().status === 0;
console.log(
  `# files byte-identical after the run: ${restored}; web app rebuilt from restored sources: ${rebuilt}`,
);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored && rebuilt ? 0 : 1;
