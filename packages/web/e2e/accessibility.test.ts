// M03-T06 acceptance: accessibility of the search and work pages, in Chromium (Playwright) against
// the production build and the real API (harness.ts).
//   1. axe-core scan (WCAG 2.0–2.2 A and AA, best practices) of every page state at 1440, 375 and
//      320 px: no serious or critical violation; at each width the page is no wider than the window
//      (SC 1.4.10 reflow: 320 CSS px).
//   2. The keyboard-only journey search → filter → open work → follow the source link, with and
//      without JavaScript: every stop shows a focus indicator with at least 3:1 contrast and is not
//      entirely hidden by the viewport (SC 2.4.11); the source link is followed without the request
//      leaving the machine.
//   3. The contrast of every rendered text, computed from the page's colours (SC 1.4.3).
// With ALEXANDRIA_A11Y_EVIDENCE=<dir> the scan results, the journeys and the contrast sweep are
// written there as JSON (verification/evidence/M03/accessibility/).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Browser, chromium, type Page } from "playwright";
import type { FederatedPage } from "../../core/src/search/federation.ts";
import {
  AXE_TAGS,
  AXE_VERSION,
  type AxeReport,
  axeScan,
  blocking,
  type ContrastEntry,
  contrastSweep,
  type FocusState,
  focusState,
  localContext,
} from "./a11y.ts";
import { colourTokens, PAIRS } from "./contrast-pairs.ts";
import { apiJson, BUDGET_MS, type Fault, type Site, SLOW_MS, startSite } from "./harness.ts";

const PRINCIPIA_ISBN13 = "9780520009288";
const EVIDENCE = process.env.ALEXANDRIA_A11Y_EVIDENCE;
const DESKTOP = { width: 1440, height: 900 };
const WIDTHS = [DESKTOP, { width: 375, height: 812 }, { width: 320, height: 568 }];

let site: Site;
let browser: Browser;

before(async () => {
  site = await startSite();
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await site?.close();
});

function record(file: string, value: unknown): void {
  if (!EVIDENCE) return;
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, file), `${JSON.stringify(value, null, 2)}\n`);
}

const search = (q: string, extra = "") => `/?${new URLSearchParams({ q })}${extra}`;

interface State {
  name: string;
  path: () => string;
  status: number;
  /** Puts the site into the state before the page is loaded; returns the undo. */
  arrange?: () => () => void;
}

const STATES: State[] = [
  { name: "search: empty", path: () => "/", status: 200 },
  { name: "search: results", path: () => search("summa"), status: 200 },
  { name: "search: filters open", path: () => search("summa", "&access_status=metadata_only"), status: 200 },
  { name: "search: no results", path: () => search("qqxyzzy"), status: 200 },
  { name: "search: approximate only", path: () => search("bleek house"), status: 200 },
  {
    name: "search: source timed out (check again)",
    path: () => search(PRINCIPIA_ISBN13),
    status: 200,
    arrange: () => {
      site.source.slow.add(PRINCIPIA_ISBN13);
      return () => site.source.slow.delete(PRINCIPIA_ISBN13);
    },
  },
  { name: "search: external result", path: () => search(PRINCIPIA_ISBN13), status: 200 },
  {
    name: "search: source outage",
    path: () => search("9783451312229"),
    status: 200,
    arrange: () => {
      site.source.outage = "503";
      return () => {
        site.source.outage = null;
      };
    },
  },
  {
    name: "search: catalogue unavailable",
    path: () => search("principia"),
    status: 200,
    arrange: () => {
      site.fault = "unavailable";
      return () => {
        site.fault = "none";
      };
    },
  },
  { name: "search: refused filter", path: () => search("principia", "&published_from=soon"), status: 200 },
  { name: "work: controlled", path: () => `/works/${site.ids.controlled}`, status: 200 },
  { name: "work: harvested", path: () => `/works/${site.ids.harvested}`, status: 200 },
  { name: "work: little recorded", path: () => `/works/${site.ids.bare}`, status: 200 },
  { name: "work: merged", path: () => `/works/${site.ids.merged}`, status: 200 },
  { name: "work: not found", path: () => `/works/${randomUUID()}`, status: 404 },
  {
    name: "work: catalogue unavailable",
    path: () => `/works/${site.ids.controlled}`,
    status: 200,
    arrange: () => {
      site.fault = "unavailable";
      return () => {
        site.fault = "none";
      };
    },
  },
  { name: "unmatched address", path: () => "/no-such-page", status: 404 },
  // M03-end review: the states its findings added (B-M1, B-M2, B-M3, B-M4, B-L1).
  { name: "search: none pass the filters", path: () => search("summa", "&language=zzz"), status: 200 },
  {
    name: "search: source refused by policy",
    path: () => search("9783451312229"),
    status: 200,
    arrange: () => {
      site.source.outage = "policy";
      return () => {
        site.source.outage = null;
      };
    },
  },
  {
    name: "search: answer of the wrong shape",
    path: () => search("principia"),
    status: 200,
    arrange: () => withFault("wrong_shape"),
  },
  { name: "work: sources withheld", path: () => `/works/${site.ids.withheld}`, status: 200 },
  {
    name: "work: gateway 404",
    path: () => `/works/${site.ids.controlled}`,
    status: 200,
    arrange: () => withFault("gateway404"),
  },
  {
    name: "work: answer of the wrong shape",
    path: () => `/works/${site.ids.controlled}`,
    status: 200,
    arrange: () => withFault("wrong_shape"),
  },
];

