// M03-T07: the end-to-end journey against the M02 live-harvested catalogue (the M03 working set,
// an offline replay of the M02-T06 live capture), in Chromium through Playwright, against the web
// app's production build (`npm run build:web` first) and the core API running in this process.
//
//   DATABASE_URL=postgres://…/alexandria_m03_working ALEXANDRIA_HTTP_CONTACT=… \
//     node tools/m03/journey-e2e.ts <out dir>
//
//   1. A known harvested work is found: gold query Q13 ("division of labor in society", target
//      OL606930W, fixed in the frozen gold set before any search code existed) is typed into the
//      search page; the work's result shows the source label of its source_record (source name and
//      external id) and links its record page; the work page's provenance row matches the
//      source_record (record page, kind, SHA-256 of the bytes harvested).
//   2. The outbound link: following it in the browser is answered by this tool (the request never
//      leaves the machine; the envelope forbids HTML requests). The record behind it is then
//      checked live, ONE request: the record's approved JSON endpoint (<record page>.json) through
//      the production transport (approved registry record, User-Agent contact, rate limiter, daily
//      budget): it must answer HTTP 200 with the same record key (founder decision at M03 start).
//   3. A source outage: Open Library is made to fail at the transport (HTTP 503, then a dropped
//      connection) for an identifier the catalogue does not hold and has not cached: the search page
//      must show the partial-source warning and "Check Open Library again" on screen, and no error.
//   4. AX-106.03 release-blocker check: on every search page visited, a count of matches appears
//      only above a result list whose work links all answer HTTP 200.
// Writes <out dir>/journey.json and three screenshots (visual evidence only). The User-Agent (which
// carries the contact) is never written. Exits 1 if any check fails.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { createApiServer } from "../../packages/core/src/api/http.ts";
import {
  ConnectorError,
  type SourceTransport,
  type TransportResponse,
} from "../../packages/core/src/discovery/connector.ts";
import { isPermittedOpenLibraryUrl } from "../../packages/core/src/discovery/connectors/open-library/endpoints.ts";
import { transportForSource } from "../../packages/core/src/discovery/source-transport.ts";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import { Federation, OpenLibraryFederation } from "../../packages/core/src/search/federation.ts";
import { localContext } from "../../packages/web/e2e/a11y.ts";

const out = process.argv[2];
/** --dry-run: everything except the live request (to check the tool itself before spending it). */
const DRY = process.argv.includes("--dry-run");
if (!out || !process.env.DATABASE_URL || (!DRY && !process.env.ALEXANDRIA_HTTP_CONTACT)) {
  console.error(
    "usage: DATABASE_URL=<working set> ALEXANDRIA_HTTP_CONTACT=… node tools/m03/journey-e2e.ts <out dir>",
  );
  process.exit(2);
}
const GOLD = { id: "Q13", query: "division of labor in society", olid: "OL606930W" };
/**
 * An ISBN-13 the working set does not hold and the federation cache has no answer for (both checked
 * below), so the search must ask Open Library. Gold query Q62's ISBN cannot serve: T04's live check
 * cached Open Library's answer for it. No request for it leaves the machine (the outage transport).
 */
const ABSENT = { query: "9780140449136", isbn10: "0140449132" };
const WEB = join(import.meta.dirname, "../../packages/web");
mkdirSync(out, { recursive: true });

/** Open Library as seen by federation during the journey: always down, in the chosen way. */
class Outage implements SourceTransport {
  mode: "503" | "reset" = "503";
  asked: string[] = [];
  get(url: string): Promise<TransportResponse> {
    this.asked.push(url);
    if (this.mode === "reset")
      return Promise.reject(new ConnectorError("transient", `connection reset by ${new URL(url).host}`));
    return Promise.resolve({
      url,
      status: 503,
      retrievedAt: new Date(),
      contentType: "text/html",
      retryAfter: null,
      body: new TextEncoder().encode("Service Unavailable"),
    });
  }
}

