// M02-T04 acceptance: the Open Library mapper on RECORDED fixtures, and the
// connector against the M02-T02 contract suite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import {
  type CanonicalDraft,
  ConnectorError,
  draftViolations,
  type MapResult,
  type RecordKind,
  type SourcePayload,
  sha256Hex,
} from "../../src/discovery/connector.ts";
import { runConnectorContract } from "../../src/discovery/connector-contract.ts";
import {
  listingUrl,
  OpenLibraryConnector,
  recordUrl,
} from "../../src/discovery/connectors/open-library/connector.ts";
import { isPermittedOpenLibraryUrl } from "../../src/discovery/connectors/open-library/endpoints.ts";
import {
  mapOpenLibrary,
  minimiseAuthor,
  olidFromKey,
  olRef,
  WITHHELD_FIELDS,
} from "../../src/discovery/connectors/open-library/mapper.ts";
import { FixtureTransport } from "../../src/discovery/fixture-transport.ts";
import {
  loadRecorded,
  openLibraryHarness,
  recordedBody,
  recordedNames,
  serveRecorded,
} from "./fixtures/open-library-harness.ts";

const LOG = readFileSync(
  new URL("../../../../verification/evidence/M02/ol-request-log.txt", import.meta.url),
  "utf8",
);

/** Fields the mapper may consume per kind; anything else must appear verbatim in `unmapped`. */
const CONSUMABLE: Record<RecordKind, ReadonlySet<string>> = {
  work: new Set(["key", "type", "title", "subtitle", "first_publish_date", "authors", "subjects"]),
  edition: new Set([
    "key",
    "type",
    "title",
    "subtitle",
    "edition_name",
    "publish_date",
    "works",
    "publishers",
    "contributors",
    "languages",
    "translated_from",
    "isbn_10",
    "isbn_13",
    "oclc_numbers",
    "oclc_number",
    "lccn",
    "ocaid",
  ]),
  agent: new Set(["key", "type", "name", "birth_date", "death_date", "entity_type"]),
};
const EDITION_ONLY = new Set(["isbn10", "isbn13", "oclc", "lccn", "ia", "olid_edition"]);

function clockOf(name: string): () => Date {
  const at = new Date(loadRecorded(name).retrieved_at);
  return () => at;
}

async function fetchRecorded(name: string, kind: RecordKind) {
  const fx = loadRecorded(name);
  const t = new FixtureTransport(clockOf(name));
  serveRecorded(t, fx);
  const id = new URL(fx.url).pathname.split("/")[2]?.replace(".json", "") ?? "";
  const r = await new OpenLibraryConnector(t).fetch(olRef(kind, id));
  assert.equal(r.status, "ok", `${name}: fetch ${r.status}`);
  if (r.status !== "ok") throw new Error("unreachable");
  return { fx, payload: r.payload };
}

function mappedDraft<K extends CanonicalDraft["kind"]>(m: MapResult, kind: K) {
  assert.equal(m.status, "mapped", JSON.stringify(m));
  if (m.status !== "mapped" || m.draft.kind !== kind) throw new Error(`expected a mapped ${kind}`);
  return { ...m, draft: m.draft as Extract<CanonicalDraft, { kind: K }> };
}

/** Lossless: each source field is consumed (and allowed to be) or kept verbatim in unmapped. */
function assertLossless(body: Record<string, unknown>, m: MapResult, kind: RecordKind, label: string): void {
  if (m.status !== "mapped") throw new Error(`${label}: not mapped`);
  for (const [k, v] of Object.entries(body)) {
    if (k in m.unmapped) assert.deepEqual(m.unmapped[k], v, `${label}: unmapped.${k} altered`);
    else assert.ok(CONSUMABLE[kind].has(k), `${label}: field ${k} neither consumed nor kept`);
  }
  for (const k of Object.keys(m.unmapped)) assert.ok(k in body, `${label}: unmapped.${k} invented`);
}

