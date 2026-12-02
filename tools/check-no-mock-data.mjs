// M03-T05 gate: the web app shows only what the API answers. Fails (exit 1) when web app code
// contains words that mark made-up data, imports test fixtures, test helpers or data files (statically
// or with import()/require()), or declares a literal array of records. It cannot prove a value is
// real; it stops the usual ways invented results reach a page.
// Since the M03-end review (B-M5): every file under packages/web is scanned except its tests (e2e/),
// build output (.next/), dependencies and two generated files; a file of a type the gate does not
// read fails the check; and the rules see the whole file, so an array split over lines (as the
// formatter writes it) is caught. The planted variants it must catch are a test:
// packages/web/e2e/no-mock-gate.test.ts.
// Usage: node tools/check-no-mock-data.mjs [root]   (root defaults to the repository root)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? join(import.meta.dirname, "..");
const WEB = "packages/web";
const SKIP_DIRS = new Set(["e2e", ".next", "node_modules"]);
/** Written by Next.js and TypeScript, not by hand (both git-ignored). */
const GENERATED = new Set([`${WEB}/next-env.d.ts`, `${WEB}/tsconfig.tsbuildinfo`]);
const READ = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|css)$/;

const WORDS = ["mock", "mocked", "mocks", "sample", "samples", "lorem", "ipsum", "fake", "faker", "dummy"]
  .concat(["stub", "stubbed", "seed", "seeded"])
  .flatMap((w) => [w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()]);
const TEST_PATH = String.raw`[^"'\x60]*(fixture|\/test\/|\/e2e\/|__mocks__)[^"'\x60]*`;
const DATA_PATH = String.raw`[^"'\x60]*\.(json|csv|ya?ml)`;
const RULES = [
  {
    // Also inside identifiers: MOCK_WORK, mockResults, sample_data, fakeWorks.
    name: "made-up data word",
    pattern: new RegExp(`(?<![A-Za-z])(${WORDS.join("|")})(?![a-z])`, "g"),
  },
  {
    name: "fixture or test import",
    pattern: new RegExp(
      String.raw`(from\s+|import\s*\(\s*|require\s*\(\s*)["'\x60]${TEST_PATH}["'\x60]`,
      "g",
    ),
  },
  {
    name: "data file import",
    pattern: new RegExp(
      String.raw`(from\s+|import\s*\(\s*|require\s*\(\s*)["'\x60]${DATA_PATH}["'\x60]`,
      "g",
    ),
  },
  {
    // Any array whose first element is an object literal, assigned, returned or passed, on one line
    // or across lines, in code. The app has none: every list it shows comes from the API. (Config
    // JSON such as tsconfig's plugins is not code; a JSON data file reaches a page only through an
    // import, which the rules above catch.)
    name: "literal array of records",
    codeOnly: true,
    pattern: /([=:(,?]|\breturn|=>)\s*\[\s*\{/g,
  },
];

const findings = [];
const scanned = [];

function walk(path) {
  const full = join(root, path);
  let st;
  try {
    st = statSync(full);
  } catch {
    return;
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(full)) if (!SKIP_DIRS.has(name)) walk(`${path}/${name}`);
    return;
  }
  if (GENERATED.has(path)) return;
  if (!READ.test(path)) {
    findings.push(
      `${path}: a file type this check does not read (add a rule for it, or move it out of the app)`,
    );
    return;
  }
  scanned.push(path);
  const text = readFileSync(full, "utf8");
  for (const rule of RULES) {
    if (rule.codeOnly && /\.(json|css)$/.test(path)) continue;
    for (const m of text.matchAll(rule.pattern)) {
      const line = text.slice(0, m.index).split("\n").length;
      const source = text.split("\n")[line - 1]?.trim() ?? "";
      findings.push(`${relative(root, full).replaceAll("\\", "/")}:${line}: ${rule.name}: ${source}`);
    }
  }
}

walk(WEB);

if (scanned.length === 0) {
  console.error("check-no-mock-data: no app files found to scan; refusing to pass an empty check");
  process.exit(1);
}
if (findings.length > 0) {
  console.error(`check-no-mock-data: ${findings.length} finding(s) in ${scanned.length} app files:`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`check-no-mock-data: ${scanned.length} app files scanned, no made-up data found`);
