// M03-T06: the accessibility scan on the M03 working set (997 harvested works), in addition to the
// web tests' seeded database: axe-core and the computed contrast sweep (packages/web/e2e/a11y.ts) on
// the search and work pages at 375, 768 and 1440 px, from the production build (`npm run build:web`
// first) in front of the core API.
//
//   DATABASE_URL=postgres://…/alexandria_m03_working node tools/m03/web-a11y-scan.ts <out dir>
//
// The API runs in this process with federation off, and the browser may reach only the web app, so
// no request leaves the machine. Writes <out dir>/working-set-scan.json; exits 1 on a serious or
// critical axe violation or on text below its contrast ratio.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";
import { createApiServer } from "../../packages/core/src/api/http.ts";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import type { FederatedPage } from "../../packages/core/src/search/federation.ts";
import {
  AXE_TAGS,
  AXE_VERSION,
  type AxeReport,
  axeScan,
  blocking,
  type ContrastEntry,
  contrastSweep,
  localContext,
} from "../../packages/web/e2e/a11y.ts";

const out = process.argv[2];
if (!out || !process.env.DATABASE_URL) {
  console.error("usage: DATABASE_URL=<working set> node tools/m03/web-a11y-scan.ts <out dir>");
  process.exit(2);
}
const WIDTHS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const WEB = join(import.meta.dirname, "../../packages/web");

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
  { cwd: WEB, env: { ...process.env, ALEXANDRIA_API_URL: apiUrl }, stdio: "inherit" },
);

let failed = false;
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
  const results = (await (await fetch(`${apiUrl}/api/v1/search?q=principia`)).json()) as FederatedPage;
  const work = results.results[0];
  if (!work) throw new Error('the working set has no result for "principia"');
  // The work with the most source records: the longest provenance table.
  const widest = await db.query<{ id: string }>(
    `select sd.work_id::text as id from search_document sd
       left join edition e on e.work_id = sd.work_id
       join source_record sr on sr.work_id = sd.work_id or sr.edition_id = e.id
      group by sd.work_id order by count(distinct sr.id) desc, sd.work_id limit 1`,
  );
  const pages = [
    { name: "search: empty", path: "/" },
    { name: "search: results", path: "/?q=principia" },
    { name: "search: filtered results", path: "/?q=principia&language=lat&access_status=metadata_only" },
    { name: "search: approximate only", path: `/?q=${encodeURIComponent("canterbery tales")}` },
    { name: "search: no results", path: "/?q=qqxyzzy" },
    { name: "work: first result for principia", path: `/works/${work.work_id}` },
    { name: "work: most source records", path: `/works/${widest.rows[0]?.id}` },
    { name: "work: not found", path: "/works/00000000-0000-4000-8000-000000000000" },
  ];

  const browser = await chromium.launch();
  const scans: Array<{
    page: string;
    path: string;
    width: number;
    status: number | undefined;
    axe: AxeReport;
  }> = [];
  const contrast: Array<{ page: string; width: number; entries: ContrastEntry[] }> = [];
  let refusedAll: string[] = [];
  try {
    for (const viewport of WIDTHS) {
      const { context, refused } = await localContext(browser, web, { viewport });
      const tab = await context.newPage();
      for (const p of pages) {
        const status = (await tab.goto(`${web}${p.path}`, { waitUntil: "networkidle" }))?.status();
        const axe = await axeScan(tab);
        scans.push({ page: p.name, path: p.path, width: viewport.width, status, axe });
        contrast.push({ page: p.name, width: viewport.width, entries: await contrastSweep(tab) });
        console.log(
          `${p.name} @${viewport.width}: HTTP ${status}, ${axe.violations.length} violations, ${axe.incomplete.length} to review`,
        );
      }
      await context.close();
      refusedAll = refusedAll.concat(refused);
    }
    const blockingFound = scans.flatMap((s) => blocking(s.axe).map((v) => `${s.page} @${s.width}: ${v.id}`));
    const below = contrast.flatMap((c) =>
      c.entries
        .filter((e) => e.ratio < e.required || e.backgroundImage)
        .map((e) => `${c.page} @${c.width}: ${e.element} ${e.ratio} < ${e.required}`),
    );
    const statuses = scans.map((s) => s.status);
    failed = blockingFound.length > 0 || below.length > 0 || refusedAll.length > 0;
    const summary = {
      evidence: "M03-T06 accessibility scan of the M03 working set",
      taken_at: new Date().toISOString(),
      database: "M03 working set (alexandria_m03_working); federation off",
      browser: `Chromium ${browser.version()} via Playwright`,
      axe_core: AXE_VERSION,
      tags: AXE_TAGS,
      design_tokens: "DRAFT, pending founder approval of the brand identity (Doc VI)",
      result: {
        pages_scanned: scans.length,
        http_statuses: [...new Set(statuses)],
        serious_or_critical: blockingFound,
        all_violations: scans.flatMap((s) =>
          s.axe.violations.map((v) => `${s.page} @${s.width}: ${v.id} (${v.impact})`),
        ),
        texts_measured: contrast.reduce((n, c) => n + c.entries.length, 0),
        lowest_ratio: Math.min(...contrast.flatMap((c) => c.entries.map((e) => e.ratio))),
        below_required: below,
        requests_refused: refusedAll,
      },
      pages: scans,
      // Per page and width: how many texts were measured and the lowest ratio of each colour pair
      // (every text is checked above; listing all of them would make the file megabytes long).
      contrast: contrast.map((c) => {
        const pairs: Record<string, { lowest: number; required: number; texts: number }> = {};
        for (const e of c.entries) {
          const key = `${e.foreground} on ${e.background}`;
          const p = pairs[key] ?? { lowest: e.ratio, required: e.required, texts: 0 };
          pairs[key] = p;
          p.lowest = Math.min(p.lowest, e.ratio);
          p.required = Math.max(p.required, e.required);
          p.texts++;
        }
        return { page: c.page, width: c.width, texts: c.entries.length, pairs };
      }),
    };
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "working-set-scan.json"), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify(summary.result, null, 2));
  } finally {
    await browser.close();
  }
} finally {
  next.kill();
  await new Promise((r) => api.close(r));
  await db.close();
}
process.exitCode = failed ? 1 : 0;