function payloadOf(kind: RecordKind, body: Record<string, unknown>): SourcePayload {
  const id = olidFromKey(kind, body.key);
  assert.ok(id, `entry key ${String(body.key)}`);
  return {
    ref: olRef(kind, id),
    fetchedFrom: recordUrl(olRef(kind, id)),
    observedAt: new Date(0),
    rawSha256: "0".repeat(64),
    byteLength: 0,
    body: kind === "agent" ? minimiseAuthor(body) : body,
  };
}

describe("Open Library recorded fixtures (M02-T04)", () => {
  test("every fixture is RECORDED, from an approved endpoint, hashed and in the request log", () => {
    const names = recordedNames();
    assert.ok(names.length >= 15, `only ${names.length} fixtures`);
    for (const name of names) {
      const fx = loadRecorded(name);
      assert.equal(fx.label, "RECORDED", name);
      assert.equal(fx.source, "open-library", name);
      assert.equal(fx.status, 200, name);
      assert.ok(isPermittedOpenLibraryUrl(fx.url), `${name}: ${fx.url}`);
      assert.ok(isPermittedOpenLibraryUrl(fx.final_url), `${name}: ${fx.final_url}`);
      assert.ok(!Number.isNaN(Date.parse(fx.retrieved_at)) && fx.retrieved_at.endsWith("Z"), name);
      assert.equal(
        sha256Hex(new TextEncoder().encode(fx.body)),
        fx.sha256,
        `${name}: body differs from hash`,
      );
      assert.ok(
        LOG.includes(`${fx.retrieved_at} GET ${fx.url} -> 200 final=${fx.final_url}`) &&
          LOG.includes(`sha256=${fx.sha256}`),
        `${name}: request not in ol-request-log.txt`,
      );
    }
  });
});

describe("Open Library listing (M02-T04)", () => {
  test("multi-edition work: Principia's 104 editions over three recorded pages, resumable", async () => {
    const scope = { editionsOf: "OL104736W" };
    const t = new FixtureTransport();
    for (const [i, offset] of [0, 50, 100].entries())
      serveRecorded(t, loadRecorded(`principia-editions-${i + 1}`), listingUrl(scope, offset, 50));
    const c = new OpenLibraryConnector(t);
    const refs = [];
    const checkpoints = [];
    let from = null;
    for (let pages = 0; pages < 5; pages++) {
      const page = await c.list(scope, from);
      refs.push(...page.refs);
      if (!page.next) break;
      checkpoints.push(page.next);
      from = page.next;
    }
    assert.equal(refs.length, 104);
    assert.equal(recordedBody("principia-editions-1").size, 104, "matches the source's own count");
    assert.equal(new Set(refs.map((r) => r.externalId)).size, 104, "no duplicates");
    assert.ok(
      refs.every((r) => r.kind === "edition" && r.url === `https://openlibrary.org/books/${r.externalId}`),
    );
    assert.deepEqual(
      t.calls,
      [0, 50, 100].map((o) => listingUrl(scope, o, 50)),
    );
    assert.deepEqual(
      checkpoints.map((cp) => [cp.page, cp.emitted]),
      [
        ["50", 50],
        ["100", 100],
      ],
    );
    // Resume from the first checkpoint with a fresh connector.
    const rest = [];
    let next = checkpoints[0] ?? null;
    while (next) {
      const page = await new OpenLibraryConnector(t).list(scope, next);
      rest.push(...page.refs);
      next = page.next;
    }
    assert.deepEqual(rest, refs.slice(50));
  });

  test("subject listings: a full page continues; the real empty subject ends", async () => {
    const t = new FixtureTransport();
    serveRecorded(t, loadRecorded("subject-incunabula"), listingUrl({ subject: "incunabula" }, 0, 50));
    serveRecorded(
      t,
      loadRecorded("subject-anonymous-works"),
      listingUrl({ subject: "anonymous_works" }, 0, 50),
    );
    const c = new OpenLibraryConnector(t);
    const full = await c.list({ subject: "incunabula" }, null);
    assert.equal(full.refs.length, 50);
    assert.ok(full.refs.every((r) => r.kind === "work" && /^OL\d+W$/.test(r.externalId)));
    assert.equal(full.next?.page, "50");
    assert.equal(full.next?.emitted, 50);
    const empty = await c.list({ subject: "anonymous_works" }, null);
    assert.deepEqual(empty, { refs: [], next: null });
  });

  test("refuses scopes and checkpoints outside the approved endpoints before any request", async () => {
    // A transport that ignores the endpoint permit: the connector's own check must refuse alone
    // (defence in depth; the real transport also applies the permit to every hop).
    const t = new FixtureTransport();
    const c = new OpenLibraryConnector({ get: (url: string) => t.get(url) });
    for (const scope of [
      { subject: "../search" },
      { subject: "Bible" },
      { editionsOf: "OL0W" },
      { editionsOf: "OL1M" },
    ])
      await assert.rejects(
        c.list(scope, null),
        (e) => e instanceof ConnectorError && e.errorClass === "policy",
      );
    await assert.rejects(
      c.list(
        { subject: "bible" },
        { connectorVersion: "1.0.0", page: "x" as never, since: null, emitted: 0 },
      ),
      (e) => e instanceof ConnectorError && e.errorClass === "checkpoint",
    );
    // Offsets above 9999 fall outside the approved query form.
    await assert.rejects(
      c.list(
        { subject: "bible" },
        { connectorVersion: "1.0.0", page: "10000" as never, since: null, emitted: 0 },
      ),
      (e) => e instanceof ConnectorError && e.errorClass === "policy",
    );
    await assert.rejects(
      c.fetch(olRef("work", "OL1M")),
      (e) => e instanceof ConnectorError && e.errorClass === "policy",
    );
    assert.deepEqual(t.calls, [], "nothing was sent");
  });

  test("a listing with an entry that has no Open Library key is refused, not skipped", async () => {
    const t = new FixtureTransport();
    t.json(listingUrl({ subject: "bible" }, 0, 50), {
      works: [{ key: "/works/OL1W" }, { key: "/search.json" }],
    });
    await assert.rejects(
      new OpenLibraryConnector(t).list({ subject: "bible" }, null),
      (e) => e instanceof ConnectorError && e.errorClass === "unexpected_status",
    );
  });
});

