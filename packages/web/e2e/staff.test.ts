// M04-T06 web acceptance: the staff pages in Chromium (Playwright) against the production build, the
// real API, database and isolated parser (harness.ts, startSite({ staff: true })).
//   1. The journey with JavaScript off: sign in with a token → contribute two files (one unsafe) →
//      progress → accept the parser's suggestions → correct the description → submit → the uploader
//      cannot review (four-eyes) → sign out → another reviewer approves → the public record exists.
//   2. Every staff page state is scanned with axe at 1440, 375 and 320 px (no violation), its text
//      contrast measured, and its width checked (reflow at 320 px).
//   3. The cookie is HttpOnly, SameSite=Strict and scoped to /staff; forms from another site are
//      refused; a revoked token signs the browser out; an unreachable API is said, not hidden.
// Content is SYNTHETIC. Tokens are issued by the harness as the command line issues them and are
// never printed.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { type AxeReport, axeScan, type ContrastEntry, contrastSweep, localContext } from "./a11y.ts";
import { colourTokens, PAIRS } from "./contrast-pairs.ts";
import { type Site, type StaffUnderTest, startSite } from "./harness.ts";

const DESKTOP = { width: 1440, height: 900 };
const WIDTHS = [DESKTOP, { width: 375, height: 812 }, { width: 320, height: 568 }];
const ESSAY =
  '<!doctype html><html lang="fr"><head><title>Un essai synthétique</title></head><body><h1>Un essai synthétique</h1><p>SYNTHETIC text for the staff pages.</p></body></html>';

let site: Site;
let staff: StaffUnderTest;
let browser: Browser;

before(async () => {
  site = await startSite({ staff: true });
  staff = site.staff as StaffUnderTest;
  browser = await chromium.launch();
});

after(async () => {
  await scanner?.context.close();
  await browser?.close();
  await site?.close();
});

interface Scan {
  state: string;
  width: number;
  pageWidth: number;
  axe: AxeReport;
  contrast: ContrastEntry[];
}
const scans: Scan[] = [];

/**
 * axe needs timers, which do not run in a page without JavaScript: each state the journey reaches is
 * loaded again (GET, same address, same cookies) in a tab with JavaScript, and scanned there. The
 * state is on the server, so the page is the same.
 */
let scanner: { context: BrowserContext; tab: Page; refused: string[] } | undefined;
async function scan(tab: Page, state: string): Promise<void> {
  if (!scanner) {
    const { context, refused } = await localContext(browser, site.web, { viewport: DESKTOP });
    scanner = { context, tab: await context.newPage(), refused };
  }
  await scanner.context.clearCookies();
  const cookies = await tab.context().cookies();
  if (cookies.length) await scanner.context.addCookies(cookies);
  const page = scanner.tab;
  await page.setViewportSize(DESKTOP);
  await page.goto(tab.url(), { waitUntil: "networkidle" });
  // The same page (headings and status lines; times shown to the minute may differ between loads).
  const outline = (t: Page) =>
    t.evaluate(
      `[...document.querySelectorAll("h1, h2, [role=status], [role=alert]")].map((e) => e.textContent).join(" | ")`,
    );
  assert.equal(
    await outline(page),
    await outline(tab),
    `${state}: the scanned page is the page the journey reached`,
  );
  for (const viewport of WIDTHS) {
    await page.setViewportSize(viewport);
    scans.push({
      state,
      width: viewport.width,
      pageWidth: Number(await page.evaluate("document.documentElement.scrollWidth")),
      axe: await axeScan(page),
      contrast: await contrastSweep(page),
    });
  }
}

// biome-ignore lint/performance/useDomNodeTextContent: the text as rendered, with breaks between blocks
const main = async (tab: Page) => (await tab.innerText("main")).replace(/\s+/g, " ");

async function signIn(tab: Page, token: string): Promise<void> {
  await tab.goto(`${site.web}/staff/sign-in`);
  await tab.fill("#token", token);
  await tab.click("button:has-text('Sign in')");
}

