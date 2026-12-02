// M03-T04 acceptance: bounded federation by identifier.
// - With the source reachable, external results are labelled external and carry the source link.
// - With the source blocked (fault injection), local results return with partial_coverage=true
//   within the timeout budget.
// - The cache honours expiry (injected clock).
// Data: RECORDED Open Library responses (test/discovery/fixtures/open-library), served by URL through
// a FixtureTransport, or a real HttpTransport built from the approved registry record with a fault
// injected at DNS or address level. Bodies marked SYNTHETIC are built from Open Library's documented
// data model (/type/redirect) or reuse a recorded body at another URL.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { createApiServer } from "../../src/api/http.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import {
  ConnectorError,
  type GetOptions,
  type SourceTransport,
  type TransportResponse,
} from "../../src/discovery/connector.ts";
import { FixtureTransport } from "../../src/discovery/fixture-transport.ts";
import type { TransportEvent } from "../../src/discovery/http-transport.ts";
import { reserveDailyRequest } from "../../src/discovery/request-quota.ts";
import { approveSource, disableSource } from "../../src/discovery/source-registry.ts";
import { testOnlyTransportForSource } from "../../src/discovery/source-transport.ts";
import { type Actor, loadActor } from "../../src/identity/authz.ts";
import { type Database, openPostgres } from "../../src/platform/db.ts";
import { applyRecordedRightsChanges, runSearchConsumerCycle } from "../../src/search/documents.ts";
import {
  EXTERNAL_RECORD_FIELDS,
  type FederatedPage,
  Federation,
  type FederationOptions,
  FOUND_TTL_MS,
  federatedSearch,
  federationTuning,
  MAX_LOOKUPS_IN_FLIGHT,
  NOT_FOUND_TTL_MS,
  OpenLibraryFederation,
  openLibraryLookupUrl,
  purgeExpiredFederationCache,
} from "../../src/search/federation.ts";
import type { SearchRequest } from "../../src/search/query.ts";
import { approveOpenLibrary } from "../discovery/fixtures/harvest-fixtures.ts";
import { loadRecorded, recordedBody, serveRecorded } from "../discovery/fixtures/open-library-harness.ts";
import { freshDb, freshPostgres, insertPrincipal, PG_URL } from "../helpers.ts";

const PRINCIPIA_ISBN13 = "9780520009288"; // recorded: /isbn/ redirects to /books/OL7708128M.json
const PRINCIPIA_ISBN10 = "0520009282";
const ABSENT_ISBN13 = "9780000000002"; // valid check digit; the fixture transport answers 404
const HELD_ISBN13 = "9782070408504"; // a controlled work's edition in the local catalogue
const UA = "Alexandria/0.1 (test@example.org)";

let db: Database;
let admin: Actor;

