// M03-T06 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// Each mutant replaces exactly one occurrence of `find` in `file`, rebuilds the web app when the
// file is part of it, runs the named web test files and restores the original bytes. Runs on a dirty
// tree (T06 is checked before it is committed); every touched file must be byte-identical afterwards,
// and the web app is rebuilt from the restored sources.
//   node tools/m03/mutation-check-t06.mjs [name filter] > verification/evidence/M03/accessibility-mutation-checks.txt
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const E2E = "packages/web/e2e";
const A11Y = `${E2E}/accessibility.test.ts`;
const CONTRAST = `${E2E}/contrast.test.ts`;
const PAGES = `${E2E}/pages.test.ts`;
const CSS = "packages/web/app/globals.css";
const LAYOUT = "packages/web/app/layout.tsx";
const PAGE = "packages/web/app/page.tsx";
const WORK = "packages/web/app/works/[id]/page.tsx";
const PROXY = "packages/web/proxy.ts";
const PAIRS = `${E2E}/contrast-pairs.ts`;

/** [name, file, find, replace, tests] — files under packages/web/app or proxy.ts trigger a rebuild. */
const MUTATIONS = [
  [
    "D-11: proxy lets a missing work through",
    PROXY,
    'if (found.kind === "error" && found.status === 404 && !found.movedTo)',
    "if (false)",
    [A11Y, PAGES],
  ],
  ["focus ring removed", CSS, "  outline: var(--focus-ring);", "  outline: none;", [A11Y]],
  [
    "focus ring colour near the page colour",
    CSS,
    "--color-focus: #1b2a41;",
    "--color-focus: #e6dcc6;",
    [CONTRAST, A11Y],
  ],
  ["skip link target missing", LAYOUT, '<main id="main">', "<main>", [A11Y]],
  [
    "search field unlabelled",
    PAGE,
    '<label htmlFor="q">Search the catalogue</label>',
    "<p>Search the catalogue</p>",
    [A11Y],
  ],
  ["page language missing", LAYOUT, '<html lang="en">', "<html>", [A11Y]],
  [
    "zoom disabled",
    LAYOUT,
    "export default function RootLayout",
    "export const viewport = { maximumScale: 1, userScalable: false };\n\nexport default function RootLayout",
    [A11Y],
  ],
  [
    "muted text too light",
    CSS,
    "--color-ink-muted: #4a5568;",
    "--color-ink-muted: #8a94a3;",
    [CONTRAST, A11Y],
  ],
  [
    "metadata text in the border colour",
    CSS,
    "gap: var(--space-1) var(--space-4);\n  color: var(--color-ink-muted);",
    "gap: var(--space-1) var(--space-4);\n  color: var(--color-border);",
    [A11Y],
  ],
  [
    "placeholder in the border colour",
    CSS,
    "::placeholder {\n  color: var(--color-ink-muted);",
    "::placeholder {\n  color: var(--color-border);",
    [A11Y],
  ],
  [
    "wide tables stretch the page (no reflow)",
    CSS,
    ".table-scroll {\n  overflow-x: auto;\n}",
    ".table-scroll {\n  overflow-x: visible;\n}\n.table-scroll table {\n  min-width: 40rem;\n}",
    [A11Y],
  ],
  ["work page error without a level-1 heading", WORK, 'heading="h1"', 'heading="h2"', [A11Y]],
  [
    "result headings skip a level",
    PAGE,
    '<h2 id="results-heading">In this library</h2>',
    '<h4 id="results-heading">In this library</h4>',
    [A11Y],
  ],
  [
    "source record not a link on the work page",
    WORK,
    "                    {s.url ? (\n                      <a href={s.url}>\n                        {s.source_name} {s.external_id}\n                      </a>",
    "                    {s.url ? (\n                      <span>\n                        {s.source_name} {s.external_id}\n                      </span>",
    [A11Y],
  ],
  [
    "accent label pair left out of the table",
    PAIRS,
    '  text("accent", "accent-soft", "accent labels: \'Similar spelling\', \'Not held by this library\'"),\n',
    "",
    [CONTRAST, A11Y],
  ],
  [
    "colour literal in a rule",
    CSS,
    ".label-accent {\n  border-color: var(--color-accent);",
    ".label-accent {\n  border-color: #7a5c12;",
    [CONTRAST],
  ],
  [
    "contrast formula wrong",
    PAIRS,
    "return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);",
    "return (Math.max(x, y) + 0.5) / (Math.min(x, y) + 0.05);",
    [CONTRAST],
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
  `# M03-T06 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T06 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(
  "# Mutants in the web app (app/, proxy.ts) rebuild it first; test-side mutants (e2e/) do not need a build.",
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