/** The contributions as the API answers them, for finding the ones the pages made. */
async function contributions(
  token: string,
): Promise<Array<{ id: string; status: string; title: string | null }>> {
  const res = await fetch(`${site.api}/api/v1/contributions`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return (
    (await res.json()) as { contributions: Array<{ id: string; status: string; title: string | null }> }
  ).contributions;
}

async function fileNameOf(token: string, id: string): Promise<string | null> {
  const res = await fetch(`${site.api}/api/v1/contributions/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const c = (await res.json()) as { contribution: { versions: Array<{ file_name: string | null }> } };
  return c.contribution.versions[0]?.file_name ?? null;
}

async function fillClaims(tab: Page, publish = true): Promise<void> {
  await tab.fill("#origin", "SYNTHETIC: written for the staff page tests");
  await tab.fill("#obtained", "written by the test");
  await tab.selectOption("#basis", "own_work");
  await tab.fill("#statement", "SYNTHETIC: the test suite wrote it");
  await tab.check("input[name=consent_store]");
  await tab.check("input[name=consent_process]");
  if (publish) await tab.check("input[name=consent_publish]");
}

test("the staff journey works without JavaScript, with the four-eyes rule, and every state is accessible", async () => {
  const { context, refused } = await localContext(browser, site.web, {
    viewport: DESKTOP,
    javaScriptEnabled: false,
  });
  const tab = await context.newPage();
  try {
    // Signed out: the staff area sends you to sign in.
    await tab.goto(`${site.web}/staff`);
    assert.equal(new URL(tab.url()).pathname, "/staff/sign-in");
    await scan(tab, "sign-in");

    await signIn(tab, "not.a-real-token");
    assert.match(await main(tab), /Not signed in: The token was refused/);
    assert.deepEqual(await context.cookies(), [], "a refused token is not kept");
    await scan(tab, "sign-in: token refused");

    await signIn(tab, staff.tokens.uploader);
    assert.equal(new URL(tab.url()).pathname, "/staff");
    assert.match(await main(tab), /You are signed in\./);
    const [cookie, ...others] = await context.cookies();
    assert.equal(others.length, 0);
    assert.deepEqual(
      { name: cookie?.name, httpOnly: cookie?.httpOnly, sameSite: cookie?.sameSite, path: cookie?.path },
      { name: "alexandria_staff", httpOnly: true, sameSite: "Strict", path: "/staff" },
    );
    assert.ok(!(await tab.content()).includes(staff.tokens.uploader), "the token is never shown");
    assert.match(await main(tab), /No contributions yet\./);
    await scan(tab, "dashboard: empty");

    // A refused file type: nothing is stored.
    await tab.click("a:has-text('Contribute a text')");
    await scan(tab, "contribute");
    await fillClaims(tab);
    await tab.setInputFiles("#files", [
      { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") },
    ]);
    await tab.click("button:has-text('Upload')");
    assert.match(await main(tab), /“scan\.pdf” is not plain text, HTML or EPUB; nothing was stored\./);
    assert.deepEqual(await contributions(staff.tokens.uploader), []);
    await scan(tab, "contribute: refused");

    // Two files at once: each its own contribution; one is unsafe.
    await fillClaims(tab);
    await tab.fill("#creators", "A. Writer");
    await tab.setInputFiles("#files", [
      { name: "essai.html", mimeType: "text/html", buffer: Buffer.from(ESSAY) },
      {
        name: "binary.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("SYNTHETIC\u0000binary posing as text"),
      },
    ]);
    await tab.click("button:has-text('Upload')");
    assert.equal(new URL(tab.url()).pathname, "/staff");
    assert.match(await main(tab), /Uploaded\. Text extraction is pending/);
    assert.equal((await main(tab)).match(/Uploaded; text extraction pending\./g)?.length, 2);
    await scan(tab, "dashboard: extraction pending");

    const made = await contributions(staff.tokens.uploader);
    assert.equal(made.length, 2);
    const byFile: Record<string, string> = {};
    for (const c of made) byFile[(await fileNameOf(staff.tokens.uploader, c.id)) ?? ""] = c.id;
    const essay = `${site.web}/staff/contributions/${byFile["essai.html"]}`;
    const binary = `${site.web}/staff/contributions/${byFile["binary.txt"]}`;

    await tab.goto(essay);
    assert.match(await main(tab), /Uploaded; text extraction pending\. Check again/);
    await scan(tab, "contribution: extraction pending");

    assert.equal(await staff.drain(), 2);
    await tab.goto(binary);
    assert.match(await main(tab), /Quarantined: binary_content\./);
    assert.match(
      await main(tab),
      /This version is quarantined and cannot be submitted; upload a new version\./,
    );
    assert.equal(await tab.locator("button:has-text('Submit for rights review')").count(), 0);
    await scan(tab, "contribution: quarantined");

    await tab.goto(essay);
    assert.match(await main(tab), /Text extracted\./);
    assert.match(await main(tab), /Found in the text: title “Un essai synthétique”, language “fr”/);
    await scan(tab, "contribution: ready, with suggestions");
    await tab.click("button:has-text('Use what was found')");
    assert.match(await main(tab), /Metadata saved as a recorded edit\./);
    assert.equal(await tab.textContent("h1"), "Un essai synthétique");

    // A correction through the form (the <details> opens without JavaScript).
    await tab.click("summary:has-text('Correct the description')");
    await tab.fill("#m-date", "1850");
    await tab.fill("#m-reason", "the printing date is on the title page");
    await tab.click("button:has-text('Save the correction')");
    assert.match(await main(tab), /Metadata saved as a recorded edit\./);
    assert.match(
      await main(tab),
      /changed Date from \(none\) to 1850, because: the printing date is on the title page/,
    );
    // The same values again change nothing.
    await tab.click("summary:has-text('Correct the description')");
    await tab.fill("#m-reason", "no change");
    await tab.click("button:has-text('Save the correction')");
    assert.match(await main(tab), /Nothing was changed/);

    await tab.click("button:has-text('Submit for rights review')");
    assert.match(await main(tab), /Submitted for rights review by another reviewer\./);
    assert.match(
      await main(tab),
      /You uploaded this contribution, so another reviewer must review its rights\./,
    );
    assert.equal(await tab.locator("form.review-form").count(), 0, "no review form for the uploader");
    await scan(tab, "contribution: submitted, seen by its uploader");

    await tab.click("button:has-text('Sign out')");
    assert.equal(new URL(tab.url()).pathname, "/staff/sign-in");
    assert.match(await main(tab), /You are signed out/);
    assert.deepEqual(await context.cookies(), []);
    await scan(tab, "sign-in: signed out");

    // Another reviewer: the contribution waits for them; they approve it.
    await signIn(tab, staff.tokens.reviewer);
    assert.match(await main(tab), /Waiting for your rights review Un essai synthétique/);
    await scan(tab, "dashboard: waiting for your review");
    await tab.goto(essay);
    assert.match(await main(tab), /Uploaded by Ada Uploader \(test\)/);
    await scan(tab, "contribution: rights review form");
    await tab.check("input[name=decision][value=approved]");
    await tab.fill("#review-basis", "SYNTHETIC: written for the tests; own work");
    await tab.click("button:has-text('Record the review')");
    assert.match(await main(tab), /Approved and published\./);
    assert.match(
      await main(tab),
      /Ben Reviewer \(test\) approved \(version 1, revision 2, record and text\)/,
    );
    await scan(tab, "contribution: published");
    await tab.click("a:has-text('See the public record')");
    assert.match(new URL(tab.url()).pathname, /^\/works\//);
    assert.match((await tab.textContent("h1")) ?? "", /Un essai synthétique/);

    // Pasted text, without consent to publication: kept, never submitted.
    await tab.goto(`${site.web}/staff/contribute`);
    await fillClaims(tab, false);
    await tab.fill("#text", "SYNTHETIC pasted text.\nSecond line.");
    await tab.fill("#title", "Pasted notes");
    await tab.click("button:has-text('Upload')");
    assert.match(new URL(tab.url()).pathname, /^\/staff\/contributions\//);
    assert.match(await main(tab), /Uploaded\. Text extraction is pending/);
    await staff.drain();
    await tab.reload();
    assert.match(
      await main(tab),
      /did not consent to publication, so this contribution is kept but cannot be submitted/,
    );
    assert.match(await main(tab), /pasted text · text\/plain/);
    await scan(tab, "contribution: no consent to publish");
  } finally {
    await context.close();
  }
  assert.deepEqual(refused, [], "no request left the web app");
  assert.deepEqual(scanner?.refused, [], "no request left the web app (scans)");

  const failures = scans.flatMap((s) =>
    s.axe.violations.map(
      (v) => `${s.state} @${s.width}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target).join(", ")}`,
    ),
  );
  assert.deepEqual(failures, [], "axe violations");
  const low = scans.flatMap((s) =>
    s.contrast
      .filter((e) => e.backgroundImage || e.ratio < e.required)
      .map(
        (e) =>
          `${s.state} @${s.width}: ${e.element} "${e.text}" ${e.foreground} on ${e.background} = ${e.ratio}`,
      ),
  );
  assert.deepEqual(low, [], "text below its contrast ratio");
  const wide = scans
    .filter((s) => s.pageWidth > s.width)
    .map((s) => `${s.state} @${s.width}: ${s.pageWidth} px`);
  assert.deepEqual(wide, [], "pages wider than the window");
  const tokens = colourTokens();
  const name = (hex: string) => Object.keys(tokens).filter((t) => tokens[t] === hex);
  const listed = new Set(PAIRS.filter((p) => p.kind !== "non-text").map((p) => `${p.fg} on ${p.bg}`));
  const unlisted = new Set(
    scans
      .flatMap((s) => s.contrast)
      .filter(
        (e) => !name(e.foreground).some((f) => name(e.background).some((b) => listed.has(`${f} on ${b}`))),
      )
      .map((e) => `${e.foreground} on ${e.background} (${e.element})`),
  );
  assert.deepEqual([...unlisted], [], "rendered text pairs missing from the token table");
});

test("forms from another site are refused, a revoked token signs the browser out, an API outage is said", async () => {
  const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
  const post = (path: string, headers: Record<string, string>, body = "") =>
    fetch(`${site.web}${path}`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
      body,
    });
  const cookie = `alexandria_staff=${staff.tokens.uploader}`;
  const before = (await contributions(staff.tokens.uploader)).length;
  const fields = form({
    origin: "o",
    obtained: "o",
    basis: "own_work",
    statement: "s",
    consent_store: "on",
    consent_process: "on",
    text: "SYNTHETIC",
  });
  for (const origin of [undefined, "http://elsewhere.example", "null"]) {
    const headers: Record<string, string> = { cookie, ...(origin ? { origin } : {}) };
    assert.equal((await post("/staff/contributions", headers, fields)).status, 403, `origin ${origin}`);
    assert.equal((await post("/staff/session", headers, form({ token: staff.tokens.uploader }))).status, 403);
    assert.equal((await post("/staff/sign-out", headers)).status, 403);
  }
  assert.equal((await contributions(staff.tokens.uploader)).length, before, "nothing was created");
  // From this site, without a cookie: sent to sign in, nothing created.
  const anonymous = await post("/staff/contributions", { origin: site.web }, fields);
  assert.equal(anonymous.status, 303);
  assert.equal(new URL(anonymous.headers.get("location") ?? "", site.web).pathname, "/staff/sign-in");
  assert.equal((await contributions(staff.tokens.uploader)).length, before);

  // A revoked token: the next page says so and asks to sign in again.
  const { token, tokenId } = await staff.issue(staff.ids.uploader);
  const { context } = await localContext(browser, site.web, { viewport: DESKTOP });
  const tab = await context.newPage();
  try {
    await signIn(tab, token);
    assert.equal(new URL(tab.url()).pathname, "/staff");
    await staff.revoke(tokenId);
    await tab.goto(`${site.web}/staff`);
    assert.equal(new URL(tab.url()).pathname, "/staff/sign-in");
    assert.match(await main(tab), /Your sign-in is no longer accepted: the token was revoked\./);
    await scan(tab, "sign-in: token revoked");

    // The API unreachable: the page says so; nothing is shown as if known.
    await signIn(tab, staff.tokens.uploader);
    site.fault = "unavailable";
    try {
      await tab.goto(`${site.web}/staff`);
      assert.match(await main(tab), /This could not be loaded/);
      assert.match(await main(tab), /reference proxy-fault-0001/);
      await scan(tab, "dashboard: API unavailable");
    } finally {
      site.fault = "none";
    }
    // A signed-in member without a staff role cannot contribute.
    await signIn(tab, staff.tokens.contributor);
    assert.match(await main(tab), /Not allowed This account has no staff role \(reviewer or admin\)/);
  } finally {
    await context.close();
  }
  const failures = scans
    .filter((s) => s.state.startsWith("sign-in: token revoked") || s.state.startsWith("dashboard: API"))
    .flatMap((s) => s.axe.violations.map((v) => `${s.state} @${s.width}: ${v.id}`));
  assert.deepEqual(failures, []);
});