function withFault(fault: Fault): () => void {
  site.fault = fault;
  return () => {
    site.fault = "none";
  };
}

test("axe finds no serious or critical violation, and every text meets its contrast ratio, in every state at 1440, 375 and 320 px", async () => {
  const scans: Array<{ state: string; path: string; width: number; pageWidth: number; axe: AxeReport }> = [];
  const contrast: Array<{ state: string; width: number; entries: ContrastEntry[] }> = [];
  // Each state is loaded once (some depend on timing or the federation cache) and scanned at each
  // width by resizing the page: the layout is responsive CSS, so no reload is needed.
  const { context, refused } = await localContext(browser, site.web, { viewport: DESKTOP });
  const tab = await context.newPage();
  try {
    for (const state of STATES) {
      const path = state.path();
      const undo = state.arrange?.();
      let status: number | undefined;
      try {
        await tab.setViewportSize(DESKTOP);
        status = (await tab.goto(`${site.web}${path}`, { waitUntil: "networkidle" }))?.status();
      } finally {
        undo?.();
      }
      assert.equal(status, state.status, `${state.name}: HTTP status`);
      if (state.name === "search: source timed out (check again)")
        assert.match((await tab.textContent("main")) ?? "", /Check Open Library again/);
      if (state.name === "search: external result")
        assert.match((await tab.textContent("main")) ?? "", /Found at other sources/);
      if (state.name === "search: source outage") {
        // The partial-source warning is on screen, not only in the HTML (M03-T07).
        const warning = tab.getByText(/Open Library could not be asked/);
        assert.ok(await warning.isVisible(), "the outage warning is visible");
        assert.ok(await tab.getByRole("link", { name: "Check Open Library again" }).isVisible());
      }
      for (const viewport of WIDTHS) {
        await tab.setViewportSize(viewport);
        const pageWidth = Number(await tab.evaluate("document.documentElement.scrollWidth"));
        const axe = await axeScan(tab);
        scans.push({ state: state.name, path, width: viewport.width, pageWidth, axe });
        const entries = await contrastSweep(tab);
        contrast.push({ state: state.name, width: viewport.width, entries });
      }
      if (state.name === "search: source timed out (check again)")
        // Let the late answer arrive and be cached, for the next state.
        await new Promise((r) => setTimeout(r, SLOW_MS - BUDGET_MS + 300));
    }
  } finally {
    await context.close();
  }
  assert.deepEqual(refused, [], "no request left the web app");
  record("axe-scan.json", {
    axe_core: AXE_VERSION,
    tags: AXE_TAGS,
    browser: `Chromium ${browser.version()}`,
    pages: scans,
  });
  record("contrast-rendered.json", contrast);

  const failures = scans.flatMap((s) =>
    blocking(s.axe).map(
      (v) => `${s.state} @${s.width}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target).join(", ")}`,
    ),
  );
  assert.deepEqual(failures, [], "serious or critical axe violations");
  const low = scans.flatMap((s) =>
    s.axe.violations.map((v) => `${s.state} @${s.width}: ${v.id} (${v.impact})`),
  );
  assert.deepEqual(low, [], "moderate or minor axe violations");
  const contrastFailures = contrast.flatMap((c) =>
    c.entries
      .filter((e) => e.backgroundImage || e.ratio < e.required)
      .map(
        (e) =>
          `${c.state} @${c.width}: ${e.element} "${e.text}" ${e.foreground} on ${e.background} = ${e.ratio} < ${e.required}`,
      ),
  );
  assert.deepEqual(contrastFailures, [], "text below its contrast ratio");
  // Reflow: no sideways scrolling of the whole page down to 320 px (a wide table scrolls in its box).
  const wide = scans
    .filter((s) => s.pageWidth > s.width)
    .map((s) => `${s.state} @${s.width}: ${s.pageWidth} px`);
  assert.deepEqual(wide, [], "pages wider than the window");
  // Every rendered text pair is one the token table measures (so the table covers what is shown).
  const tokens = colourTokens();
  const name = (hex: string) => Object.keys(tokens).filter((t) => tokens[t] === hex);
  const listed = new Set(PAIRS.filter((p) => p.kind !== "non-text").map((p) => `${p.fg} on ${p.bg}`));
  const unlisted = new Set(
    contrast
      .flatMap((c) => c.entries)
      .filter(
        (e) => !name(e.foreground).some((f) => name(e.background).some((b) => listed.has(`${f} on ${b}`))),
      )
      .map((e) => `${e.foreground} on ${e.background} (${e.element})`),
  );
  assert.deepEqual([...unlisted], [], "rendered text pairs missing from the token table");
  assert.equal(scans.length, STATES.length * WIDTHS.length);
  assert.ok(
    contrast.every((c) => c.entries.length > 0),
    "each page has measured text",
  );
});