before(async () => {
  db = await freshDb();
  const adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
  admin = await loadActor(db, adminId);
  await approveOpenLibrary(db, adminId);
  const workId = await createWork(db, admin, {
    title: "Les Misérables",
    form: "book",
    creators: [{ name: "Hugo, Victor" }],
  });
  const editionId = await createEdition(db, admin, {
    workId,
    title: "Les Misérables",
    language: "fre",
    identifiers: [{ type: "isbn13", value: HELD_ISBN13 }],
  });
  for (const object of [
    { kind: "work" as const, id: workId },
    { kind: "edition" as const, id: editionId },
  ])
    await recordRightsDecision(db, admin, {
      object,
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
  await runSearchConsumerCycle(db);
});

after(async () => {
  await db?.close();
});

/** Recorded Open Library answers, served at the URLs the adapter requests. */
function recorded(clock?: () => Date): FixtureTransport {
  const t = new FixtureTransport(clock);
  serveRecorded(t, loadRecorded("isbn-redirect"));
  serveRecorded(t, loadRecorded("edition-isbn-1966"));
  serveRecorded(t, loadRecorded("principia-work"));
  return t;
}

function federation(t: SourceTransport, o: Partial<FederationOptions> = {}): Federation {
  return new Federation(db, {
    adapters: [new OpenLibraryFederation(async () => t)],
    budgetMs: 1000,
    onCacheError: (e) => {
      throw e;
    },
    ...o,
  });
}

async function clearCache() {
  await db.query("delete from federation_cache");
}

const ask = (f: Federation | null, q: string, extra: Partial<SearchRequest> = {}) =>
  federatedSearch(db, { q, ...extra }, f);

function only<T>(xs: readonly T[]): T {
  assert.equal(xs.length, 1, JSON.stringify(xs));
  return xs[0] as T;
}

test("an identifier the catalogue does not hold is asked of the source and labelled external", async () => {
  await clearCache();
  const t = recorded();
  const f = federation(t);

  const page = await ask(f, `ISBN ${PRINCIPIA_ISBN13}`);
  assert.deepEqual(t.calls, [`https://openlibrary.org/isbn/${PRINCIPIA_ISBN13}.json`]);
  assert.deepEqual(page.results, [], "nothing is presented as a work of this library");
  assert.equal(page.total_matches, 0);
  assert.equal(page.partial_coverage, false);
  const r = only(page.external_results);
  assert.equal(r.result_kind, "external");
  assert.equal(r.held_locally, false);
  assert.equal(r.source_id, "open-library");
  assert.equal(r.source_name, "Open Library");
  assert.equal(r.url, "https://openlibrary.org/books/OL7708128M", "the source's own page");
  assert.equal(r.record_kind, "edition");
  assert.equal(r.external_id, "OL7708128M");
  assert.equal(r.title, "Principia");
  assert.equal(r.subtitle, "Vol. 1 The Motion of Bodies");
  assert.deepEqual(r.published, { text: "January 1, 1966", earliest_year: 1966, latest_year: 1966 });
  assert.deepEqual(r.languages, ["eng"]);
  assert.deepEqual(r.publishers, ["University of California Press"]);
  assert.ok(r.identifiers.includes(`isbn13:${PRINCIPIA_ISBN13}`));
  assert.ok(r.identifiers.includes("olid_edition:OL7708128M"));
  assert.deepEqual(r.works, ["OL104736W"]);
  assert.deepEqual(r.match, { kind: "identifier", identifier: `isbn13:${PRINCIPIA_ISBN13}` });
  assert.equal(r.from_cache, false);
  assert.equal(r.retrieved_at, t.served[0]?.retrievedAt.toISOString());
  const c = only(page.coverage);
  assert.equal(c.status, "queried");
  assert.equal(c.found, 1);
  assert.ok(page.explanation);
  assert.equal(page.explanation.code, "identifier_not_held");
  assert.equal(page.explanation.federation, "queried");
  assert.match(page.explanation.message, /^No work in the catalogue carries/);
  assert.match(page.explanation.message, /Open Library was asked for isbn13:9780520009288 and has 1 record/);
  assert.match(page.explanation.message, /this library does not hold it/);
  assert.doesNotMatch(page.explanation.message, /other sources were not queried/);

  // The ISBN-10 form asks for the same ISBN-13 (and is answered from the cache).
  const ten = await ask(f, PRINCIPIA_ISBN10);
  assert.equal(t.calls.length, 1);
  assert.equal(only(ten.external_results).external_id, "OL7708128M");

  // Edition and work ids use their own record endpoints.
  const edition = await ask(f, "OL7708128M");
  assert.equal(t.calls.at(-1), "https://openlibrary.org/books/OL7708128M.json");
  assert.equal(only(edition.external_results).title, "Principia");
  const work = await ask(f, "olid:OL104736W");
  assert.equal(t.calls.at(-1), "https://openlibrary.org/works/OL104736W.json");
  const w = only(work.external_results);
  assert.equal(w.record_kind, "work");
  assert.equal(w.url, "https://openlibrary.org/works/OL104736W");
  assert.equal(w.title, "Philosophiae naturalis principia mathematica");
  assert.deepEqual(w.works, []);
});

test("each lookup gets the time left and the endpoint policy, and one attempt in production", async () => {
  await clearCache();
  const inner = recorded();
  const budgets: number[] = [];
  const permits: Array<GetOptions["permit"]> = [];
  const spy: SourceTransport = {
    get(url: string, options?: GetOptions) {
      permits.push(options?.permit);
      return inner.get(url, options);
    },
  };
  const f = new Federation(db, {
    adapters: [
      new OpenLibraryFederation(async (b) => {
        budgets.push(b);
        return spy;
      }),
    ],
    budgetMs: 700,
  });
  await ask(f, PRINCIPIA_ISBN13);
  assert.equal(budgets.length, 1);
  assert.ok((budgets[0] ?? 0) > 0 && (budgets[0] ?? 0) <= 700, `budget ${budgets[0]}`);
  const permit = permits[0];
  assert.ok(permit, "the endpoint policy is passed to the transport for every hop");
  assert.equal(permit(`https://openlibrary.org/books/OL7708128M.json`), true);
  assert.equal(permit("https://openlibrary.org/search.json?q=x"), false);
  assert.equal(permit("https://openlibrary.org/api/books?bibkeys=ISBN:0"), false);
  assert.deepEqual(federationTuning(700), { timeoutMs: 700, maxRetries: 0, quotaShare: "federation" });
});

test("a source with no such record says so, without implying that nothing exists elsewhere", async () => {
  await clearCache();
  const t = recorded();
  const page = await ask(federation(t), ABSENT_ISBN13);
  assert.deepEqual(t.calls, [`https://openlibrary.org/isbn/${ABSENT_ISBN13}.json`]);
  assert.deepEqual(page.external_results, []);
  assert.equal(page.partial_coverage, false);
  const c = only(page.coverage);
  assert.equal(c.status, "queried");
  assert.equal(c.found, 0);
  assert.equal(c.message, `Open Library was asked for isbn13:${ABSENT_ISBN13} and returned no record.`);
  assert.equal(page.explanation?.code, "identifier_not_held");
});

test("the cache keeps only permitted metadata", async () => {
  await clearCache();
  const t = recorded();
  const f = federation(t);
  await ask(f, PRINCIPIA_ISBN13);
  await ask(f, "OL104736W");
  const { rows } = await db.query<{
    lookup: string;
    outcome: string;
    records: Array<Record<string, unknown>>;
    text: string;
    ttl_ms: number;
  }>(
    `select lookup, outcome, records, records::text as text,
            (extract(epoch from (expires_at - retrieved_at)) * 1000)::bigint::int as ttl_ms
       from federation_cache order by lookup`,
  );
  assert.deepEqual(
    rows.map((r) => [r.lookup, r.outcome]),
    [
      [`isbn13:${PRINCIPIA_ISBN13}`, "found"],
      ["olid_work:OL104736W", "found"],
    ],
  );
  for (const row of rows) {
    assert.equal(row.ttl_ms, FOUND_TTL_MS);
    for (const rec of row.records)
      assert.deepEqual(Object.keys(rec).sort(), [...EXTERNAL_RECORD_FIELDS].sort());
    // Recorded fields that are not permitted metadata never reach the cache.
    for (const withheld of [
      "subjects",
      "subject_people",
      "covers",
      "weight",
      "physical_dimensions",
      "source_records",
      "goodreads",
      "Philosophy of science",
      "authors",
    ])
      assert.ok(!row.text.includes(withheld), `${row.lookup} cache holds ${withheld}`);
  }
  assert.ok(recordedBody("principia-work").subjects, "the recorded work does carry subjects");
});

test("the cache honours expiry (injected clock)", async () => {
  await clearCache();
  let now = new Date("2026-12-02T00:00:00Z");
  const clock = () => now;
  const t = recorded(clock);
  const f = federation(t, { now: clock });
  const at = (ms: number) => {
    now = new Date(Date.parse("2026-12-02T00:00:00Z") + ms);
  };

  const first = await ask(f, PRINCIPIA_ISBN13);
  assert.equal(t.calls.length, 1);
  assert.equal(only(first.coverage).status, "queried");

  at(FOUND_TTL_MS - 1);
  const cached = await ask(f, PRINCIPIA_ISBN13);
  assert.equal(t.calls.length, 1, "served from the cache before expiry");
  assert.equal(only(cached.coverage).status, "cached");
  assert.match(only(cached.coverage).message, /reused from the cache/);
  const r = only(cached.external_results);
  assert.equal(r.from_cache, true);
  assert.equal(r.retrieved_at, "2026-12-02T00:00:00.000Z");
  assert.equal(cached.partial_coverage, false);
  assert.equal(cached.explanation?.federation, "queried");

  at(FOUND_TTL_MS);
  const expired = await ask(f, PRINCIPIA_ISBN13);
  assert.equal(t.calls.length, 2, "asked again at expiry");
  assert.equal(only(expired.coverage).status, "queried");
  assert.equal(only(expired.external_results).retrieved_at, now.toISOString());

  // A "no such record" answer expires sooner.
  at(0);
  await clearCache();
  await ask(f, ABSENT_ISBN13);
  at(NOT_FOUND_TTL_MS - 1);
  assert.equal(only((await ask(f, ABSENT_ISBN13)).coverage).status, "cached");
  assert.equal(t.calls.length, 3);
  at(NOT_FOUND_TTL_MS);
  assert.equal(only((await ask(f, ABSENT_ISBN13)).coverage).status, "queried");
  assert.equal(t.calls.length, 4);

  // Expired rows are removed when an answer is stored.
  at(NOT_FOUND_TTL_MS + FOUND_TTL_MS);
  await ask(f, PRINCIPIA_ISBN13);
  const { rows } = await db.query<{ lookup: string }>("select lookup from federation_cache order by lookup");
  assert.deepEqual(
    rows.map((x) => x.lookup),
    [`isbn13:${PRINCIPIA_ISBN13}`],
  );

  // A row written by an older adapter version is not served.
  await db.query("update federation_cache set adapter_version = '0'");
  assert.equal(only((await ask(f, PRINCIPIA_ISBN13)).coverage).status, "queried");
});

/** A real HttpTransport from the approved registry record, with a fault at DNS or address level. */
function blocked(resolver: (host: string) => Promise<string[]>) {
  return (budgetMs: number) =>
    testOnlyTransportForSource(
      db,
      "open-library",
      // The request timeout is longer than the budget, so the budget alone decides.
      { timeoutMs: budgetMs * 2, maxRetries: 0, userAgent: UA },
      { resolver },
    );
}

test("a blocked source: local results return with partial_coverage=true within the budget", async () => {
  await clearCache();
  const budgetMs = 400;
  // The last element: whether asking again may help (M03-end review B-L1).
  const cases: Array<[string, (host: string) => Promise<string[]>, string, boolean]> = [
    // DNS refuses the name (as a resolver does when the host is blocked).
    [
      "DNS failure",
      () => Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" })),
      "failed",
      true,
    ],
    // The name resolves to a private address: the transport's address policy refuses to connect.
    ["private address", async () => ["10.0.0.1"], "failed", false],
    // DNS never answers: nothing comes back at all.
    ["no answer", () => new Promise<string[]>(() => {}), "timed_out", true],
  ];
  for (const [label, resolver, status, retryable] of cases) {
    const f = new Federation(db, {
      adapters: [new OpenLibraryFederation(blocked(resolver))],
      budgetMs,
    });
    const t0 = performance.now();
    const page = await ask(f, PRINCIPIA_ISBN13);
    const ms = performance.now() - t0;
    assert.ok(ms < budgetMs + 300, `${label}: answered in ${Math.round(ms)} ms (budget ${budgetMs} ms)`);
    assert.equal(page.partial_coverage, true, label);
    assert.deepEqual(page.external_results, [], label);
    const c = only(page.coverage);
    assert.equal(c.status, status, `${label}: ${c.message}`);
    assert.equal(c.retryable, retryable, `${label}: retryable`);
    assert.match(c.message, /may hold records for this identifier that are not shown/, label);
    assert.ok(page.explanation, label);
    assert.equal(page.explanation.code, "identifier_not_held");
    assert.equal(page.explanation.federation, "partial");
    assert.match(page.explanation.message, /may hold records/);
    await f.settled();
  }
  const cached = await db.query("select 1 from federation_cache");
  assert.equal(cached.rows.length, 0, "failures and timeouts are never cached");

  // Local results come back as usual, marked partial, when the source cannot be asked.
  const f = new Federation(db, {
    adapters: [new OpenLibraryFederation(blocked(() => new Promise(() => {})))],
    budgetMs,
  });
  const text = await ask(f, "miserables");
  assert.equal(text.results.length, 1);
  assert.equal(text.results[0]?.result_kind, "local");
  assert.equal(text.partial_coverage, true);
  assert.equal(only(text.coverage).status, "not_supported");
  assert.match(only(text.coverage).message, /asked only for identifiers/);

  // Over HTTP: the same answer, with the coverage fields.
  const server = createApiServer({ db, federation: f, log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const t0 = performance.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/search?q=${PRINCIPIA_ISBN13}`);
    const ms = performance.now() - t0;
    const body = (await res.json()) as FederatedPage;
    assert.equal(res.status, 200);
    assert.ok(ms < budgetMs + 300, `HTTP answered in ${Math.round(ms)} ms`);
    assert.equal(body.partial_coverage, true);
    assert.equal(only(body.coverage).status, "timed_out");
    assert.deepEqual(body.external_results, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await f.settled();
  }
});

test("server errors and wrong answers are failures, never empty results", async () => {
  await clearCache();
  const t = recorded();
  t.failNext({ status: 503, body: "unavailable" });
  const down = await ask(federation(t), PRINCIPIA_ISBN13);
  assert.equal(only(down.coverage).status, "failed");
  assert.match(only(down.coverage).message, /a network or server error/);
  assert.equal(only(down.coverage).retryable, true, "a server error may pass");
  assert.equal(down.partial_coverage, true);

  // SYNTHETIC: a recorded edition served at another ISBN's URL does not carry the ISBN asked for.
  const other = "9780306406157";
  t.set(`https://openlibrary.org/isbn/${other}.json`, {
    body: loadRecorded("edition-isbn-1966").body,
    contentType: "application/json",
    finalUrl: "https://openlibrary.org/books/OL7708128M.json",
  });
  const wrong = await ask(federation(t), other);
  assert.equal(only(wrong.coverage).status, "failed");
  assert.match(only(wrong.coverage).message, /an unexpected answer/);
  assert.equal(only(wrong.coverage).retryable, false, "the same wrong answer would come again");
  assert.deepEqual(wrong.external_results, []);

  // A redirect leaving the approved endpoints is refused before it is followed.
  const away = "9781861972712";
  t.set(`https://openlibrary.org/isbn/${away}.json`, {
    body: "{}",
    contentType: "application/json",
    finalUrl: "https://openlibrary.org/search.json?q=x",
  });
  const refused = await ask(federation(t), away);
  assert.equal(only(refused.coverage).status, "failed");
  assert.match(only(refused.coverage).message, /not permitted by policy/);
  assert.equal(only(refused.coverage).retryable, false, "a policy refusal would repeat");
  assert.ok(!t.calls.some((u) => u.includes("/search")));
  const rows = await db.query("select 1 from federation_cache");
  assert.equal(rows.rows.length, 0);
});

test("a merged record is followed once to the record it now lives under", async () => {
  await clearCache();
  const t = recorded();
  // SYNTHETIC (Open Library's documented /type/redirect form; no merged record was recorded).
  t.json("https://openlibrary.org/works/OL1W.json", {
    type: { key: "/type/redirect" },
    key: "/works/OL1W",
    location: "/works/OL104736W",
  });
  // Both requests carry the query's deadline: the follow-up is not sent after the budget either
  // (re-audit S3).
  const deadlines: Array<number | undefined> = [];
  const watched: SourceTransport = {
    get: (url, options) => {
      deadlines.push(options?.deadline);
      return t.get(url, options);
    },
  };
  const page = await ask(federation(watched), "OL1W");
  assert.deepEqual(t.calls, [
    "https://openlibrary.org/works/OL1W.json",
    "https://openlibrary.org/works/OL104736W.json",
  ]);
  assert.equal(deadlines.length, 2);
  assert.ok(typeof deadlines[0] === "number" && deadlines[1] === deadlines[0], JSON.stringify(deadlines));
  const r = only(page.external_results);
  assert.equal(r.external_id, "OL104736W");
  assert.equal(r.match.identifier, "olid_work:OL1W");
});

test("a record the source deleted is reported as no record", async () => {
  await clearCache();
  const t = recorded();
  // SYNTHETIC (Open Library's documented /type/delete form; no deleted record was recorded).
  t.json("https://openlibrary.org/works/OL2W.json", { type: { key: "/type/delete" }, key: "/works/OL2W" });
  const page = await ask(federation(t), "OL2W");
  assert.deepEqual(page.external_results, []);
  assert.equal(only(page.coverage).status, "queried");
  assert.equal(only(page.coverage).found, 0);
});

test("an answer that arrives after the budget is cached for the next query", async () => {
  await clearCache();
  const inner = recorded();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow: SourceTransport = {
    async get(url: string, options?: GetOptions): Promise<TransportResponse> {
      await gate;
      return inner.get(url, options);
    },
  };
  const f = federation(slow, { budgetMs: 50 });
  const late = await ask(f, PRINCIPIA_ISBN13);
  assert.equal(only(late.coverage).status, "timed_out");
  assert.equal(late.partial_coverage, true);
  release();
  await f.settled();
  const next = await ask(f, PRINCIPIA_ISBN13);
  assert.equal(only(next.coverage).status, "cached");
  assert.equal(only(next.external_results).external_id, "OL7708128M");
  assert.equal(inner.calls.length, 1);
});

test("concurrent queries for one identifier share one request", async () => {
  await clearCache();
  const t = recorded();
  const f = federation(t);
  const pages = await Promise.all([
    ask(f, PRINCIPIA_ISBN13),
    ask(f, PRINCIPIA_ISBN10),
    ask(f, PRINCIPIA_ISBN13),
  ]);
  assert.equal(t.calls.length, 1);
  for (const p of pages) assert.equal(only(p.external_results).external_id, "OL7708128M");
});

test("the source is not asked when the catalogue matches, for text, with filters or for other identifiers", async () => {
  await clearCache();
  const t = recorded();
  const f = federation(t);

  const held = await ask(f, HELD_ISBN13);
  assert.equal(held.results.length, 1);
  assert.equal(held.results[0]?.result_kind, "local");
  assert.equal(only(held.coverage).status, "not_needed");
  assert.equal(held.partial_coverage, false);
  assert.equal(held.explanation, null);

  const filtered = await ask(f, PRINCIPIA_ISBN13, { filters: { languages: ["eng"] } });
  assert.equal(only(filtered.coverage).status, "not_supported");
  assert.match(only(filtered.coverage).message, /filters cannot be applied/);
  assert.equal(filtered.partial_coverage, true);

  // A held work filtered out locally still counts as a local match.
  const filteredHeld = await ask(f, HELD_ISBN13, { filters: { languages: ["eng"] } });
  assert.equal(filteredHeld.explanation?.code, "filtered_out");
  assert.equal(only(filteredHeld.coverage).status, "not_needed");

  const text = await ask(f, "principia mathematica");
  assert.equal(only(text.coverage).status, "not_supported");
  assert.equal(text.partial_coverage, true);
  assert.equal(text.explanation?.code, "no_match");
  assert.equal(text.explanation?.federation, "partial");
  assert.match(
    text.explanation?.message ?? "",
    /This library's catalogue was searched\. Open Library is asked only for identifiers/,
  );

  const doi = await ask(f, "10.1000/182");
  assert.equal(only(doi.coverage).status, "not_supported");
  assert.match(only(doi.coverage).message, /cannot be asked for doi:10\.1000\/182/);
  const author = await ask(f, "OL22105A");
  assert.equal(only(author.coverage).status, "not_supported");

  assert.deepEqual(t.calls, [], "none of these reached the source");
  assert.throws(() => openLibraryLookupUrl("doi:10.1000/182"), ConnectorError);

  // Without federation the page says only this library was searched.
  const local = await ask(null, PRINCIPIA_ISBN13);
  assert.deepEqual(local.coverage, []);
  assert.equal(local.partial_coverage, false);
  assert.equal(local.explanation?.federation, "not_queried");
  assert.match(local.explanation?.message ?? "", /other sources were not queried/);
});

test("a source that cannot or may not be asked is reported unavailable, and its cache is withdrawn", async () => {
  await clearCache();
  const permitted = await db.query<{ ops: string[] }>(
    "select permitted_operations as ops from source where id = 'open-library'",
  );
  // Discovery without index_metadata: the source is asked, but its answer is not cached.
  await db.query("update source set permitted_operations = '{discover}' where id = 'open-library'");
  const asked = recorded();
  const uncached = await ask(federation(asked), PRINCIPIA_ISBN13);
  assert.equal(only(uncached.external_results).external_id, "OL7708128M");
  assert.equal((await db.query("select 1 from federation_cache")).rows.length, 0, "not cached");
  // index_metadata without discovery: the source is not asked.
  await db.query("update source set permitted_operations = '{index_metadata}' where id = 'open-library'");
  const notAsked = recorded();
  const refused = await ask(federation(notAsked), PRINCIPIA_ISBN13);
  assert.equal(only(refused.coverage).status, "unavailable");
  assert.match(only(refused.coverage).message, /does not permit discovery/);
  assert.deepEqual(notAsked.calls, []);
  await db.query("update source set permitted_operations = $1 where id = 'open-library'", [
    permitted.rows[0]?.ops,
  ]);

  const noContact = new Federation(db, { adapters: [OpenLibraryFederation.fromRegistry(db, {})] });
  const page = await ask(noContact, PRINCIPIA_ISBN13);
  assert.equal(only(page.coverage).status, "unavailable");
  assert.match(only(page.coverage).message, /no User-Agent contact is configured/);
  assert.equal(page.partial_coverage, true);

  const t = recorded();
  const f = federation(t);
  await ask(f, PRINCIPIA_ISBN13);
  assert.equal((await db.query("select 1 from federation_cache")).rows.length, 1);
  await disableSource(db, admin, "open-library", "test: withdrawal");
  const after = await ask(f, PRINCIPIA_ISBN13);
  const c = only(after.coverage);
  assert.equal(c.status, "unavailable");
  assert.match(c.message, /not an approved source \(disabled\)/);
  assert.deepEqual(after.external_results, [], "nothing served from the cache of a withdrawn source");
  assert.equal(after.partial_coverage, true);
  assert.equal((await db.query("select 1 from federation_cache")).rows.length, 0);
  assert.equal(t.calls.length, 1);
});

test("withdrawing a source deletes its cached metadata at once, and a late answer is not kept (A-M3)", async () => {
  const reviewer = await insertPrincipal(db, ["admin", "reviewer"], "founder (A-M3 test)");
  const rows = async () => (await db.query("select 1 from federation_cache")).rows.length;
  const cacheOne = async () => {
    await approveOpenLibrary(db, reviewer);
    await clearCache();
    await ask(federation(recorded()), PRINCIPIA_ISBN13);
    assert.equal(await rows(), 1, "an answer is cached while permitted");
  };

  // A new policy without index_metadata: the cache goes in that transaction, before any query.
  await cacheOne();
  await approveSource(db, admin, "open-library", {
    policyUrls: ["https://openlibrary.org/developers/api"],
    reviewedOn: "2026-12-02",
    reviewer: "test",
    permittedOperations: ["discover"],
    allowedHosts: ["openlibrary.org"],
    rateLimitPerMinute: 60,
    maxConcurrency: 1,
    dailyRequestBudget: 10000,
  });
  assert.equal(await rows(), 0, "index_metadata withdrawn");

  // Disabled: the cache goes with it, again before any query.
  await cacheOne();
  await disableSource(db, admin, "open-library", "test: withdrawal (A-M3)");
  assert.equal(await rows(), 0, "source disabled");

  // A lookup still in flight when the source is disabled stores nothing when it arrives.
  await approveOpenLibrary(db, reviewer);
  await clearCache();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inner = recorded();
  const gated: SourceTransport = {
    get: async (url, options) => {
      await gate;
      return inner.get(url, options);
    },
  };
  const f = federation(gated, { budgetMs: 50 });
  assert.equal(only((await ask(f, PRINCIPIA_ISBN13)).coverage).status, "timed_out");
  await disableSource(db, admin, "open-library", "test: withdrawn during a lookup (A-M3)");
  release();
  await f.settled();
  assert.ok(inner.calls.length > 0, "the source did answer, after the withdrawal");
  assert.equal(await rows(), 0, "the late answer was not kept");

  // Expired answers are purged on a schedule, not only when something new is stored.
  await approveOpenLibrary(db, reviewer);
  await clearCache();
  await ask(federation(recorded()), PRINCIPIA_ISBN13);
  assert.equal(await purgeExpiredFederationCache(db, new Date()), 0, "not yet expired");
  assert.equal(await purgeExpiredFederationCache(db, new Date(Date.now() + FOUND_TTL_MS + 1000)), 1);
  assert.equal(await rows(), 0);
});

/** A valid ISBN-13 from twelve digits. */
function isbn13(first12: string): string {
  const sum = [...first12].reduce((n, d, i) => n + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${first12}${(10 - (sum % 10)) % 10}`;
}

/** Open Library approved as in the registry, with a different rate or federation share. */
async function approveOpenLibraryWith(over: { rate?: number; share?: number | undefined }) {
  await approveSource(db, admin, "open-library", {
    policyUrls: ["https://openlibrary.org/developers/api"],
    reviewedOn: "2026-12-02",
    reviewer: "test",
    permittedOperations: ["discover", "index_metadata"],
    allowedHosts: ["openlibrary.org"],
    rateLimitPerMinute: over.rate ?? 60,
    maxConcurrency: 1,
    dailyRequestBudget: 10000,
    ...(over.share === undefined ? {} : { federationDailyRequestBudget: over.share }),
  });
}

const today = async () =>
  (
    await db.query<{ requests: number; federation_requests: number }>(
      `select requests, federation_requests from source_request_day
        where source_id = 'open-library' and day = (now() at time zone 'utc')::date`,
    )
  ).rows[0] ?? { requests: 0, federation_requests: 0 };

/** A real transport from the registry record whose sends go to a local port nothing answers on. */
function reachable(events: TransportEvent[] = []) {
  return (budgetMs: number) =>
    testOnlyTransportForSource(
      db,
      "open-library",
      { ...federationTuning(budgetMs), userAgent: UA, observer: (e) => events.push(e) },
      { resolver: async () => ["127.0.0.1"], addressPolicy: () => true },
    );
}

test("federation spends only its approved share of the daily budget; the harvest keeps the rest (A-M2)", async () => {
  const reviewer = await insertPrincipal(db, ["admin", "reviewer"], "founder (A-M2 test)");
  await db.query("delete from source_request_day where source_id = 'open-library'");
  await approveOpenLibraryWith({ rate: 6000, share: 2 });
  await clearCache();
  const events: TransportEvent[] = [];
  const f = new Federation(db, { adapters: [new OpenLibraryFederation(reachable(events))], budgetMs: 1500 });
  for (const n of ["978000000101", "978000000102"]) {
    const c = only((await ask(f, isbn13(n))).coverage);
    assert.equal(c.status, "failed", c.message); // sent; nothing answers on the local port
  }
  assert.equal(events.filter((e) => e.type === "request").length, 2, "two requests were sent");
  assert.deepEqual(await today(), { requests: 2, federation_requests: 2 });

  // The share is spent: the next lookup is refused before anything is sent, and says it would only repeat.
  const c = only((await ask(f, isbn13("978000000103"))).coverage);
  assert.equal(c.status, "failed");
  assert.equal(c.retryable, false);
  assert.match(c.message, /not permitted by policy or the daily request budget/);
  assert.equal(events.filter((e) => e.type === "request").length, 2, "nothing more was sent");
  assert.deepEqual(await today(), { requests: 2, federation_requests: 2 });
  await assert.rejects(
    reserveDailyRequest(db, "open-library", "federation"),
    /daily federation share reached for source open-library \(2 of 2 on \d{4}-\d{2}-\d{2} UTC\)/,
  );

  // The harvest's requests still go: federation's share is within the day's budget, not on top of it.
  await reserveDailyRequest(db, "open-library");
  assert.deepEqual(await today(), { requests: 3, federation_requests: 2 });

  // A policy that sets no share: federation sends nothing at all, also as the day's first request
  // (no counter row yet, so the insert itself must refuse it).
  await approveOpenLibraryWith({ rate: 6000 });
  await db.query("delete from source_request_day where source_id = 'open-library'");
  await assert.rejects(
    reserveDailyRequest(db, "open-library", "federation"),
    /approved policy of source open-library sets no daily request share for federation/,
  );
  await db.query("delete from source_request_day where source_id = 'open-library'");
  await approveOpenLibrary(db, reviewer);
});

test("a lookup still waiting for its slot when the query's time is up is not sent, and is not counted (A-M2)", async () => {
  const reviewer = await insertPrincipal(db, ["admin", "reviewer"], "founder (A-M2 deadline test)");
  await approveOpenLibrary(db, reviewer);
  await clearCache();
  await db.query("delete from source_request_day where source_id = 'open-library'");
  // Another process holds Open Library's one send slot for longer than the query's budget.
  await reserveDailyRequest(db, "open-library"); // that process's request
  await db.query(
    `insert into source_send_slot (source_id, slot, holder, held_until)
     values ('open-library', 0, 'harvest process', clock_timestamp() + interval '10 seconds')
     on conflict (source_id, slot) do update set holder = excluded.holder, held_until = excluded.held_until`,
  );
  const events: TransportEvent[] = [];
  const f = new Federation(db, { adapters: [new OpenLibraryFederation(reachable(events))], budgetMs: 400 });
  const c = only((await ask(f, isbn13("978000000104"))).coverage);
  assert.equal(c.status, "timed_out", c.message);
  assert.equal(c.retryable, true);
  await f.settled();
  assert.equal(events.filter((e) => e.type === "request").length, 0, "nothing was sent after the budget");
  assert.deepEqual(
    await today(),
    { requests: 1, federation_requests: 0 },
    "the lookup's unit was given back",
  );
  await db.query(
    "update source_send_slot set holder = null, held_until = null where source_id = 'open-library'",
  );
  await db.query("delete from source_request_day where source_id = 'open-library'");
});

test("at most a few lookups of a source wait at once; a query beyond them is told to ask again (A-M2)", async () => {
  await clearCache();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inner = recorded();
  const gated: SourceTransport = {
    get: async (url, options) => {
      await gate;
      return inner.get(url, options);
    },
  };
  const f = federation(gated, { budgetMs: 50 });
  const keys = Array.from({ length: MAX_LOOKUPS_IN_FLIGHT }, (_, i) => isbn13(`97800000020${i}`));
  for (const k of keys) assert.equal(only((await ask(f, k)).coverage).status, "timed_out");
  // One more distinct identifier: not asked, and the page says why and that asking again may help.
  const page = await ask(f, isbn13("978000000299"));
  const c = only(page.coverage);
  assert.equal(c.status, "unavailable");
  assert.equal(c.retryable, true);
  assert.match(c.message, new RegExp(`${MAX_LOOKUPS_IN_FLIGHT} lookups are already waiting`));
  assert.equal(page.partial_coverage, true);
  // A query for an identifier already being looked up shares that lookup instead.
  assert.equal(only((await ask(f, keys[0] ?? "")).coverage).status, "timed_out");
  release();
  await f.settled();
  assert.equal(
    inner.calls.length,
    MAX_LOOKUPS_IN_FLIGHT,
    "one request per lookup in flight, none for the refused one",
  );
  // Once they have finished, the source is asked again.
  assert.equal(only((await ask(federation(recorded()), PRINCIPIA_ISBN13)).coverage).status, "queried");
});

test("an answer stored while the source is being withdrawn is not kept (A-M3; re-audit S2b)", {
  skip: PG_URL ? false : "needs DATABASE_URL (two connections)",
  timeout: 30_000,
}, async () => {
  const { db: pg, url } = await freshPostgres({ max: 4 });
  const other = await openPostgres({ connectionString: url, max: 1 });
  try {
    await approveOpenLibrary(pg, await insertPrincipal(pg, ["admin", "reviewer"], "founder (S2b test)"));
    const f = new Federation(pg, {
      adapters: [new OpenLibraryFederation(async () => recorded())],
      budgetMs: 2000,
      onCacheError: (e) => {
        throw e;
      },
    });
    // A withdrawal in progress in another process: disableSource's own statements, not yet committed.
    let commit = () => {};
    const committed = new Promise<void>((resolve) => {
      commit = resolve;
    });
    let locked = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const withdrawal = other.transaction(async (tx) => {
      await tx.query(
        "update source set status = 'disabled', disabled_reason = 'test' where id = 'open-library'",
      );
      await tx.query("delete from federation_cache where source_id = 'open-library'");
      locked();
      await committed;
    });
    await isLocked;
    const query = federatedSearch(pg, { q: PRINCIPIA_ISBN13 }, f);
    await new Promise((resolve) => setTimeout(resolve, 300));
    commit();
    await withdrawal;
    await query;
    await f.settled();
    const rows = await pg.query("select lookup from federation_cache where source_id = 'open-library'");
    assert.equal(rows.rows.length, 0, "metadata of a withdrawn source was kept");
  } finally {
    await other.close();
    await pg.close();
  }
});

test("each lookup closes its transport when it ends, answered or failed (re-audit N9)", async () => {
  await clearCache();
  let closed = 0;
  const inner = recorded();
  const answering = { get: inner.get.bind(inner), close: () => closed++ };
  assert.equal(only((await ask(federation(answering), PRINCIPIA_ISBN13)).coverage).status, "queried");
  assert.equal(closed, 1);
  const failing = {
    get: async () => {
      throw new ConnectorError("transient", "connection reset (test)");
    },
    close: () => closed++,
  };
  assert.equal(only((await ask(federation(failing), isbn13("978000000399"))).coverage).status, "failed");
  assert.equal(closed, 2);
});

test("an identifier this library holds but may not show is not looked up, and its cached answer goes (re-audit N4)", async () => {
  // Founder decision: the page says it cannot be looked up here, without saying why.
  await clearCache();
  const first = await ask(federation(recorded()), PRINCIPIA_ISBN13);
  assert.equal(only(first.external_results).result_kind, "external");
  assert.equal((await db.query("select 1 from federation_cache")).rows.length, 1, "the answer is cached");
  // This library then records the same ISBN on an edition it may not show.
  const work = await createWork(db, admin, { title: "A withheld treatise (N4)" });
  const edition = await createEdition(db, admin, {
    workId: work,
    title: "A withheld treatise, the edition",
    identifiers: [{ type: "isbn13", value: PRINCIPIA_ISBN13 }],
  });
  await recordRightsDecision(db, admin, {
    object: { kind: "work", id: work },
    action: "index_metadata",
    decision: "granted",
    basis: "test: grant",
  });
  await recordRightsDecision(db, admin, {
    object: { kind: "edition", id: edition },
    action: "index_metadata",
    decision: "denied",
    basis: "test: rights holder objection",
  });
  await applyRecordedRightsChanges(db);
  assert.equal(
    (await db.query("select 1 from federation_cache")).rows.length,
    0,
    "the cached answer was deleted with the denial",
  );
  const t = recorded();
  const page = await ask(federation(t), PRINCIPIA_ISBN13);
  assert.deepEqual(page.results, []);
  assert.deepEqual(page.external_results, [], "the source's record is not shown");
  assert.deepEqual(t.calls, [], "the source was not asked");
  const c = only(page.coverage);
  assert.equal(c.status, "unavailable");
  assert.equal(c.retryable, false);
  assert.match(c.message, /cannot be looked up here/);
  assert.equal(page.explanation?.code, "no_match");
  assert.match(page.explanation?.message ?? "", /cannot be looked up here/);
  assert.doesNotMatch(JSON.stringify(page), /No work in the catalogue carries|withheld|denied|rights/i);
  // A cached answer recorded before is not served either (the deletion is not the only guard).
  await db.query(
    `insert into federation_cache (source_id, lookup, adapter_version, outcome, records, retrieved_at, expires_at)
     select source_id, 'isbn13:' || $1, adapter_version, outcome, records, retrieved_at, expires_at
       from (values ('open-library', '1', 'found', '[{"title":"x"}]'::jsonb, now(), now() + interval '1 day'))
            v(source_id, adapter_version, outcome, records, retrieved_at, expires_at)`,
    [PRINCIPIA_ISBN13],
  );
  assert.deepEqual((await ask(federation(recorded()), PRINCIPIA_ISBN13)).external_results, []);
});
