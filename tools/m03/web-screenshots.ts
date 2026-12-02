// M03-T05 visual evidence: screenshots of the web app at 375, 768 and 1440 px wide, taken from the
// production build (`npm run build:web` first) in front of the core API on the M03 working set.
//
//   DATABASE_URL=postgres://…/alexandria_m03_working node tools/m03/web-screenshots.ts <out dir>
//
// The API runs in this process with federation off (no request leaves the machine); the web app runs
// with `next start`; Chromium is driven by Playwright. Pages: the empty search page, a results page,
// an approximate-only results page and the first result's work page. Writes <name>-<width>.png and
// manifest.json (query, work id, viewport, page width, sha256 of each image, versions); it fails when a page is
// wider than its viewport. VISUAL EVIDENCE ONLY:
// the behaviour is verified by packages/web/e2e, not by these images.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";
import { createApiServer } from "../../packages/core/src/api/http.ts";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import type { FederatedPage } from "../../packages/core/src/search/federation.ts";

const out = process.argv[2];
if (!out || !process.env.DATABASE_URL) {
  console.error("usage: DATABASE_URL=<working set> node tools/m03/web-screenshots.ts <out dir>");
  process.exit(2);
}
const WIDTHS = [375, 768, 1440] as const;
const HEIGHT: Record<number, number> = { 375: 812, 768: 1024, 1440: 900 };
const QUERY = "principia";
const APPROXIMATE_QUERY = "canterbery tales";
const ROOT = join(import.meta.dirname, "../..");
const WEB = join(ROOT, "packages/web");

const db = await openFromEnv();
const api = createApiServer({ db, federation: null, log: () => {} });
await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;

const probe = createServer();
await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
const port = (probe.address() as AddressInfo).port;
await new Promise((r) => probe.close(r));
const web = `http://127.0.0.1:${port}`;
const next = spawn(
  process.execPath,
  [join(WEB, "next-cli.mjs"), "start", "-p", String(port), "-H", "127.0.0.1"],
  {
    cwd: WEB,
    env: { ...process.env, ALEXANDRIA_API_URL: apiUrl },
    stdio: "inherit",
  },
);

try {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await (await fetch(web)).arrayBuffer();
      break;
    } catch {
      if (Date.now() > deadline) throw new Error("next start did not answer");
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  const results = (await (
    await fetch(`${apiUrl}/api/v1/search?q=${encodeURIComponent(QUERY)}`)
  ).json()) as FederatedPage;
  const first = results.results[0];
  if (!first) throw new Error(`the working set has no result for "${QUERY}"`);
  const approximate = (await (
    await fetch(`${apiUrl}/api/v1/search?q=${encodeURIComponent(APPROXIMATE_QUERY)}`)
  ).json()) as FederatedPage;
  if (approximate.explanation?.code !== "approximate_only")
    throw new Error(`"${APPROXIMATE_QUERY}" is not an approximate-only search in this working set`);

  const pages = [
    { name: "search-empty", path: "/", note: "search page before a query" },
    { name: "search-results", path: `/?q=${encodeURIComponent(QUERY)}`, note: `results for "${QUERY}"` },
    {
      name: "search-approximate",
      path: `/?q=${encodeURIComponent(APPROXIMATE_QUERY)}`,
      note: `"${APPROXIMATE_QUERY}": only similar spellings (D-09 notice)`,
    },
    { name: "work", path: `/works/${first.work_id}`, note: `work page: ${first.title}` },
  ];

  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const shots: Array<Record<string, unknown>> = [];
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: HEIGHT[width] ?? 900 } });
      const tab = await context.newPage();
      for (const p of pages) {
        const res = await tab.goto(`${web}${p.path}`, { waitUntil: "networkidle" });
        if (res?.status() !== 200) throw new Error(`${p.path}: HTTP ${res?.status()}`);
        // The page must fit its viewport: on a phone, sideways scrolling of the whole page is a defect
        // (a wide table may scroll inside its own box).
        const pageWidth = Number(await tab.evaluate("document.documentElement.scrollWidth"));
        if (pageWidth > width) throw new Error(`${p.path} at ${width} px: the page is ${pageWidth} px wide`);
        const file = `${p.name}-${width}.png`;
        await tab.screenshot({ path: join(out, file), fullPage: true });
        const bytes = readFileSync(join(out, file));
        shots.push({
          file,
          page: p.name,
          path: p.path,
          note: p.note,
          viewport: { width, height: HEIGHT[width] },
          page_width: pageWidth,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          bytes: bytes.length,
        });
        console.log(`${file} ${p.path}`);
      }
      await context.close();
    }
    const manifest = {
      evidence: "M03-T05 web screenshots: VISUAL EVIDENCE ONLY (behaviour is verified by packages/web/e2e)",
      taken_at: new Date().toISOString(),
      database: "M03 working set (alexandria_m03_working); federation off",
      browser: `Chromium ${browser.version()} via Playwright`,
      design_tokens: "DRAFT, pending founder approval of the brand identity (Doc VI)",
      query: QUERY,
      approximate_query: APPROXIMATE_QUERY,
      work: { id: first.work_id, title: first.title },
      shots,
    };
    writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  } finally {
    await browser.close();
  }
} finally {
  next.kill();
  await new Promise((r) => api.close(r));
  await db.close();
}
