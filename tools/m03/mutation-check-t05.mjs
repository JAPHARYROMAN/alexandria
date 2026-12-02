// M03-T05 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// Each mutant replaces exactly one occurrence of `find` in `file`, runs its tests and restores the
// original bytes. Core mutants run the named core test file; web mutants rebuild the web app
// (`npm run build:web`) and run the web state tests (packages/web/e2e). Unlike tools/m02, it runs on
// a dirty tree (T05 is checked before it is committed) and instead verifies that every touched file
// is byte-identical afterwards, then rebuilds the web app from the restored sources.
//   node tools/m03/mutation-check-t05.mjs [name filter] > verification/evidence/M03/web-mutation-checks.txt
// (web mutants build with `node next-cli.mjs build` in packages/web, the same build as `npm run build:web`)
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const PASSPORT_TEST = "packages/core/test/catalogue/passport.test.ts";
const QUERY_TEST = "packages/core/test/search/query.test.ts";
const WEB = "web";
const PASSPORT = "packages/core/src/catalogue/passport.ts";
const QUERY = "packages/core/src/search/query.ts";
const HTTP = "packages/core/src/api/http.ts";
const PAGE = "packages/web/app/page.tsx";
const WORK = "packages/web/app/works/[id]/page.tsx";
const UI = "packages/web/app/ui.tsx";
const API = "packages/web/lib/api.ts";

