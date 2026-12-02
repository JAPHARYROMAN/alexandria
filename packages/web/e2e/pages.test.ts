// M03-T05 acceptance: the search and work pages render real catalogue records, and each state
// (empty, results, no results, approximate only, partial source, external results, error) is shown
// as itself. See harness.ts for the setup and where the data comes from.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FederatedPage } from "../../core/src/search/federation.ts";
import {
  API_TIMEOUT_MS,
  apiJson,
  BUDGET_MS,
  links,
  linksNamed,
  page,
  type Site,
  SLOW_MS,
  startSite,
  visibleText,
} from "./harness.ts";

const PRINCIPIA_ISBN13 = "9780520009288"; // recorded: an Open Library edition this library does not hold

let site: Site;

before(async () => {
  site = await startSite();
});

after(async () => {
  await site?.close();
});

const NOINDEX = '<meta name="robots" content="noindex"/>';
const search = (q: string, extra = "") => `/?${new URLSearchParams({ q })}${extra}`;

test("with no query the search page shows the form and nothing else: no results, counts or errors", async () => {
  const p = await page(site, "/");
  assert.equal(p.status, 200);
  assert.match(p.html, /<search>\s*<form[^>]*action="\/"/);
  assert.match(p.text, /Enter a title, an author or an identifier/);
  assert.doesNotMatch(p.text, /In this library|match|unavailable|could not/);
  assert.doesNotMatch(p.html, /role="alert"/);
});

test("results are the API's records for the query, linked to their work pages and sources", async () => {
  const p = await page(site, search("summa"));
  const api = await apiJson<FederatedPage>(site, "/api/v1/search?q=summa");
  assert.equal(p.status, 200);
  assert.ok(api.results.length > 0);
  assert.match(p.text, /In this library/);
  assert.match(p.text, new RegExp(`${api.total_matches} works? match`));
  assert.ok(!p.html.includes(NOINDEX), "a page of results is indexable as before");
  const items = p.html.match(/<li class="result">/g) ?? [];
  assert.equal(items.length, api.results.length, "one item per API result, no more");
  const hrefs = links(p.html);
  for (const r of api.results) {
    assert.ok(hrefs.includes(`/works/${r.work_id}`), `link to ${r.title}`);
    assert.ok(p.text.includes(r.title), r.title);
    // The work's own source record is linked; its edition records are counted, and listed on the work page.
    for (const s of r.sources) if (s.url && s.record_kind === "work") assert.ok(hrefs.includes(s.url), s.url);
    const editions = r.sources.filter((s) => s.record_kind === "edition").length;
    if (editions > 0 && r.sources.some((s) => s.record_kind === "work"))
      assert.deepEqual(
        linksNamed(p.html, new RegExp(`^${editions} edition records?$`)).filter((h) => h.includes(r.work_id)),
        [`/works/${r.work_id}#sources-heading`],
        r.title,
      );
  }
  assert.match(p.text, /Source: Open Library OL15314568W ?, 2 edition records/);
  assert.match(p.text, /Description only|Access not yet determined/);
  assert.ok(api.results.some((r) => r.work_id === site.ids.harvested));
});

test("no results is an explanation from the API, not an empty list or an error", async () => {
  const p = await page(site, search("qqxyzzy"));
  const api = await apiJson<FederatedPage>(site, "/api/v1/search?q=qqxyzzy");
  assert.equal(p.status, 200);
  assert.ok(api.explanation);
  assert.ok(p.text.includes(api.explanation.message), api.explanation.message);
  assert.doesNotMatch(p.text, /In this library|unavailable/);
  assert.doesNotMatch(p.html, /role="alert"/);
});

test("when every result is only a similar spelling the page says so (D-09)", async () => {
  const p = await page(site, search("bleek house"));
  assert.match(p.text, /Nothing in the catalogue matches "bleek house" exactly; the result is a similar/);
  assert.match(p.text, /Bleak House/);
  assert.match(p.text, /Similar spelling/);
  const exact = await page(site, search("bleak house"));
  assert.doesNotMatch(exact.text, /Nothing in the catalogue matches/);
});