interface Step extends FocusState {
  key: string;
  page: string;
}

/**
 * The keyboard-only journey of M03-T06: search → filter → open a work → follow its source link. Only
 * keyboard input is used after the first page load. The outbound link is answered by the test (a
 * stub) so that no request reaches Open Library: the envelope forbids HTML requests (M02-T01).
 */
async function journey(javaScript: boolean): Promise<{ steps: Step[]; outbound: string[] }> {
  const { context, refused } = await localContext(browser, site.web, {
    viewport: { width: 1280, height: 800 },
    javaScriptEnabled: javaScript,
  });
  const outbound: string[] = [];
  await context.route("https://openlibrary.org/**", (route) => {
    outbound.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>stub</title><p>Answered by the test; nothing left the machine.</p>",
    });
  });
  const tab = await context.newPage();
  const steps: Step[] = [];
  const where = (t: Page) => {
    const u = new URL(t.url());
    return u.origin === site.web ? `${u.pathname}${u.search}` : t.url();
  };

  async function press(key: string, opts: { focus?: boolean } = {}): Promise<Step> {
    await tab.keyboard.press(key);
    const s = { key, page: where(tab), ...(await focusState(tab)) };
    steps.push(s);
    if (opts.focus !== false) {
      const label = `${key} → ${s.element} "${s.name}" on ${s.page}`;
      assert.ok(s.indicator && s.focusVisible, `${label}: a visible focus indicator`);
      assert.ok((s.outlineWidthPx ?? 0) >= 2, `${label}: indicator at least 2 px`);
      assert.ok((s.outlineContrast ?? 0) >= 3, `${label}: indicator contrast ${s.outlineContrast} ≥ 3`);
      assert.ok(s.inViewport, `${label}: in the viewport`);
    }
    return s;
  }

  async function tabUntil(what: string, found: (s: Step) => boolean, limit = 60): Promise<Step> {
    for (let i = 0; i < limit; i++) {
      const s = await press("Tab");
      if (found(s)) return s;
    }
    throw new Error(`${what}: not reached in ${limit} Tab presses`);
  }

  async function navigate(key: string, url: RegExp): Promise<void> {
    await Promise.all([tab.waitForURL(url), tab.keyboard.press(key)]);
    steps.push({ key, page: where(tab), element: "(navigation)", name: "", indicator: false });
  }

  const api = await apiJson<FederatedPage>(site, "/api/v1/search?q=summa");
  const summa = api.results.find((r) => r.work_id === site.ids.harvested);
  assert.ok(summa, "the harvested work is a result for 'summa'");
  const options = ["", "metadata_only", "unknown"];
  const access = options.indexOf(summa.access_status);
  assert.ok(access > 0, `an access filter that keeps the work (${summa.access_status})`);

  try {
    await tab.goto(`${site.web}/`);
    const skip = await press("Tab");
    assert.equal(skip.name, "Skip to content");
    await press("Enter", { focus: false });
    const q = await press("Tab");
    assert.equal(q.element, "input#q", "skip link leads to the search field");
    await tab.keyboard.type("summa");
    steps.push({ key: 'type "summa"', page: where(tab), ...(await focusState(tab)) });
    assert.equal((await press("Tab")).name, "Search");
    const filters = await press("Tab");
    assert.equal(filters.tag, "summary");
    await press("Enter");
    assert.equal(await tab.evaluate("document.querySelector('details.filters').open"), true, "filters open");
    assert.equal((await press("Tab")).name, "Language code");
    assert.equal((await press("Tab")).name, "Published from (year)");
    assert.equal((await press("Tab")).name, "Published to (year)");
    assert.equal((await press("Tab")).name, "Access");
    for (let i = 0; i < access; i++) await press("ArrowDown");
    assert.equal(await tab.inputValue("select[name=access_status]"), summa.access_status);
    assert.equal((await press("Shift+Tab")).name, "Published to (year)");
    await navigate("Enter", /access_status=/);
    const results = new URL(tab.url()).searchParams;
    assert.equal(results.get("q"), "summa");
    assert.equal(results.get("access_status"), summa.access_status);

    await tabUntil("the work's result link", (s) => s.href === `/works/${site.ids.harvested}`);
    await navigate("Enter", new RegExp(`/works/${site.ids.harvested}$`));
    assert.match((await tab.textContent("h1")) ?? "", /Summa Theologica/);
    const source = "https://openlibrary.org/works/OL15314568W";
    await tabUntil("the work's source link", (s) => s.href === source);
    await navigate("Enter", /^https:\/\/openlibrary\.org\//);
    assert.deepEqual(outbound, [source], "the source link was followed, and answered locally");
  } finally {
    await context.close();
  }
  assert.deepEqual(refused, [], "no other request left the web app");
  return { steps, outbound };
}