const MUTATIONS = [
  // Core: the passport and its route.
  [
    "passport: content hashes claimed known",
    PASSPORT,
    'content_hashes: missing(\n        "not_held",',
    'content_hashes: known([]) ?? missing(\n        "not_held",',
    PASSPORT_TEST,
  ],
  [
    "passport: rights reported allowed",
    PASSPORT,
    "rights.push({ action, allowed: e.allowed,",
    "rights.push({ action, allowed: true,",
    PASSPORT_TEST,
  ],
  [
    "passport: source hash dropped",
    PASSPORT,
    "record_sha256: r.raw_sha256,",
    'record_sha256: "",',
    PASSPORT_TEST,
  ],
  [
    "passport: retrieval time is now",
    PASSPORT,
    "retrieved_at: new Date(r.observed_at).toISOString(),",
    "retrieved_at: new Date().toISOString(),",
    PASSPORT_TEST,
  ],
  [
    "passport: missing creators silently empty",
    PASSPORT,
    'creators: orUnknown(doc.creators, "The sources do not name a creator."),',
    "creators: known(doc.creators),",
    PASSPORT_TEST,
  ],
  [
    "passport: superseded assessments shown",
    PASSPORT,
    "where work_id = $1 and superseded_by is null order by",
    "where work_id = $1 order by",
    PASSPORT_TEST,
  ],
  [
    "passport: invalid id not rejected",
    PASSPORT,
    'if (!UUID.test(workId)) return { kind: "not_found" };',
    "",
    PASSPORT_TEST,
  ],
  [
    "route: merged work without moved_to",
    HTTP,
    "                  found.into,\n                );",
    "                );",
    PASSPORT_TEST,
  ],
  [
    "route: unknown parameter accepted",
    HTTP,
    "for (const name of url.searchParams.keys())",
    "for (const name of [] as string[])",
    PASSPORT_TEST,
  ],
  // Core: D-09 and the result source fields.
  [
    "search: approximate-only notice never given",
    QUERY,
    "rows[0]?.exact === 0",
    "rows[0]?.exact === -1",
    QUERY_TEST,
  ],
  [
    "search: source name is the id",
    QUERY,
    "source_name: names.get(s.sourceId) ?? s.sourceId,",
    "source_name: s.sourceId,",
    QUERY_TEST,
  ],
  ["search: record kind dropped", QUERY, "record_kind: s.recordKind,", 'record_kind: "work",', QUERY_TEST],
  // Web: states.
  [
    "web: unreachable API shown as no results",
    API,
    '    return {\n      kind: "error",\n      status: null,',
    '    return {\n      kind: "ok", body: { results: [], external_results: [], coverage: [], explanation: null, total_matches: 0, next_cursor: null, partial_coverage: false } as T,\n      status: null,',
    WEB,
  ],
  [
    "web: unreadable answer shown as success",
    API,
    '      kind: "error",\n      status: res.status,\n      code: "bad_response",',
    '      kind: "ok", body: {} as T,\n      status: res.status,\n      code: "bad_response",',
    WEB,
  ],
  [
    "web: every failure called an invalid search",
    UI,
    "const invalid = failure.status === 400;",
    "const invalid = true;",
    WEB,
  ],
  ["web: check-again link not offered", PAGE, "{timedOut.length > 0 ? (", "{false ? (", WEB],
  ["web: explanation not shown", PAGE, "{page.explanation ? (", "{false ? (", WEB],
  ["web: external results not shown", PAGE, "{page.external_results.length > 0 ? (", "{false ? (", WEB],
  [
    "web: external results not labelled",
    PAGE,
    '<span className="label label-accent">Not held by this library</span>',
    "",
    WEB,
  ],
  [
    "web: edition records listed, not counted",
    PAGE,
    "{workRecords(r.sources).map((s, i) => (",
    "{r.sources.map((s, i) => (",
    WEB,
  ],
  [
    "web: missing fields shown blank",
    UI,
    "{MISSING_LABEL[field.status] ?? field.status}. {field.note}",
    "",
    WEB,
  ],
  [
    "web: provenance hash not shown",
    WORK,
    '<td className="hash">{s.record_sha256}</td>',
    '<td className="hash" />',
    WEB,
  ],
  [
    "web: merged work treated as not found",
    WORK,
    "if (found.status === 404 && found.movedTo)",
    "if (found.status === 404 && found.movedTo && false)",
    WEB,
  ],
  [
    "web: API failure on a work page is a 404",
    WORK,
    "if (found.status === 404) notFound();",
    "notFound();",
    WEB,
  ],
  [
    "web: filters not forwarded",
    API,
    "for (const key of SEARCH_KEYS) {",
    'for (const key of ["q", "cursor"] as const) {',
    WEB,
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, {
    ...options,
    encoding: "utf8",
    timeout: 600_000,
  });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const files = [...new Set(MUTATIONS.map((m) => m[1]))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();

console.log(
  `# M03-T05 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T05 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed or cancelled test.",
);
console.log(
  "# Core mutants run one core test file; web mutants rebuild the web app and run packages/web/e2e.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);
const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
for (const [name, file, find, replace, test] of chosen) {
  const original = readFileSync(file, "utf8");
  const count = original.split(find).length - 1;
  if (count !== 1) {
    console.log(`${name.padEnd(52)} -> NOT APPLIED (pattern found ${count} times)`);
    survived++;
    continue;
  }
  let result;
  let note = "";
  try {
    writeFileSync(file, original.replace(find, replace));
    if (test === WEB) {
      const build = run(process.execPath, ["next-cli.mjs", "build"], { cwd: "packages/web" });
      if (build.status !== 0) note = " (build failed)";
      result =
        build.status !== 0 ? build : run(process.execPath, ["--test", "packages/web/e2e/pages.test.ts"]);
    } else result = run(process.execPath, ["--test", test]);
  } finally {
    writeFileSync(file, original);
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  // Caught only when tests ran and some failed: a mutant that stops the build or the file from
  // loading fails without any test having caught it.
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const where = test === WEB ? "web e2e" : test.replace("packages/core/test/", "");
  console.log(
    `${name.padEnd(52)} -> ${where} exit ${result.status}, ${failed} failed${note}  ${caught ? "CAUGHT" : "SURVIVED"}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
const rebuild = chosen.some((m) => m[4] === WEB)
  ? run(process.execPath, ["next-cli.mjs", "build"], { cwd: "packages/web" }).status === 0
  : true;
console.log(
  `# files byte-identical after the run: ${restored}; web app rebuilt from restored sources: ${rebuild}`,
);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored && rebuild ? 0 : 1;