test("a source that answers too late is named, and checking again shows its late answer (D-10)", async () => {
  site.source.slow.add(PRINCIPIA_ISBN13);
  try {
    const p = await page(site, search(PRINCIPIA_ISBN13));
    assert.equal(p.status, 200);
    assert.ok(p.text.includes(`Open Library did not answer within ${BUDGET_MS} ms`));
    assert.match(p.text, /Check Open Library again/);
    const again = linksNamed(p.html, /^Check Open Library again$/);
    assert.deepEqual(again, [search(PRINCIPIA_ISBN13)], "check again repeats the same search");
    assert.doesNotMatch(p.text, /Found at other sources/);
    assert.doesNotMatch(p.html, /role="alert"/, "a partial answer is not an error");
    // The late answer arrives after the page was sent, and is cached.
    await new Promise((r) => setTimeout(r, SLOW_MS - BUDGET_MS + 300));
  } finally {
    site.source.slow.delete(PRINCIPIA_ISBN13);
  }

  // Checking again shows the record the late answer brought, labelled as not held here.
  const p = await page(site, search(PRINCIPIA_ISBN13));
  assert.match(p.text, /Found at other sources/);
  assert.match(p.text, /Principia: Vol\. 1 The Motion of Bodies/);
  assert.match(p.text, /Not held by this library/);
  assert.match(
    p.text,
    /At Open Library \(OL7708128M\), retrieved \d{4}-\d\d-\d\d \d\d:\d\d UTC by an earlier lookup/,
  );
  assert.ok(links(p.html).includes("https://openlibrary.org/books/OL7708128M"));
  assert.doesNotMatch(p.text, /Check Open Library again|In this library/);
});

test("a source outage is a partial-source warning with check again, not an error and not 'not found there' (M03-T07)", async () => {
  // Gold query Q62: an ISBN this library does not hold, so Open Library is asked.
  const isbn = "9783451312229";
  for (const outage of ["503", "reset"] as const) {
    site.source.outage = outage;
    try {
      const p = await page(site, search(isbn));
      const api = await apiJson<FederatedPage>(site, `/api/v1/search?q=${isbn}`);
      assert.equal(p.status, 200, outage);
      assert.equal(api.partial_coverage, true, outage);
      assert.equal(api.coverage[0]?.status, "failed", outage);
      assert.match(
        p.text,
        /Open Library could not be asked \(a network or server error\), so it may hold records for this identifier that are not shown\./,
        outage,
      );
      assert.deepEqual(
        linksNamed(p.html, /^Check Open Library again$/),
        [search(isbn)],
        `${outage}: check again`,
      );
      assert.doesNotMatch(p.html, /role="alert"/, `${outage}: a partial answer, not an error`);
      assert.doesNotMatch(p.text, /Found at other sources|has no record|In this library/, outage);
    } finally {
      site.source.outage = null;
    }
  }
});

