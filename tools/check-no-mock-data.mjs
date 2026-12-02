// M03-T05 gate: the web app shows only what the API answers. Fails (exit 1) when app code
// (packages/web/app, packages/web/lib and the Next.js config) contains words that mark made-up data,
// imports test fixtures, test helpers or data files, or declares a literal array of records.
// It cannot prove a value is real; it stops the usual ways invented results reach a page.
// Usage: node tools/check-no-mock-data.mjs [root]   (root defaults to the repository root)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? join(import.meta.dirname, "..");
const SCAN = ["packages/web/app", "packages/web/lib", "packages/web/next.config.mjs"];
const EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs|json)$/;

const WORDS = ["mock", "mocked", "mocks", "sample", "samples", "lorem", "ipsum", "fake", "faker", "dummy"]
  .concat(["stub", "stubbed", "seed", "seeded"])
  .flatMap((w) => [w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()]);
const RULES = [
  {
    // Also inside identifiers: MOCK_WORK, mockResults, sample_data, fakeWorks.
    name: "made-up data word",
    pattern: new RegExp(`(?<![A-Za-z])(${WORDS.join("|")})(?![a-z])`),
  },
  {
    name: "fixture or test import",
    pattern: /from\s+["'][^"']*(fixture|\/test\/|\/e2e\/|__mocks__)[^"']*["']/,
  },
  { name: "data file import", pattern: /from\s+["'][^"']*\.(json|csv|ya?ml)["']/ },
  {
    name: "literal array of records",
    pattern: /(results|works|editions|sources|records|items)\s*[:=]\s*\[\s*\{/,
  },
];

function files(path) {
  const full = join(root, path);
  let st;
  try {
    st = statSync(full);
  } catch {
    return [];
  }
  if (st.isFile()) return EXTENSIONS.test(path) ? [path] : [];
  return readdirSync(full).flatMap((name) => files(join(path, name)));
}

const scanned = SCAN.flatMap(files);
const findings = [];
for (const file of scanned) {
  const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of RULES)
      if (rule.pattern.test(line))
        findings.push(`${relative(root, join(root, file))}:${i + 1}: ${rule.name}: ${line.trim()}`);
  });
}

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