const db = await openFromEnv();
const requestsToday = async () =>
  (
    await db.query<{ n: number }>(
      "select coalesce(sum(requests), 0)::int as n from source_request_day where source_id = 'open-library' and day = (now() at time zone 'utc')::date",
    )
  ).rows[0]?.n ?? 0;
const outage = new Outage();
const federation = new Federation(db, { adapters: [new OpenLibraryFederation(async () => outage)] });
const api = createApiServer({ db, federation, log: () => {} });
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

const report: Record<string, unknown> = {
  evidence: "M03-T07 end-to-end journey on the M02 live-harvested catalogue",
  database: "M03 working set (alexandria_m03_working): offline replay of the M02-T06 live capture, 997 works",
  started_at: new Date().toISOString(),
};
const checks: Array<{ check: string; ok: boolean; detail: string }> = [];
function check(name: string, ok: boolean, detail: string): void {
  checks.push({ check: name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

/** AX-106.03 on the current page: a visible count only above a result list whose work links work. */
const countPages: Array<{ page: string; count: string | null; results: number; links_checked: number }> = [];
async function countGuard(tab: Page): Promise<void> {
  const where = new URL(tab.url());
  const countText = (await tab.locator(".result-count").allTextContents()).join(" ").trim();
  const visible = countText !== "" && (await tab.locator(".result-count").first().isVisible());
  const results = await tab.locator("ol.results > li.result").count();
  const anchors = tab.locator("ol.results > li.result h3 a[href^='/works/']");
  const hrefs: string[] = [];
  for (let i = 0; i < (await anchors.count()); i++)
    hrefs.push((await anchors.nth(i).getAttribute("href")) ?? "");
  let ok = true;
  if (visible) {
    ok = results > 0 && hrefs.length > 0 && /^\d+ works? match/.test(countText) && !/^0 /.test(countText);
    for (const href of hrefs) {
      const res = await fetch(`${web}${href}`);
      await res.arrayBuffer();
      if (res.status !== 200) ok = false;
    }
  } else ok = hrefs.length === 0;
  countPages.push({
    page: `${where.pathname}${where.search}`,
    count: visible ? countText : null,
    results,
    links_checked: visible ? hrefs.length : 0,
  });
  check(
    `AX-106.03 on ${where.search || "/"}`,
    ok,
    visible
      ? `"${countText}" above ${results} results, ${hrefs.length} work links answered 200`
      : "no count shown",
  );
}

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

  // The catalogue's own record of the gold work.
  const known = await db.query<{
    work_id: string;
    title: string;
    source_name: string;
    external_id: string;
    url: string;
    raw_sha256: string;
    observed_at: Date;
  }>(
    `select sd.work_id::text, sd.document->>'title' as title, s.name as source_name, sr.external_id, sr.url,
            sr.raw_sha256, sr.observed_at
       from identifier i
       join search_document sd on sd.work_id = i.work_id
       join source_record sr on sr.work_id = i.work_id and sr.record_kind = 'work'
       join source s on s.id = sr.source_id
      where i.type = 'olid_work' and i.value = $1`,
    [GOLD.olid],
  );
  const rec = known.rows[0];
  assert.ok(rec && known.rows.length === 1, `exactly one work record for ${GOLD.olid} in the working set`);
  report.known_work = {
    gold_query: GOLD,
    work_id: rec.work_id,
    title: rec.title,
    source_record: {
      source: rec.source_name,
      external_id: rec.external_id,
      url: rec.url,
      raw_sha256: rec.raw_sha256,
      harvested_at: new Date(rec.observed_at).toISOString(),
    },
  };
  const absent = await db.query<{ held: number; cached: number }>(
    `select (select count(*) from identifier where value in ($1, $2))::int as held,
            (select count(*) from federation_cache where lookup in ('isbn13:' || $1, 'isbn10:' || $2))::int as cached`,
    [ABSENT.query, ABSENT.isbn10],
  );
  assert.deepEqual(absent.rows[0], { held: 0, cached: 0 }, `${ABSENT.query} is neither held nor cached`);
  const before = await requestsToday();

  const browser = await chromium.launch();
  try {
    const { context, refused } = await localContext(browser, web, { viewport: { width: 1280, height: 900 } });
    const followed: string[] = [];
    await context.route("https://openlibrary.org/**", (route) => {
      followed.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>stub</title><p>Answered by the journey tool; nothing left the machine.</p>",
      });
    });
    const tab = await context.newPage();

    // 1. Find the known work by typing the gold query.
    await tab.goto(`${web}/`);
    await tab.locator("#q").fill(GOLD.query);
    await Promise.all([tab.waitForURL(/\?q=/), tab.locator("#q").press("Enter")]);
    await countGuard(tab);
    const cards = tab.locator("ol.results > li.result");
    const n = await cards.count();
    let rank = 0;
    for (let i = 0; i < n; i++) {
      const href = await cards.nth(i).locator("h3 a").getAttribute("href");
      if (href === `/works/${rec.work_id}`) {
        rank = i + 1;
        break;
      }
    }
    check(
      "known work found",
      rank > 0,
      rank > 0 ? `rank ${rank} of ${n} for "${GOLD.query}"` : "not on page 1",
    );
    const card = cards.nth(Math.max(0, rank - 1));
    const cardText = ((await card.textContent()) ?? "").replace(/\s+/g, " ");
    const label = `${rec.source_name} ${rec.external_id}`;
    const sourceLink = card.getByRole("link", { name: label, exact: true });
    const cardHref = (await sourceLink.count()) === 1 ? await sourceLink.getAttribute("href") : null;
    check(
      "result's source label matches the source_record",
      cardText.includes(`Source: ${label}`) && cardHref === rec.url,
      `label "${label}", link ${cardHref}`,
    );
    report.result_card = { rank, text: cardText };
    await tab.screenshot({ path: join(out, "journey-1-results.png"), fullPage: false });

    // Open the work page from the result.
    await Promise.all([tab.waitForURL(/\/works\//), card.locator("h3 a").click()]);
    const h1 = ((await tab.locator("h1").textContent()) ?? "").trim();
    check("work page opened", h1 === rec.title, `h1 "${h1}"`);
    const row = tab.locator("table tbody tr", { has: tab.getByRole("link", { name: label, exact: true }) });
    const cells = (await row.locator("td").allInnerTexts()).map((c) => c.trim());
    const rowHref = await row.getByRole("link", { name: label, exact: true }).getAttribute("href");
    check(
      "provenance row matches the source_record",
      (await row.count()) === 1 && rowHref === rec.url && cells[1] === "Work" && cells[3] === rec.raw_sha256,
      `link ${rowHref}, kind ${cells[1]}, sha256 ${cells[3]?.slice(0, 16)}…, retrieved ${cells[2]}`,
    );
    report.provenance_row = { href: rowHref, cells };
    await row.scrollIntoViewIfNeeded();
    await tab.screenshot({ path: join(out, "journey-2-work.png"), fullPage: false });

    // 2. Follow the source link (answered here), then check the record behind it live.
    await Promise.all([
      tab.waitForURL(/^https:\/\/openlibrary\.org\//),
      row.getByRole("link", { name: label, exact: true }).click(),
    ]);
    check(
      "source link followed to the record page",
      followed.length === 1 && followed[0] === rec.url,
      followed.join(", "),
    );
    const jsonUrl = `${rec.url}.json`;
    assert.ok(isPermittedOpenLibraryUrl(jsonUrl), `${jsonUrl} is an approved endpoint`);
    if (DRY) report.link_check = "skipped: dry run (no live request)";
    else {
      const transport = await transportForSource(db, "open-library", { maxRetries: 0, timeoutMs: 15_000 });
      const t0 = performance.now();
      const res = await transport.get(jsonUrl, { permit: isPermittedOpenLibraryUrl });
      const ms = Math.round(performance.now() - t0);
      let key: string | null = null;
      let liveTitle: string | null = null;
      try {
        const body = JSON.parse(new TextDecoder().decode(res.body)) as { key?: string; title?: string };
        key = body.key ?? null;
        liveTitle = body.title ?? null;
      } catch {}
      const liveSha = createHash("sha256").update(res.body).digest("hex");
      const after = await requestsToday();
      check(
        "outbound link answers HTTP 200 at test time",
        res.status === 200 && key === `/works/${rec.external_id}` && res.url === jsonUrl,
        `GET ${jsonUrl} → HTTP ${res.status} in ${ms} ms, key ${key}, final URL ${res.url}`,
      );
      check("one live request", after - before === 1, `Open Library requests today: ${before} → ${after}`);
      report.link_check = {
        ui_link: rec.url,
        requested: jsonUrl,
        final_url: res.url,
        status: res.status,
        content_type: res.contentType,
        retrieved_at: res.retrievedAt.toISOString(),
        ms,
        record_key: key,
        title_now: liveTitle,
        bytes: res.body.byteLength,
        sha256_now: liveSha,
        same_bytes_as_harvested: liveSha === rec.raw_sha256,
        requests_today_before: before,
        requests_today_after: after,
      };
    }

    // 3. A source outage, for an identifier the catalogue does not hold.
    const outagePages = [];
    for (const mode of ["503", "reset"] as const) {
      outage.mode = mode;
      const asked = outage.asked.length;
      await tab.goto(`${web}/?q=${ABSENT.query}`);
      const warning = tab.getByText(/Open Library could not be asked/);
      const again = tab.getByRole("link", { name: "Check Open Library again" });
      const visible = (await warning.isVisible()) && (await again.isVisible());
      // Inside main: Next.js keeps a route announcer (role "alert", outside main) on every page.
      const alert = await tab.locator("main [role=alert]").count();
      const external = await tab.getByText("Found at other sources").count();
      const text = ((await tab.locator("main").textContent()) ?? "").replace(/\s+/g, " ");
      check(
        `outage (${mode}): partial-source warning visible`,
        visible && alert === 0 && external === 0 && outage.asked.length > asked,
        `warning and check-again on screen: ${visible}; alerts ${alert}; external results ${external}`,
      );
      outagePages.push({ mode, transport_asked: outage.asked.slice(asked), page_text: text });
      await countGuard(tab);
      if (mode === "503") await tab.screenshot({ path: join(out, "journey-3-outage.png"), fullPage: false });
    }
    report.outage = { gold_query: ABSENT, pages: outagePages };

    // 4. More search pages for the AX-106.03 check.
    for (const q of ["principia", "canterbery tales", "qqxyzzy", "principia&language=lat"]) {
      await tab.goto(`${web}/?q=${q.replace(/ /g, "+")}`);
      await countGuard(tab);
    }
    await tab.goto(`${web}/`);
    await countGuard(tab);

    await context.close();
    check("no other request left the web app", refused.length === 0, refused.join(", ") || "none");
    report.browser = `Chromium ${browser.version()} via Playwright`;
  } finally {
    await browser.close();
  }
} catch (e) {
  check("journey ran to the end", false, e instanceof Error ? e.message : String(e));
} finally {
  next.kill();
  await new Promise((r) => api.close(r));
  await db.close();
}
failed = checks.some((c) => !c.ok);
report.finished_at = new Date().toISOString();
report.count_guard_pages = countPages;
report.checks = checks;
report.result = failed ? "FAIL" : DRY ? "PASS (dry run: no live request)" : "PASS";
writeFileSync(join(out, "journey.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`journey: ${report.result} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
process.exitCode = failed ? 1 : 0;