describe("Open Library fetch and mapping on recorded records (M02-T04)", () => {
  test("Principia work: bytes hashed as received; author, subjects; missing date reported, not invented", async () => {
    const { fx, payload } = await fetchRecorded("principia-work", "work");
    assert.equal(payload.rawSha256, fx.sha256);
    assert.equal(payload.byteLength, new TextEncoder().encode(fx.body).byteLength);
    assert.equal(payload.observedAt.toISOString(), fx.retrieved_at);
    const m = mappedDraft(mapOpenLibrary(payload), "work");
    assert.equal(m.draft.title, "Philosophiae naturalis principia mathematica");
    assert.deepEqual(m.draft.creators, [{ ref: { kind: "agent", externalId: "OL18916A" }, role: "author" }]);
    assert.equal(m.draft.subjects.length, 28);
    assert.equal(m.draft.created, null);
    assert.equal(m.draft.originalLanguage, null);
    assert.deepEqual(m.draft.identifiers, [{ type: "olid_work", value: "OL104736W" }]);
    assert.deepEqual(m.issues, [{ code: "missing_field", field: "first_publish_date" }]);
    assert.deepEqual(Object.keys(m.unmapped).sort(), [
      "covers",
      "created",
      "last_modified",
      "latest_revision",
      "revision",
      "subject_people",
      "subject_times",
    ]);
  });

  test("translation: 1850 English Principia translated from Latin by A. Motte", async () => {
    const { payload } = await fetchRecorded("edition-translation-1850", "edition");
    const m = mappedDraft(mapOpenLibrary(payload), "edition");
    assert.deepEqual(m.draft.translatedFrom, ["lat"]);
    assert.deepEqual(m.draft.languages, ["eng"]);
    assert.deepEqual(m.draft.contributors, [{ ref: null, name: "A. Motte", role: "translator" }]);
    assert.deepEqual(m.draft.works, [{ kind: "work", externalId: "OL104736W" }]);
    assert.equal(m.draft.published?.precision, "year");
    assert.equal(m.draft.published?.sourceText, "1850");
    assert.ok(m.draft.identifiers.some((i) => i.type === "oclc" && i.value === "1136301046"));
    assert.equal(m.unmapped.translation_of, "Philosophiae naturalis principia mathematica", "kept verbatim");
  });

  test("ISBNs land on the edition, normalised; a day date with a month name is parsed", async () => {
    const { payload } = await fetchRecorded("edition-isbn-1966", "edition");
    const m = mappedDraft(mapOpenLibrary(payload), "edition");
    assert.equal(m.draft.title, "Principia", "trailing space trimmed");
    assert.ok(m.draft.identifiers.some((i) => i.type === "isbn13" && i.value === "9780520009288"));
    assert.ok(m.draft.identifiers.some((i) => i.type === "isbn10" && i.value === "0520009282"));
    assert.equal(m.draft.published?.precision, "day");
    assert.equal(m.draft.published?.sourceText, "January 1, 1966");
    assert.deepEqual(draftViolations(m.draft), []);
    assert.ok("identifiers" in m.unmapped, "goodreads/librarything ids have no canonical type: kept");
  });

  test("ISBNs on a work record are never mapped to the work", async () => {
    // SYNTHETIC: the recorded Principia work with ISBN fields added.
    const body = { ...recordedBody("principia-work"), isbn_13: ["9780520009288"], isbn_10: ["0520009282"] };
    const m = mappedDraft(mapOpenLibrary(payloadOf("work", body)), "work");
    assert.deepEqual(m.draft.identifiers, [{ type: "olid_work", value: "OL104736W" }]);
    assert.deepEqual(m.unmapped.isbn_13, ["9780520009288"]);
    assert.deepEqual(draftViolations(m.draft), []);
  });

  test("malformed dates ('xxxx', '/1993') become null with an issue; source text kept", async () => {
    for (const [name, raw] of [
      ["edition-malformed-xxxx", "xxxx"],
      ["edition-malformed-slash", "/1993"],
    ] as const) {
      const { payload } = await fetchRecorded(name, "edition");
      const m = mappedDraft(mapOpenLibrary(payload), "edition");
      assert.equal(m.draft.published, null, name);
      assert.ok(
        m.issues.some((i) => i.code === "unparsed_date" && i.field === "publish_date"),
        name,
      );
      assert.equal(m.unmapped.publish_date, raw, `${name}: source text kept verbatim`);
    }
    const { payload } = await fetchRecorded("edition-malformed-slash", "edition");
    const m = mappedDraft(mapOpenLibrary(payload), "edition");
    assert.deepEqual(m.draft.publishers, [], "a cataloguer's placeholder is not a publisher");
    assert.deepEqual(m.unmapped.publishers, ["[publisher not identified]"]);
    assert.ok(m.draft.identifiers.some((i) => i.type === "isbn13" && i.value === "9781478107163"));
    assert.ok(m.draft.identifiers.some((i) => i.type === "ia" && i.value === "isbn_9781478107163"));
  });

  test("author: biography, photos and links are withheld at fetch; identity fields map", async () => {
    const { fx, payload } = await fetchRecorded("author-newton", "agent");
    assert.equal(payload.rawSha256, fx.sha256, "hash attests the bytes received");
    const body = payload.body as Record<string, unknown>;
    for (const k of ["bio", "photos", "links"]) assert.ok(!(k in body), `${k} stored`);
    assert.deepEqual(body[WITHHELD_FIELDS], ["bio", "links", "photos"]);
    const m = mappedDraft(mapOpenLibrary(payload), "agent");
    assert.equal(m.draft.name, "Sir Isaac Newton");
    assert.equal(m.draft.agentKind, "unknown", "the record does not state person/organisation");
    assert.equal(m.draft.born?.precision, "day");
    assert.equal(m.draft.born?.sourceText, "25 December 1642");
    assert.equal(m.draft.died?.sourceText, "20 March 1727");
    assert.deepEqual(m.draft.identifiers, [
      { type: "olid_author", value: "OL18916A" },
      { type: "wikidata", value: "Q935" },
    ]);
    assert.ok("remote_ids" in m.unmapped, "VIAF/ISNI etc. have no canonical type yet: kept");
    assert.deepEqual(m.issues, []);
  });

  test("no author: real edition records without authors and a derived work map without inventing any", async () => {
    const principia = [1, 2, 3].flatMap(
      (i) => recordedBody(`principia-editions-${i}`).entries as Array<Record<string, unknown>>,
    );
    assert.equal(principia.filter((e) => "authors" in e).length, 0, "no Principia edition names an author");
    for (const e of principia) {
      const m = mappedDraft(mapOpenLibrary(payloadOf("edition", e)), "edition");
      assert.ok(m.draft.contributors.every((c) => c.name !== null));
    }
    // SYNTHETIC: no real author-less work was found (ol-no-author-search.txt); derive one.
    const { authors: _drop, ...body } = recordedBody("principia-work");
    const m = mappedDraft(mapOpenLibrary(payloadOf("work", body)), "work");
    assert.deepEqual(m.draft.creators, []);
    assert.ok(m.issues.some((i) => i.code === "missing_field" && i.field === "authors"));
  });

  test("every recorded record maps without loss; edition identifiers only on editions", () => {
    const records: Array<{ kind: RecordKind; body: Record<string, unknown>; label: string }> = [];
    for (const name of recordedNames()) {
      const body = recordedBody(name);
      if (Array.isArray(body.entries))
        for (const e of body.entries as Array<Record<string, unknown>>)
          records.push({ kind: "edition", body: e, label: `${name}:${String(e.key)}` });
      else if (body.type && !("work_count" in body)) {
        const t = (body.type as { key: string }).key;
        const kind: RecordKind = t === "/type/work" ? "work" : t === "/type/edition" ? "edition" : "agent";
        records.push({ kind, body, label: name });
      }
    }
    // T04: 216 edition entries in four listings + 6 edition, 1 work and 1 author record (224).
    // T05 cohort: 150 edition entries in three listings + 3 work and 4 author records (157).
    assert.equal(records.length, 381);
    const unparsed = new Set<string>();
    for (const { kind, body, label } of records) {
      const payload = payloadOf(kind, body);
      const m = mapOpenLibrary(payload);
      assert.equal(m.status, "mapped", label);
      if (m.status !== "mapped") continue;
      assert.deepEqual(draftViolations(m.draft), [], label);
      assertLossless(payload.body as Record<string, unknown>, m, kind, label);
      for (const id of m.draft.identifiers)
        if (EDITION_ONLY.has(id.type)) assert.equal(m.draft.kind, "edition", `${label}: ${id.type}`);
      for (const i of m.issues) if (i.code === "unparsed_date") unparsed.add(String(body[i.field]));
      assert.deepEqual(mapOpenLibrary(payload), m, `${label}: map not deterministic`);
    }
    assert.deepEqual([...unparsed].sort(), ["/1993", "xxxx"], "only the genuinely malformed dates fail");
  });
});

