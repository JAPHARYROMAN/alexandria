// M03-T02 acceptance: the versioned search API.
// - An exact ISBN returns the owning work at rank 1.
// - A typo query finds the work in the top 10.
// - Walking every page gives each match once, in order, with nothing left out.
// - Each filter has a negative test.
// - A zero-result response is a 200 with an explanation, not an error.
// Data: the RECORDED Open Library fixtures harvested through the real M02 harvest, plus works,
// editions and rights grants made through the real catalogue and rights APIs.
import assert from "node:assert/strict";
import { type AddressInfo, connect } from "node:net";
import { after, before, test } from "node:test";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { createApiServer, type RequestLogEntry } from "../../src/api/http.ts";
import { parseHistoricalDate } from "../../src/catalogue/historical-date.ts";
import { createEdition, createWork, type NewEdition, type NewWork } from "../../src/catalogue/works.ts";
import { type CohortDefinition, createCohort, runHarvest } from "../../src/discovery/harvest.ts";
import { type Actor, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import { runSearchConsumerCycle } from "../../src/search/documents.ts";
import {
  encodeCursor,
  interpretIdentifier,
  SearchError,
  type SearchPage,
  type SearchRequest,
  search,
} from "../../src/search/query.ts";
import {
  approveOpenLibrary,
  openLibrarySource,
  recordedTransport,
} from "../discovery/fixtures/harvest-fixtures.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

const PRINCIPIA_COHORT: CohortDefinition = {
  subjects: [],
  works: ["OL104736W"],
  maxWorks: 1,
  maxEditionsPerWork: 200,
  maxRequests: 20,
};
const SUBJECT_COHORT: CohortDefinition = {
  subjects: ["incunabula"],
  works: [],
  maxWorks: 3,
  maxEditionsPerWork: 2,
  maxRequests: 30,
};

let db: Database;
let admin: Actor;
const ids: Record<string, string> = {};
/** Works whose titles share the word "zephyrine" and score identically: pagination must break ties. */
const PAGED = 23;

async function work(key: string, w: NewWork, editions: Array<Omit<NewEdition, "workId">> = []) {
  const id = await createWork(db, admin, w);
  const objects: Array<{ kind: "work" | "edition"; id: string }> = [{ kind: "work", id }];
  for (const e of editions)
    objects.push({ kind: "edition", id: await createEdition(db, admin, { ...e, workId: id }) });
  for (const object of objects)
    await recordRightsDecision(db, admin, {
      object,
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
  ids[key] = id;
}

const date = (text: string) => parseHistoricalDate(text);

before(async () => {
  db = await freshDb();
  const adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
  admin = await loadActor(db, adminId);
  await approveOpenLibrary(db, adminId);
  const harvester = systemActor("system:harvest");
  for (const [cohort, def] of [
    ["principia", PRINCIPIA_COHORT],
    ["incunabula", SUBJECT_COHORT],
  ] as const) {
    const source = openLibrarySource(recordedTransport(db));
    await createCohort(db, harvester, "open-library", cohort, def, source);
    await runHarvest(db, { source, cohortId: cohort });
  }
  await work(
    "miserables",
    { title: "Les Misérables", form: "book", originalLanguage: "fre", creators: [{ name: "Hugo, Victor" }] },
    [
      {
        title: "Les Misérables",
        language: "fre",
        published: date("1862"),
        identifiers: [{ type: "isbn13", value: "978-2-07-040850-4" }],
      },
    ],
  );
  await work("bleak", { title: "Bleak House", form: "book", creators: [{ name: "Charles Dickens" }] }, [
    { title: "Bleak House", language: "eng", published: date("1853") },
  ]);
  await work("bleakmap", { title: "A Map of Bleak House Farm", form: "map" }, [
    { title: "A Map of Bleak House Farm", language: "eng", published: date("1790") },
  ]);
  await work("undated", { title: "Bleak House Undated Notes", form: "book" });
  await work("hardtimes", { title: "Hard Times", form: "book" }, [{ title: "Hard Times", language: "eng" }]);
  // A longer title whose six editions all carry the exact title: more text and more editions.
  await work(
    "hardtimesplay",
    { title: "Hard Times Revisited", form: "book" },
    Array.from({ length: 6 }, () => ({ title: "Hard Times", language: "eng" })),
  );
  await work("prozess", { title: "Der Process", form: "book", originalLanguage: "ger" }, [
    { title: "The Trial", language: "eng", published: date("1937") },
  ]);
  for (let i = 0; i < PAGED; i++) await work(`paged${i}`, { title: "Zephyrine study", form: "book" });
  await runSearchConsumerCycle(db);
});

after(async () => {
  await db?.close();
});

const run = (req: SearchRequest) => search(db, req);
const workIds = (p: SearchPage) => p.results.map((r) => r.work_id);

async function olidWork(olid: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    "select work_id::text as id from identifier where type = 'olid_work' and value = $1",
    [olid],
  );
  assert.ok(r.rows[0], `${olid} harvested`);
  return r.rows[0].id;
}

async function rejects(req: SearchRequest, code: string, field: string) {
  await assert.rejects(run(req), (e: unknown) => {
    assert.ok(e instanceof SearchError, String(e));
    assert.equal(e.code, code);
    assert.equal(e.field, field);
    return true;
  });
}

test("queries are read as identifiers only when they are well-formed identifiers", () => {
  assert.deepEqual(interpretIdentifier("0-306-40615-2").identifiers, [
    "isbn10:0306406152",
    "isbn13:9780306406157",
  ]);
  assert.deepEqual(interpretIdentifier("ISBN 978-0-306-40615-7").identifiers, [
    "isbn13:9780306406157",
    "isbn10:0306406152",
  ]);
  assert.deepEqual(interpretIdentifier("isbn:9791234567896").identifiers, ["isbn13:9791234567896"]);
  assert.deepEqual(interpretIdentifier("ol104736w").identifiers, ["olid_work:OL104736W"]);
  assert.deepEqual(interpretIdentifier("OL7038224M").identifiers, ["olid_edition:OL7038224M"]);
  assert.deepEqual(interpretIdentifier("https://doi.org/10.1000/XYZ.1").identifiers, ["doi:10.1000/xyz.1"]);
  assert.deepEqual(interpretIdentifier("doi:10.1000/abc").identifiers, ["doi:10.1000/abc"]);
  assert.deepEqual(interpretIdentifier("oclc:00012345").identifiers, ["oclc:12345"]);
  const badCheck = interpretIdentifier("9780306406158");
  assert.deepEqual(badCheck.identifiers, []);
  assert.match(badCheck.notes.join(), /checksum mismatch; searched as text/);
  assert.deepEqual(interpretIdentifier("Faust: eine Tragödie").identifiers, []);
  assert.deepEqual(interpretIdentifier("1984").identifiers, []);
  // M03-end review A-L1: a prefix that is an Object.prototype name is text, not an identifier.
  for (const q of ["constructor: a novel", "toString: notes", "hasOwnProperty: x"])
    assert.deepEqual(interpretIdentifier(q).identifiers, [], q);
});

test("an exact ISBN returns the owning work at rank 1, in any of its written forms", async () => {
  const principia = await olidWork("OL104736W");
  const { rows } = await db.query<{ value: string }>(
    `select i.value from identifier i join edition e on e.id = i.edition_id
      where i.type = 'isbn10' and e.work_id = $1
        and not exists (select 1 from identifier o where o.type = 'isbn10' and o.value = i.value
                         and o.edition_id <> i.edition_id)
      order by i.value limit 1`,
    [principia],
  );
  const isbn10 = rows[0]?.value;
  assert.ok(isbn10, "a Principia edition with an ISBN-10 of its own");
  const isbn13 = interpretIdentifier(isbn10).identifiers[1]?.slice("isbn13:".length) ?? "";
  const hyphenated = `${isbn13.slice(0, 3)}-${isbn13.slice(3, 4)}-${isbn13.slice(4, 12)}-${isbn13.slice(12)}`;
  for (const q of [isbn10, isbn13, hyphenated, `ISBN ${isbn10}`]) {
    const p = await run({ q });
    assert.equal(p.results[0]?.work_id, principia, `rank 1 for ${q}`);
    assert.equal(p.query.interpreted_as, "identifier");
    assert.equal(p.results[0]?.match.kind, "identifier");
    assert.equal(p.explanation, null);
  }
  const own = await run({ q: "9782070408504" });
  assert.deepEqual(workIds(own), [ids.miserables]);
  assert.equal(own.results[0]?.match.identifier, "isbn13:9782070408504");
});

test("a misspelled or accent-free query finds the work in the top 10", async () => {
  const principia = await olidWork("OL104736W");
  const cases: Array<[string, string]> = [
    ["Philosophiae naturalis principa mathematca", principia],
    ["principia mathmatica", principia],
    ["bleak hosue", ids.bleak as string],
    ["bleek house", ids.bleak as string],
    ["les miserables", ids.miserables as string],
    ["victor hugo miserables", ids.miserables as string],
    ["dikens", ids.bleak as string],
    ["teh trial", ids.prozess as string],
  ];
  for (const [q, want] of cases) {
    const p = await run({ q, limit: 10 });
    const rank = workIds(p).indexOf(want);
    assert.ok(
      rank >= 0,
      `"${q}" finds the work in the top 10 (got ${p.results.map((r) => r.title).join(" | ")})`,
    );
  }
  const exact = await run({ q: "Bleak House" });
  assert.equal(exact.results[0]?.work_id, ids.bleak, "the exact title outranks longer titles containing it");
  assert.equal(exact.results[0]?.match.kind, "text");
  const hard = await run({ q: "hard times" });
  assert.deepEqual(
    workIds(hard).slice(0, 2),
    [ids.hardtimes, ids.hardtimesplay],
    "the exact work title wins",
  );
  const fuzzy = await run({ q: "bleak hosue" });
  assert.equal(fuzzy.results.find((r) => r.work_id === ids.bleak)?.match.kind, "approximate");
});

test("walking every page gives each match once, in order, with nothing left out", async () => {
  const all = await run({ q: "zephyrine", limit: 50 });
  assert.equal(all.results.length, PAGED);
  assert.equal(all.total_matches, PAGED);
  assert.equal(all.next_cursor, null);
  assert.equal(
    new Set(all.results.map((r) => r.score)).size,
    1,
    "every match scores the same: ties decide order",
  );
  for (const size of [1, 4, 7, 22, 23]) {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const p: SearchPage = await run({ q: "zephyrine", limit: size, cursor });
      assert.equal(p.total_matches, PAGED);
      assert.ok(p.results.length <= size);
      seen.push(...workIds(p));
      cursor = p.next_cursor;
      pages++;
    } while (cursor && pages < 100);
    assert.deepEqual(seen, workIds(all), `page size ${size}: same works, same order`);
    assert.equal(new Set(seen).size, PAGED, `page size ${size}: no duplicates`);
    assert.equal(pages, Math.ceil(PAGED / size));
  }
  const mixed: string[] = [];
  let cursor: string | null = null;
  do {
    const p: SearchPage = await run({ q: "bleak house", limit: 1, cursor });
    mixed.push(...workIds(p));
    cursor = p.next_cursor;
  } while (cursor);
  assert.deepEqual(
    mixed,
    workIds(await run({ q: "bleak house", limit: 50 })),
    "differing scores page the same way",
  );
});

test("cursors are bound to their query and filters, and malformed ones are refused", async () => {
  const p = await run({ q: "zephyrine", limit: 5 });
  assert.ok(p.next_cursor);
  await rejects({ q: "zephyrine house", cursor: p.next_cursor }, "invalid_cursor", "cursor");
  await rejects(
    { q: "zephyrine", cursor: p.next_cursor, filters: { forms: ["book"] } },
    "invalid_cursor",
    "cursor",
  );
  await rejects({ q: "zephyrine", cursor: "not a cursor!" }, "invalid_cursor", "cursor");
  await rejects(
    { q: "zephyrine", cursor: Buffer.from("{}").toString("base64url") },
    "invalid_cursor",
    "cursor",
  );
  const decoded = JSON.parse(Buffer.from(p.next_cursor, "base64url").toString("utf8"));
  await rejects(
    { q: "zephyrine", cursor: encodeCursor(decoded.h, { score: "1; drop table work", workId: decoded.w }) },
    "invalid_cursor",
    "cursor",
  );
  const next = await run({ q: "zephyrine", limit: 5, cursor: p.next_cursor });
  assert.equal(next.results.length, 5);
});

test("each filter keeps what it names and excludes what it does not", async () => {
  const principia = await olidWork("OL104736W");
  const has = (p: SearchPage, id: string | undefined) => workIds(p).includes(id as string);

  const fre = await run({ q: "les miserables bleak house", filters: { languages: ["fre"] } });
  assert.ok(has(await run({ q: "bleak house" }), ids.bleak));
  const engOnly = await run({ q: "bleak house", filters: { languages: ["fre"] } });
  assert.ok(!has(engOnly, ids.bleak), "language: an English work is excluded by fre");
  assert.ok(fre.results.every((r) => r.languages.includes("fre")));
  const alias = await run({ q: "bleak house", filters: { languages: ["en"] } });
  assert.ok(has(alias, ids.bleak), "language: en matches eng");
  // M03-end review A-L3: a regional tag filters by its language.
  for (const tag of ["en-GB", "EN-us", "eng-x-old"])
    assert.ok(has(await run({ q: "bleak house", filters: { languages: [tag] } }), ids.bleak), tag);
  assert.ok(!has(await run({ q: "les miserables", filters: { languages: ["en"] } }), ids.miserables));

  const nineteenth = await run({ q: "bleak house", filters: { publishedFrom: 1800, publishedTo: 1899 } });
  assert.ok(has(nineteenth, ids.bleak));
  assert.ok(!has(nineteenth, ids.bleakmap), "date: a 1790 work is excluded from 1800-1899");
  assert.ok(!has(nineteenth, ids.undated), "date: a work with no publication date is excluded");
  const early = await run({ q: "bleak house", filters: { publishedTo: 1799 } });
  assert.deepEqual(workIds(early), [ids.bleakmap]);
  assert.ok(!has(await run({ q: "bleak house", filters: { publishedFrom: 1854 } }), ids.bleak));

  const maps = await run({ q: "bleak house", filters: { forms: ["map"] } });
  assert.deepEqual(workIds(maps), [ids.bleakmap], "form: only the map");

  const meta = await run({ q: "bleak house", filters: { accessStatuses: ["metadata_only"] } });
  assert.ok(has(meta, ids.bleak));
  const held = await run({ q: "bleak house", filters: { accessStatuses: ["unknown"] } });
  assert.deepEqual(held.results, [], "access status: no work has an artifact");
  assert.equal(held.explanation?.code, "filtered_out");

  const fromOl = await run({ q: "principia", filters: { sources: ["open-library"] } });
  assert.ok(has(fromOl, principia));
  const olBleak = await run({ q: "bleak house", filters: { sources: ["open-library"] } });
  assert.ok(!has(olBleak, ids.bleak), "source: a work with no Open Library record is excluded");

  await rejects({ q: "x", filters: { languages: ["english!"] } }, "invalid_filter", "language");
  await rejects({ q: "x", filters: { forms: ["novel"] } }, "invalid_filter", "form");
  await rejects({ q: "x", filters: { accessStatuses: ["open"] } }, "invalid_filter", "access_status");
  await rejects({ q: "x", filters: { sources: ["no-such-source"] } }, "invalid_filter", "source");
  await rejects(
    { q: "x", filters: { publishedFrom: 1900, publishedTo: 1800 } },
    "invalid_filter",
    "published_from",
  );
  await rejects({ q: "x", filters: { publishedTo: 1.5 } }, "invalid_filter", "published_to");
  await rejects({ q: "   " }, "invalid_query", "q");
  await rejects({ q: "x".repeat(301) }, "invalid_query", "q");
  await rejects({ q: "x", limit: 0 }, "invalid_parameter", "limit");
  await rejects({ q: "x", limit: 51 }, "invalid_parameter", "limit");
});

test("no result is a response with an explanation, never an error", async () => {
  const none = await run({ q: "qwxzvy plokmijn" });
  assert.deepEqual(none.results, []);
  assert.equal(none.total_matches, 0);
  assert.equal(none.next_cursor, null);
  assert.equal(none.explanation?.code, "no_match");
  assert.equal(none.explanation?.federation, "not_queried");
  assert.match(none.explanation?.message ?? "", /other sources were not queried/);

  const isbn = await run({ q: "9780306406157" });
  assert.equal(isbn.explanation?.code, "identifier_not_held");
  assert.match(isbn.explanation?.message ?? "", /isbn13:9780306406157 or isbn10:0306406152/);

  const filtered = await run({ q: "bleak house", filters: { forms: ["dataset"] } });
  assert.equal(filtered.explanation?.code, "filtered_out");
  assert.equal(filtered.explanation?.unfiltered_matches, 3);

  const badIsbn = await run({ q: "9780306406158" });
  assert.equal(badIsbn.explanation?.code, "no_match");
  assert.match(badIsbn.explanation?.message ?? "", /checksum mismatch/);

  const some = await run({ q: "bleak house" });
  assert.equal(some.explanation, null);

  // D-09: results that are all approximate say that nothing matched exactly, on every page.
  const near = await run({ q: "bleek house" });
  assert.ok(near.results.length > 0);
  assert.ok(near.results.every((r) => r.match.kind === "approximate"));
  assert.equal(near.explanation?.code, "approximate_only");
  assert.match(
    near.explanation?.message ?? "",
    new RegExp(
      `^Nothing in the catalogue matches "bleek house" exactly; all ${near.total_matches} results are similar`,
    ),
  );
  assert.equal(near.explanation?.federation, "not_queried");
  const second = await run({
    q: "bleek house",
    limit: 1,
    cursor: (await run({ q: "bleek house", limit: 1 })).next_cursor,
  });
  assert.equal(second.explanation?.code, "approximate_only");
  // A result set with exact matches is not approximate-only.
  const mixed = await run({ q: "bleak", limit: 1 });
  assert.ok(mixed.total_matches > 0);
  assert.equal(mixed.explanation, null);
});

test("results carry the contract fields and say they are local catalogue records", async () => {
  const principia = await olidWork("OL104736W");
  const p = await run({ q: "OL104736W" });
  const r = p.results[0];
  assert.ok(r);
  assert.equal(r.work_id, principia);
  assert.equal(r.result_kind, "local");
  assert.equal(r.access_status, "metadata_only");
  assert.match(r.title, /principia/i);
  const src = r.sources.find((s) => s.external_id === "OL104736W");
  assert.ok(src, "the work's own source record");
  assert.equal(src.source_id, "open-library");
  assert.equal(src.source_name, "Open Library");
  assert.equal(src.record_kind, "work");
  assert.ok(r.sources.some((s) => s.record_kind === "edition"));
  const observed = await db.query<{ at: Date | string }>(
    "select observed_at as at from source_record where source_id = 'open-library' and external_id = 'OL104736W'",
  );
  assert.equal(src.retrieved_at, new Date(observed.rows[0]?.at as string).toISOString());
  assert.equal(
    r.retrieved_at,
    r.sources
      .map((s) => s.retrieved_at)
      .sort()
      .at(-1),
  );
  assert.equal(p.api_version, 1);
  assert.equal(p.index_version, 3);
  const local = (await run({ q: "bleak house" })).results.find((x) => x.work_id === ids.bleak);
  assert.deepEqual(local?.sources, []);
  assert.equal(local?.retrieved_at, null, "no source record: no retrieval time is invented");
  assert.deepEqual(local?.creators, [{ name: "Charles Dickens", role: "author" }]);
  assert.deepEqual(local?.published, { earliest_year: 1853, latest_year: 1853 });
});

/** Serves the API on an ephemeral port for one test. */
async function served<T>(
  database: Database,
  fn: (base: string, log: RequestLogEntry[]) => Promise<T>,
): Promise<T> {
  const log: RequestLogEntry[] = [];
  const server = createApiServer({ db: database, log: (e) => log.push(e) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, log);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("the HTTP API is versioned, carries correlation ids and names every error", async () => {
  await served(db, async (base, log) => {
    const ok = await fetch(`${base}/api/v1/search?q=bleak+house&form=book,map&language=eng&limit=1`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") ?? "", /application\/json/);
    const body = (await ok.json()) as SearchPage & { correlation_id: string };
    assert.equal(ok.headers.get("x-correlation-id"), body.correlation_id);
    assert.match(body.correlation_id, /^[0-9a-f-]{36}$/);
    assert.equal(body.results.length, 1);
    assert.ok(body.next_cursor);
    const page2 = await fetch(
      `${base}/api/v1/search?q=bleak+house&form=book,map&language=eng&limit=1&cursor=${body.next_cursor}`,
    );
    const body2 = (await page2.json()) as SearchPage;
    assert.equal(body2.results.length, 1);
    assert.equal(body2.next_cursor, null, "two matches, two pages of one");
    assert.ok(body2.results.every((r) => !body.results.some((x) => x.work_id === r.work_id)));

    const mine = await fetch(`${base}/api/v1/search?q=zephyrine`, {
      headers: { "X-Correlation-Id": "trace-1234abcd" },
    });
    assert.equal(mine.headers.get("x-correlation-id"), "trace-1234abcd");
    assert.equal(((await mine.json()) as { correlation_id: string }).correlation_id, "trace-1234abcd");
    const junk = await fetch(`${base}/api/v1/search?q=zephyrine`, { headers: { "X-Correlation-Id": "<x>" } });
    assert.notEqual(junk.headers.get("x-correlation-id"), "<x>", "a malformed caller id is replaced");

    const none = await fetch(`${base}/api/v1/search?q=qwxzvy+plokmijn`);
    assert.equal(none.status, 200, "zero results are not an error");
    assert.equal(((await none.json()) as SearchPage).explanation?.code, "no_match");

    const errors: Array<[string, RequestInit, number, string, string | undefined]> = [
      ["/api/v1/search", {}, 400, "invalid_query", "q"],
      ["/api/v1/search?q=a&colour=red", {}, 400, "invalid_parameter", "colour"],
      ["/api/v1/search?q=a&q=b", {}, 400, "invalid_parameter", "q"],
      ["/api/v1/search?q=a&limit=ten", {}, 400, "invalid_parameter", "limit"],
      ["/api/v1/search?q=a&published_from=18th", {}, 400, "invalid_filter", "published_from"],
      ["/api/v1/search?q=a&form=novel", {}, 400, "invalid_filter", "form"],
      ["/api/v1/search?q=a&cursor=zzz", {}, 400, "invalid_cursor", "cursor"],
      ["/api/v2/search?q=a", {}, 404, "unknown_route", undefined],
      // M03-end review A-L2: a control character in q is refused, not a database error.
      ["/api/v1/search?q=mis%00erables", {}, 400, "invalid_query", "q"],
      ["/api/v1/search?q=%00", {}, 400, "invalid_query", "q"],
      ["/api/v1/search?q=a%1Fb", {}, 400, "invalid_query", "q"],
      ["/api/v1/search?q=a", { method: "POST" }, 405, "method_not_allowed", undefined],
    ];
    for (const [path, init, status, code, field] of errors) {
      const res = await fetch(`${base}${path}`, init);
      assert.equal(res.status, status, path);
      const e = (await res.json()) as { error: { code: string; field?: string }; correlation_id: string };
      assert.equal(e.error.code, code, path);
      assert.equal(e.error.field, field, path);
      assert.equal(e.correlation_id, res.headers.get("x-correlation-id"));
      if (status === 405) assert.equal(res.headers.get("allow"), "GET, HEAD");
    }

    // M03-end review A-M1: a request target that is not a URL is a 400, and the server goes on.
    for (const target of ["http://a:b/api/v1/health", "http://[/api/v1/health", "http://x:99999/"]) {
      const { port } = new URL(base);
      const answer = await new Promise<string>((resolve, reject) => {
        const socket = connect(Number(port), "127.0.0.1", () =>
          socket.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`),
        );
        let got = "";
        socket.on("data", (d) => {
          got += d.toString("utf8");
        });
        socket.on("end", () => resolve(got));
        socket.on("error", reject);
      });
      assert.match(answer, /^HTTP\/1\.1 400 /, target);
      assert.match(answer, /"code":"invalid_parameter"/, target);
    }

    const health = await fetch(`${base}/api/v1/health`);
    const h = (await health.json()) as { status: string; documents: number; index_version: number };
    assert.equal(h.status, "ok");
    assert.equal(h.index_version, 3);
    assert.ok(h.documents >= PAGED + 4);

    assert.ok(log.length >= errors.length + 6);
    assert.ok(
      log.every((e) => !e.path.includes("?") && !JSON.stringify(e).includes("bleak")),
      "the request log never holds the query",
    );
    assert.ok(log.some((e) => e.status === 405 && e.error === "method_not_allowed"));
  });
});

test("database failures are reported as unavailable or internal errors without their detail", async () => {
  const failing = (error: unknown): Database =>
    ({
      driver: "pglite",
      inTransaction: false,
      query: () => Promise.reject(error),
      exec: () => Promise.reject(error),
      transaction: () => Promise.reject(error),
      close: async () => {},
    }) as Database;
  const quiet = console.error;
  console.error = () => {};
  try {
    const timeout = Object.assign(new Error("canceling statement due to statement timeout"), {
      code: "57014",
    });
    await served(failing(timeout), async (base) => {
      const res = await fetch(`${base}/api/v1/search?q=a`);
      assert.equal(res.status, 503);
      assert.equal(((await res.json()) as { error: { code: string } }).error.code, "unavailable");
    });
    await served(failing(new Error("relation secret_table does not exist")), async (base) => {
      const res = await fetch(`${base}/api/v1/search?q=a`);
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.match(text, /"code":"internal_error"/);
      assert.doesNotMatch(text, /secret_table/, "internal detail never reaches the caller");
    });
  } finally {
    console.error = quiet;
  }
});
