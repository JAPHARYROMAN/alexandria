// M03-T06 accessibility checks, shared by the web tests (accessibility.test.ts) and the working-set
// scan (tools/m03/web-a11y-scan.ts): an axe-core scan, a computed contrast sweep and the focus state
// of the element the keyboard is on. Chromium is driven by Playwright; the page can reach only the
// web app (every other request is refused and recorded, so nothing leaves the machine).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { AxeResults, Result } from "axe-core";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
export const AXE_VERSION: string = (require("axe-core/package.json") as { version: string }).version;
const HELPERS = readFileSync(join(import.meta.dirname, "browser-a11y.js"), "utf8");

/** WCAG 2.0, 2.1 and 2.2 levels A and AA, and axe's best practices. */
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export interface AxeFinding {
  id: string;
  impact: string | null;
  help: string;
  tags: string[];
  nodes: Array<{ target: string; summary: string }>;
}

export interface AxeReport {
  violations: AxeFinding[];
  incomplete: AxeFinding[];
  passes: number;
  inapplicable: number;
}

export interface ContrastEntry {
  element: string;
  text: string;
  foreground: string;
  background: string;
  backgroundImage: boolean;
  fontSizePx: number;
  bold: boolean;
  ratio: number;
  required: number;
}

export interface FocusState {
  element: string;
  tag?: string;
  type?: string | null;
  name: string;
  href?: string | null;
  focusVisible?: boolean;
  indicator: boolean;
  outline?: string;
  outlineWidthPx?: number;
  outlineContrast?: number;
  against?: string;
  inViewport?: boolean;
}

/**
 * A browser context that may reach only `origin`: any other request is aborted and recorded in
 * `refused`. Routes added later take precedence (a test may fulfil a known outbound link itself).
 */
export async function localContext(
  browser: Browser,
  origin: string,
  options: BrowserContextOptions = {},
): Promise<{ context: BrowserContext; refused: string[] }> {
  const context = await browser.newContext(options);
  const refused: string[] = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url === origin || url.startsWith(`${origin}/`)) return route.continue();
    refused.push(url);
    return route.abort("blockedbyclient");
  });
  return { context, refused };
}

/** Defines the in-page helpers (browser-a11y.js); evaluated by the test, so it works without page JavaScript. */
async function helpers(tab: Page): Promise<void> {
  await tab.evaluate(HELPERS);
}

const slim = (results: Result[]): AxeFinding[] =>
  results.map((r) => ({
    id: r.id,
    impact: r.impact ?? null,
    help: r.help,
    tags: r.tags,
    nodes: r.nodes.map((n) => ({ target: n.target.join(" "), summary: n.failureSummary ?? "" })),
  }));

export async function axeScan(tab: Page): Promise<AxeReport> {
  await tab.evaluate(AXE_SOURCE);
  // A string expression: this module is also type-checked without the DOM library (tools/).
  const options = { runOnly: { type: "tag", values: AXE_TAGS }, resultTypes: ["violations", "incomplete"] };
  const results = (await tab.evaluate(
    `globalThis.axe.run(document, ${JSON.stringify(options)})`,
  )) as AxeResults;
  return {
    violations: slim(results.violations),
    incomplete: slim(results.incomplete),
    passes: results.passes.length,
    inapplicable: results.inapplicable.length,
  };
}

/** Serious or critical violations: the M03-T06 gate. */
export const blocking = (r: AxeReport): AxeFinding[] =>
  r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");

export async function contrastSweep(tab: Page): Promise<ContrastEntry[]> {
  await helpers(tab);
  return (await tab.evaluate("globalThis.__alexandriaA11y.contrastSweep()")) as ContrastEntry[];
}

export async function focusState(tab: Page): Promise<FocusState> {
  await helpers(tab);
  return (await tab.evaluate("globalThis.__alexandriaA11y.focusState()")) as FocusState;
}