test("a lookup refused by policy or the daily budget is a warning without 'check again' (B-L1)", async () => {
  const isbn = "9783451312229";
  site.source.outage = "policy";
  try {
    const p = await page(site, search(isbn));
    const api = await apiJson<FederatedPage>(site, `/api/v1/search?q=${isbn}`);
    assert.equal(api.coverage[0]?.status, "failed");
    assert.equal(api.coverage[0]?.retryable, false);
    assert.match(p.text, /Open Library could not be asked \(the request was not permitted by policy/);
    assert.deepEqual(linksNamed(p.html, /again$/), [], "asking again would only be refused again");
    assert.doesNotMatch(p.html, /role="alert"/);
  } finally {
    site.source.outage = null;
  }
});

test("matches the filters exclude are named without a count, with a way to see them (B-M2)", async () => {
  const p = await page(site, search("summa", "&language=zzz"));
  assert.match(p.text, /"summa" matches works in the catalogue, but none pass the filters\./);
  assert.doesNotMatch(p.text, /\d+ works? match/);
  assert.deepEqual(linksNamed(p.html, /^Search without the filters$/), [search("summa")]);
  const unfiltered = await page(site, search("summa"));
  assert.ok((unfiltered.html.match(/<li class="result">/g) ?? []).length > 0, "the link leads to the list");
});

test("a count of matches is shown only above a working result list (AX-106.03)", async () => {
  // Every search state the app has; a count may appear only with results whose links all work.
  const states: Array<[string, () => void]> = [
    [search("summa"), () => {}],
    [search("bleek house"), () => {}],
    [search("qqxyzzy"), () => {}],
    [search("principia", "&published_from=soon"), () => {}],
    [search("summa", "&access_status=metadata_only"), () => {}],
    // M03-end review B-M2: matches that the filters exclude (it used to say "1 work match").
    [search("summa", "&language=zzz"), () => {}],
    [search(PRINCIPIA_ISBN13), () => {}],
    [
      search("9783451312229"),
      () => {
        site.source.outage = "503";
      },
    ],
    [
      search("summa"),
      () => {
        site.fault = "unavailable";
      },
    ],
    [
      search("summa"),
      () => {
        site.fault = "unreadable";
      },
    ],
  ];
  let counted = 0;
  for (const [path, arrange] of states) {
    arrange();
    let p: Awaited<ReturnType<typeof page>>;
    try {
      p = await page(site, path);
    } finally {
      site.fault = "none";
      site.source.outage = null;
    }
    // Any number next to works, results, records or matches is a count (M03-end review B-M2).
    const counts = [...p.text.matchAll(/(\d[\d,]*)\s+(?:works?|results?|records?|matches)\b(\s+match)?/g)];
    const items = (p.html.match(/<li class="result">/g) ?? []).length;
    const workLinks = links(p.html).filter((h) => /^\/works\/[0-9a-f-]{36}$/.test(h));
    const local = counts.some((c) => /works?\s+match/.test(c[0]));
    if (!local) assert.equal(workLinks.length, 0, `${path}: no count of works, so no local results`);
    if (counts.length === 0) continue;
    counted++;
    for (const c of counts) assert.ok(Number(c[1]) > 0, `${path}: a count is never zero ("${c[0]}")`);
    // Every count stands above a list: local works with working links, or the external records.
    assert.ok(items > 0, `${path}: the count stands above a result list`);
    if (local) assert.ok(workLinks.length > 0, `${path}: a count of works stands above the works`);
    for (const href of new Set(workLinks)) {
      const w = await page(site, href);
      assert.equal(w.status, 200, `${path}: ${href} works`);
    }
  }
  assert.ok(counted >= 3, "some states do show a count");
});

test("an API that fails, drops the connection or answers garbage is an error, never 'no results'", async () => {
  // M03-end review: also a 404 from a gateway in front of the API, an answer of another shape
  // (B-M4: it crashed the page into an empty shell) and an API that never answers.
  for (const [fault, reference] of [
    ["unavailable", "proxy-fault-0001"],
    ["reset", null],
    ["unreadable", "proxy-fault-0002"],
    ["gateway404", null],
    ["wrong_shape", "proxy-fault-0003"],
    ["silent", null],
  ] as const) {
    site.fault = fault;
    try {
      const p = await page(site, search("principia", "&language=lat"));
      assert.equal(p.status, 200, fault);
      assert.doesNotMatch(
        p.html,
        /id="__next_error__"/,
        `${fault}: rendered on the server, not the error shell`,
      );
      assert.ok(p.html.includes(NOINDEX), `${fault}: a failed search is not indexed (B-L4)`);
      assert.match(p.html, /role="alert"/, fault);
      assert.match(p.text, /The search is unavailable right now/, fault);
      assert.match(p.text, /This is not the same as there being no results/, fault);
      assert.doesNotMatch(p.text, /In this library|injected/, `${fault}: no results and no internal detail`);
      if (reference) assert.match(p.text, new RegExp(`Reference for reports: ${reference}`), fault);
      else assert.doesNotMatch(p.text, /Reference for reports/, fault);
      assert.ok(links(p.html).includes(search("principia", "&language=lat")), `${fault}: try again`);
    } finally {
      site.fault = "none";
    }
  }
});

test("a search the API refuses says why and offers to start again", async () => {
  const p = await page(site, search("principia", "&published_from=soon"));
  assert.match(p.html, /role="alert"/);
  assert.match(p.text, /This search could not be run/);
  assert.match(p.text, /published_from/);
  assert.ok(links(p.html).includes(search("principia")), "start again keeps only the words");
  assert.ok(p.html.includes(NOINDEX), "a refused search is not a page of results: not indexed");
});

test("a query the API refuses for itself offers a fresh start, not the same query again (B-L3)", async () => {
  const tooLong = "principia ".repeat(31); // over the API's 300 characters
  const p = await page(site, search(tooLong));
  assert.match(p.html, /role="alert"/);
  assert.match(p.text, /This search could not be run/);
  assert.deepEqual(linksNamed(p.html, /^Start again$/), ["/"]);
});

test("a work page shows the passport: known fields, editions, provenance, rights, and nothing withheld", async () => {
  const p = await page(site, `/works/${site.ids.controlled}`);
  assert.equal(p.status, 200);
  assert.match(p.text, /Tractatus de sphaera/);
  assert.match(p.text, /Original title De sphaera mundi/);
  assert.match(p.text, /Creators Johannes de Sacrobosco \(author\)/);
  assert.match(p.text, /Created About 1230/);
  assert.match(p.text, /Original language Latin/);
  assert.match(p.text, /F\.02 /);
  assert.match(p.text, /Sphaera mundi/);
  assert.match(p.text, /Publisher Ratdolt/);
  assert.match(p.text, /OCLC 12345678/);
  assert.match(p.text, /Preservation priority High\. test: only early printed copy/);
  assert.match(p.text, /Index its description Yes A recorded rights decision allows it/);
  assert.match(p.text, /Share copies No Not allowed: the rights have not been determined/);
  assert.match(p.text, /Related works Not available yet\./);
  assert.match(p.text, /Citations Not available yet\./);
  assert.match(p.text, /Content fingerprints Not held\./);
  assert.match(p.text, /entered in this library directly/);
  assert.doesNotMatch(p.html, /Withheld Sphaera|Secret Press/, "an edition without rights is absent");
});

test("a harvested work's page lists every edition and each source record's retrieval and hash", async () => {
  const p = await page(site, `/works/${site.ids.harvested}`);
  const { work } = await apiJson<{
    work: { editions: unknown[]; sources: Array<{ record_sha256: string; external_id: string }> };
  }>(site, `/api/v1/works/${site.ids.harvested}`);
  assert.equal(p.status, 200);
  assert.match(p.text, /Summa Theologica/);
  const editionItems = p.html.match(/<li class="result">/g) ?? [];
  assert.equal(editionItems.length, work.editions.length);
  assert.ok(work.sources.length > 0);
  for (const s of work.sources) {
    assert.ok(p.text.includes(s.record_sha256), s.external_id);
    assert.ok(p.text.includes(`Open Library ${s.external_id}`), s.external_id);
  }
  assert.ok(links(p.html).includes("https://openlibrary.org/works/OL15314568W"));
});

test("a work with little recorded shows each missing field as unknown, with the reason", async () => {
  const p = await page(site, `/works/${site.ids.bare}`);
  assert.equal(p.status, 200);
  assert.match(p.text, /Anonymous fragment/);
  assert.match(p.text, /Creators Unknown\. /);
  assert.match(p.text, /Created Unknown\. The sources do not state a date\./);
  assert.match(p.text, /Knowledge domains Not assessed\. /);
  assert.match(p.text, /Preservation priority Not assessed\. /);
  assert.match(p.text, /No editions are recorded for this work\./);
  assert.doesNotMatch(p.html, /class="byline"/, "no byline is invented");
});

test("an address that matches no page is a 404 with the not-found page in the HTML", async () => {
  const p = await page(site, "/no-such-page");
  assert.equal(p.status, 404);
  assert.match(p.text, /Not in this catalogue/);
});

test("an unknown, invalid or unindexable work is not found; a merged work points to its survivor", async () => {
  for (const id of [randomUUID(), "not-a-work", site.ids.hidden]) {
    const p = await page(site, `/works/${id}`);
    assert.equal(p.status, 404, id);
    assert.ok(p.html.includes('<meta name="robots" content="noindex"/>'), id);
    // D-11 (fixed in M03-T06): the not-found page is in the server-rendered HTML, readable without
    // JavaScript (visibleText drops <script> content, where Next.js otherwise put it).
    assert.match(p.text, /Not in this catalogue There is no record at this address/, id);
    assert.match(p.html, /<title>Not found · Alexandria<\/title>/, id);
    assert.doesNotMatch(p.html, /id="__next_error__"/, `${id}: not the empty error shell`);
    assert.doesNotMatch(p.html, /Not indexable/, "the hidden work's title never appears");
  }
  const merged = await page(site, `/works/${site.ids.merged}`);
  assert.match(merged.text, /This work has been merged/);
  assert.ok(links(merged.html).includes(`/works/${site.ids.survivor}`));
  assert.doesNotMatch(merged.text, /Merged duplicate/);
});

test("a work page whose API fails says the record is unavailable, not that it does not exist", async () => {
  // M03-end review: B-M3 (a 404 that is not the API's own "not_found" read as "does not exist"),
  // B-M4 (an answer of another shape crashed the page), B-L2 (the page waited for a silent API a
  // second time after the proxy had), B-L4 (failure pages were indexable).
  for (const fault of [
    "unavailable",
    "reset",
    "unreadable",
    "gateway404",
    "wrong_shape",
    "silent",
  ] as const) {
    site.fault = fault;
    try {
      const started = Date.now();
      const p = await page(site, `/works/${site.ids.controlled}`);
      const ms = Date.now() - started;
      assert.equal(p.status, 200, fault);
      assert.doesNotMatch(p.html, /id="__next_error__"/, `${fault}: rendered on the server`);
      assert.match(p.html, /role="alert"/, fault);
      assert.match(p.text, /The work record is unavailable right now/, fault);
      assert.doesNotMatch(p.text, /Not in this catalogue|Tractatus/, fault);
      assert.ok(p.html.includes(NOINDEX), `${fault}: not indexed`);
      assert.ok(links(p.html).includes(`/works/${site.ids.controlled}`), `${fault}: try again`);
      if (fault === "silent")
        assert.ok(ms < API_TIMEOUT_MS * 1.6, `the API was waited for once, not twice: ${ms} ms`);
    } finally {
      site.fault = "none";
    }
  }
});

test("an answer with one malformed entry is an error state rendered on the server (re-audit N10)", async () => {
  // The API's real answer with one entry broken: the page must not crash into the error shell.
  const first = (xs: unknown) => (xs as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
  const searchCases: Array<[string, (b: Record<string, unknown>) => void]> = [
    ["a result without its title", (b) => delete first(b.results).title],
    ["a null result", (b) => (b.results as unknown[]).splice(0, 1, null)],
    ["a result's source without its name", (b) => delete first(first(b.results).sources).source_name],
    ["a null coverage entry", (b) => (b.coverage = [null])],
  ];
  for (const [label, malform] of searchCases) {
    site.fault = "malformed";
    site.malform = malform;
    try {
      const p = await page(site, search("summa"));
      assert.equal(p.status, 200, label);
      assert.doesNotMatch(p.html, /id="__next_error__"/, `${label}: rendered on the server`);
      assert.match(p.html, /role="alert"/, label);
      assert.match(p.text, /The search is unavailable right now/, label);
      assert.match(p.text, /Reference for reports: proxy-fault-0004/, label);
    } finally {
      site.fault = "none";
    }
  }
  const workCases: Array<[string, (b: Record<string, unknown>) => void]> = [
    ["an edition without its title", (b) => delete first((b.work as Record<string, unknown>).editions).title],
    ["no sources_withheld", (b) => delete (b.work as Record<string, unknown>).sources_withheld],
    ["a null date field", (b) => ((b.work as Record<string, unknown>).created = null)],
    [
      "a known field without its value",
      (b) => ((b.work as Record<string, unknown>).form = { status: "known" }),
    ],
  ];
  for (const [label, malform] of workCases) {
    site.fault = "malformed";
    site.malform = malform;
    try {
      const p = await page(site, `/works/${site.ids.controlled}`);
      assert.equal(p.status, 200, label);
      assert.doesNotMatch(p.html, /id="__next_error__"/, `${label}: rendered on the server`);
      assert.match(p.html, /role="alert"/, label);
      assert.match(p.text, /The work record is unavailable right now/, label);
    } finally {
      site.fault = "none";
    }
  }
});

test("a client cannot hand the work page a failure through the proxy's header", async () => {
  const forged = encodeURIComponent(
    JSON.stringify({
      kind: "error",
      status: 503,
      code: "unavailable",
      message: "forged",
      correlationId: "x",
    }),
  );
  const res = await fetch(`${site.web}/works/${site.ids.controlled}`, {
    headers: { "x-alexandria-work-failure": forged },
  });
  const text = visibleText(await res.text());
  assert.equal(res.status, 200);
  assert.match(text, /Tractatus de sphaera/);
  assert.doesNotMatch(text, /unavailable right now/);
});

test("a work whose source records are withheld never reads as entered here directly (B-M1)", async () => {
  const api = await apiJson<{ work: { title: string; sources: unknown[]; sources_withheld: boolean } }>(
    site,
    `/api/v1/works/${site.ids.withheld}`,
  );
  assert.deepEqual(api.work.sources, []);
  assert.equal(api.work.sources_withheld, true);
  const w = await page(site, `/works/${site.ids.withheld}`);
  assert.equal(w.status, 200);
  assert.match(
    w.text,
    /This work's source records are not shown, because their rights or this library's policies do not permit it\./,
  );
  assert.doesNotMatch(w.text, /entered in this library directly/i);
  const first = api.work.title.split(/\s+/).slice(0, 2).join(" ");
  const s = await page(site, search(first));
  assert.match(s.text, /Source records not shown: their rights or this library's policies do not permit it/);
  assert.doesNotMatch(s.text, /Entered in this library directly/);
  // A work that truly has no source record still says so.
  const direct = await page(site, `/works/${site.ids.bare}`);
  assert.match(direct.text, /entered in this library directly/);
});