describe("Open Library connector contract (M02-T04)", () => {
  for (const kind of ["edition", "work"] as const) {
    test(`passes all contract checks (${kind} listing and records)`, async () => {
      const report = await runConnectorContract(openLibraryHarness(kind));
      const failed = report.results.filter((r) => !r.passed);
      assert.deepEqual(
        failed.map((r) => `${r.check}: ${r.failures.join("; ")}`),
        [],
      );
      assert.equal(report.passed, true);
      assert.equal(report.results.length, 12);
    });
  }

  test("an HTTP redirect outside the record endpoints is refused", async () => {
    const t = new FixtureTransport();
    t.set(recordUrl(olRef("work", "OL104736W")), {
      finalUrl: "https://openlibrary.org/search.json",
      body: "{}",
    });
    await assert.rejects(
      new OpenLibraryConnector(t).fetch(olRef("work", "OL104736W")),
      (e) => e instanceof ConnectorError && e.errorClass === "policy",
    );
  });
});

describe("Open Library connector: M02 review fixes", () => {
  test("every request carries the endpoint policy, so the transport can vet redirect hops (A-M1)", async () => {
    const seen: Array<((u: string) => boolean) | undefined> = [];
    const t = new FixtureTransport();
    const get = t.get.bind(t);
    t.get = (url, options) => {
      seen.push(options?.permit);
      return get(url, options);
    };
    t.json(recordUrl(olRef("work", "OL1W")), { key: "/works/OL1W", type: { key: "/type/work" }, title: "x" });
    await new OpenLibraryConnector(t).fetch(olRef("work", "OL1W"));
    await new OpenLibraryConnector(t).list({ editionsOf: "OL1W" }, null).catch(() => {});
    assert.equal(seen.length, 2);
    for (const p of seen) {
      assert.ok(p, "permit passed");
      assert.equal(p("https://openlibrary.org/search.json?q=x"), false);
      assert.equal(p("https://openlibrary.org/works/OL3W/Some_Title"), false);
      assert.equal(p("https://openlibrary.org/works/OL9W.json"), true);
    }
  });

  test("a redirect to another record that answers 404 is a move to that record, not a deletion (A-M1)", async () => {
    const t = new FixtureTransport();
    t.set(recordUrl(olRef("work", "OL1W")), {
      status: 404,
      finalUrl: "https://openlibrary.org/works/OL9W.json",
      body: "not found",
      contentType: "text/plain",
    });
    const r = await new OpenLibraryConnector(t).fetch(olRef("work", "OL1W"));
    assert.equal(r.status, "deleted");
    if (r.status !== "deleted") return;
    assert.equal(r.redirectTo?.externalId, "OL9W");
    assert.match(r.reason, /redirect to .*OL9W\.json \(which answered 404\)/);
    assert.equal(r.rawSha256, null);
  });

  test("text PostgreSQL cannot store is malformed at fetch and not carried by a listing (A-M2)", async () => {
    const t = new FixtureTransport();
    t.set(recordUrl(olRef("work", "OL1W")), {
      body: '{"key":"/works/OL1W","type":{"key":"/type/work"},"title":"Nul\\u0000here"}',
      contentType: "application/json",
    });
    t.set(recordUrl(olRef("work", "OL2W")), {
      body: '{"key":"/works/OL2W","type":{"key":"/type/work"},"title":"lone \\ud800"}',
      contentType: "application/json",
    });
    t.set(recordUrl(olRef("work", "OL3W")), {
      body: '{"key":"/works/OL3W","type":{"key":"/type/work"},"title":"t","x\\u0000":1}',
      contentType: "application/json",
    });
    const c = new OpenLibraryConnector(t);
    for (const id of ["OL1W", "OL2W", "OL3W"]) {
      const r = await c.fetch(olRef("work", id));
      assert.equal(r.status, "malformed", id);
      if (r.status === "malformed") assert.match(r.detail, /U\+0000 or an unpaired surrogate/);
    }
    const good = {
      key: "/books/OL1M",
      type: { key: "/type/edition" },
      title: "fine",
      works: [{ key: "/works/OL1W" }],
    };
    const bad = { ...good, key: "/books/OL2M", title: "bad\u0000" };
    t.json(listingUrl({ editionsOf: "OL1W" }, 0, 50), { entries: [good, bad] });
    const page = await c.list({ editionsOf: "OL1W" }, null);
    assert.deepEqual(
      page.refs.map((r) => r.externalId),
      ["OL1M", "OL2M"],
    );
    assert.equal(page.payloads?.[0]?.ref.externalId, "OL1M");
    assert.equal(page.payloads?.[1], null, "the unstorable record is fetched, not carried");
  });

  test("deeply nested JSON is malformed, not a crash (re-audit N1)", async () => {
    const t = new FixtureTransport();
    const deep = `${"[".repeat(5000)}${"]".repeat(5000)}`;
    t.set(recordUrl(olRef("work", "OL1W")), {
      body: `{"key":"/works/OL1W","type":{"key":"/type/work"},"title":"t","x":${deep}}`,
      contentType: "application/json",
    });
    t.set(listingUrl({ editionsOf: "OL1W" }, 0, 50), {
      body: `{"entries":[{"key":"/books/OL1M","x":${deep}}]}`,
      contentType: "application/json",
    });
    const c = new OpenLibraryConnector(t);
    const r = await c.fetch(olRef("work", "OL1W"));
    assert.equal(r.status, "malformed");
    if (r.status === "malformed") assert.match(r.detail, /nested deeper than 64 levels/);
    await assert.rejects(
      c.list({ editionsOf: "OL1W" }, null),
      (e) =>
        e instanceof ConnectorError &&
        e.errorClass === "unexpected_status" &&
        /nested deeper than 64 levels/.test(e.message),
    );
  });

  test("an author's unstorable text matters only in fields that are stored (re-audit N4)", async () => {
    const t = new FixtureTransport();
    const author = (id: string, extra: Record<string, unknown>) =>
      JSON.stringify({ key: `/authors/${id}`, type: { key: "/type/author" }, name: "A. Name", ...extra });
    t.set(recordUrl(olRef("agent", "OL1A")), { body: author("OL1A", { bio: "withheld\u0000" }) });
    t.set(recordUrl(olRef("agent", "OL2A")), { body: author("OL2A", { personal_name: "kept\u0000" }) });
    const c = new OpenLibraryConnector(t);
    const ok = await c.fetch(olRef("agent", "OL1A"));
    assert.equal(ok.status, "ok", "the biography is never stored, so its text does not matter");
    if (ok.status === "ok") assert.equal("bio" in (ok.payload.body as object), false);
    const bad = await c.fetch(olRef("agent", "OL2A"));
    assert.equal(bad.status, "malformed");
    if (bad.status === "malformed") assert.match(bad.detail, /personal_name contains U\+0000/);
  });

  test("a redirect to another record that is failing is retried later, not recorded as a move (re-audit N3)", async () => {
    const t = new FixtureTransport();
    t.set(recordUrl(olRef("work", "OL1W")), {
      status: 503,
      finalUrl: "https://openlibrary.org/works/OL9W.json",
      body: "unavailable",
      contentType: "text/plain",
    });
    await assert.rejects(
      new OpenLibraryConnector(t).fetch(olRef("work", "OL1W")),
      (e) => e instanceof ConnectorError && e.errorClass === "transient",
    );
  });

  test("a work author with a non-author role is not stated as an author (A-L7)", () => {
    const payload = payloadOf("work", {
      key: "/works/OL5W",
      type: { key: "/type/work" },
      title: "Illustrated",
      authors: [
        { author: { key: "/authors/OL7A" }, type: { key: "/type/illustrator_role" } },
        { author: { key: "/authors/OL8A" }, type: { key: "/type/author_role" } },
      ],
    });
    const m = mapOpenLibrary(payload);
    assert.equal(m.status, "mapped");
    if (m.status !== "mapped" || m.draft.kind !== "work") return;
    assert.deepEqual(
      m.draft.creators.map((c) => c.ref.externalId),
      ["OL8A"],
    );
    assert.ok("authors" in m.unmapped, "the whole field stays in unmapped");
  });

  test("an ISBN failing its checksum is not mapped; the issue is reported and the field kept (contract gap)", () => {
    const m = mapOpenLibrary(
      payloadOf("edition", {
        key: "/books/OL9M",
        type: { key: "/type/edition" },
        title: "Checksum",
        works: [{ key: "/works/OL1W" }],
        isbn_13: ["9780520009289", "9780520009288"],
      }),
    );
    assert.equal(m.status, "mapped");
    if (m.status !== "mapped") return;
    const isbns = m.draft.identifiers.filter((i) => i.type === "isbn13").map((i) => i.value);
    assert.deepEqual(isbns, ["9780520009288"], "only the valid ISBN is mapped");
    assert.ok(m.issues.some((i) => i.code === "invalid_identifier" && i.field === "isbn_13"));
    assert.ok("isbn_13" in m.unmapped, "the source field stays in unmapped");
  });

  test("a source key named __proto__ is kept in unmapped as data (A-L8)", () => {
    const body = JSON.parse(
      '{"key":"/works/OL6W","type":{"key":"/type/work"},"title":"t","__proto__":{"polluted":"yes"}}',
    );
    const m = mapOpenLibrary(payloadOf("work", body));
    assert.equal(m.status, "mapped");
    assert.deepEqual(Object.keys(m.unmapped), ["__proto__"]);
    assert.equal(JSON.stringify(m.unmapped), '{"__proto__":{"polluted":"yes"}}');
    assert.equal((m.unmapped as { polluted?: string }).polluted, undefined);
  });
});
