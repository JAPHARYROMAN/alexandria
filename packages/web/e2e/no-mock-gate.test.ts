// The no-mock gate (tools/check-no-mock-data.mjs, M03-T05) must catch the usual ways invented
// results reach a page. Each variant is planted in a copy of the web app in a temporary root; the
// unchanged copy must pass. M03-end review B-M5: the gate missed proxy.ts, new folders, .mts files,
// arrays split over lines, other array names and import() of fixtures; those variants are here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const GATE = join(WEB, "..", "..", "tools", "check-no-mock-data.mjs");
const SKIP = new Set(["e2e", ".next", "node_modules"]);

function gate(root: string): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [GATE, root], { encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** A copy of the web app (without tests, build output or dependencies) under <root>/packages/web. */
function copy(): string {
  const root = mkdtempSync(join(tmpdir(), "alexandria-gate-"));
  cpSync(WEB, join(root, "packages", "web"), {
    recursive: true,
    filter: (src) => !SKIP.has(src.slice(WEB.length + 1).split(/[\\/]/)[0] ?? ""),
  });
  return root;
}

const app = (root: string, file: string) => join(root, "packages", "web", file);
const plant = (file: string, text: string) => (root: string) => {
  mkdirSync(dirname(app(root, file)), { recursive: true });
  appendFileSync(app(root, file), `\n${text}\n`);
};

const VARIANTS: Array<[string, (root: string) => void]> = [
  // The nine of M03-T05.
  ["literal results array", plant("app/page.tsx", 'export const results = [{ title: "Invented" }];')],
  ["fixture import", plant("app/page.tsx", 'import x from "../../core/test/discovery/fixtures/work.ts";')],
  [".json import", plant("app/page.tsx", 'import data from "./data.json";')],
  ["'sample results' comment", plant("app/page.tsx", "// sample results until the API is ready")],
  ["MOCK_WORK", plant("lib/format.ts", "export const MOCK_WORK = 1;")],
  ["mockResults", plant("lib/format.ts", "export const mockResults = 1;")],
  ["fakeWorks", plant("lib/format.ts", "export const fakeWorks = 1;")],
  ["works array opened on one line", plant("lib/format.ts", 'export const works = [ {\n  title: "x" } ];')],
  ["SampleData", plant("lib/format.ts", "export type SampleData = string;")],
  // The M03-end review's (B-M5).
  ["made-up word in proxy.ts", plant("proxy.ts", "export const MOCK_WORKS = 1;")],
  [
    "results array split over lines",
    plant("app/page.tsx", 'export const results = [\n  {\n    title: "Invented",\n  },\n];'),
  ],
  ["array of records under another name", plant("app/page.tsx", 'const shown = [{ title: "Invented" }];')],
  [
    "import() of a fixture",
    plant("app/page.tsx", 'const f = await import("../../core/test/discovery/fixtures/x.json");'),
  ],
  ["require() of a data file", plant("lib/api.ts", 'const w = require("./works.json");')],
  ["a new components folder", plant("components/Results.tsx", "export const mockResults = 1;")],
  ["an .mts file", plant("lib/data.mts", "export const sampleResults = 1;")],
  ["a file type the gate does not read", (root) => writeFileSync(app(root, "app/works.txt"), "Invented\n")],
];

test("the no-mock gate passes the web app as it is, and fails on every planted variant", () => {
  const control = copy();
  try {
    const r = gate(control);
    assert.equal(r.status, 0, r.out);
  } finally {
    rmSync(control, { recursive: true, force: true });
  }
  for (const [name, apply] of VARIANTS) {
    const root = copy();
    try {
      apply(root);
      const r = gate(root);
      assert.equal(r.status, 1, `${name} was not caught:\n${r.out}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("the no-mock gate refuses to pass when it finds nothing to scan", () => {
  const empty = mkdtempSync(join(tmpdir(), "alexandria-gate-"));
  try {
    assert.equal(gate(empty).status, 1);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