test("the keyboard alone completes search → filter → open work → follow source link, with a visible focus at every stop", async () => {
  const withJs = await journey(true);
  const withoutJs = await journey(false);
  record("keyboard-journey.json", {
    journey: "search → filter → open work → follow source link (keyboard only after the first page load)",
    viewport: "1280x800",
    browser: `Chromium ${browser.version()}`,
    note: "The source link is answered by the test (Playwright route) so that no request reaches Open Library.",
    with_javascript: withJs,
    without_javascript: withoutJs,
  });
  for (const run of [withJs, withoutJs])
    assert.ok(run.steps.filter((s) => s.key === "Tab").length <= 60, "a bounded number of Tab presses");
});

test("without JavaScript, a missing work's page shows the not-found text (D-11)", async () => {
  const { context, refused } = await localContext(browser, site.web, { javaScriptEnabled: false });
  try {
    const tab = await context.newPage();
    for (const id of [randomUUID(), "not-a-work", site.ids.hidden as string]) {
      const res = await tab.goto(`${site.web}/works/${id}`);
      assert.equal(res?.status(), 404, id);
      assert.equal((await tab.textContent("h1"))?.trim(), "Not in this catalogue", id);
      assert.equal(await tab.title(), "Not found · Alexandria", id);
    }
  } finally {
    await context.close();
  }
  assert.deepEqual(refused, []);
});
