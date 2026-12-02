// M03-T05: the work page's Knowledge Passport subset (AX-024.02) and its API route.
// - Generated from the normalised records (the search document, source records, domains,
//   assessments and rights), with every missing field stated as missing, never a silent null.
// - Only what may be indexed is shown; raw payloads never appear.
// Data: the RECORDED Principia cohort harvested through the real M02 harvest, plus works made
// through the real catalogue and rights APIs.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { createApiServer } from "../../src/api/http.ts";
import { parseHistoricalDate } from "../../src/catalogue/historical-date.ts";
import { mergeWorks } from "../../src/catalogue/identity-resolution.ts";
import { type WorkPassport, workPassport } from "../../src/catalogue/passport.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { createCohort, runHarvest } from "../../src/discovery/harvest.ts";
import { type Actor, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import {
  runSearchConsumerCycle,
  startSearchConsumerLoop,
  writeSearchDocument,
} from "../../src/search/documents.ts";
import { search } from "../../src/search/query.ts";
import {
  approveOpenLibrary,
  openLibrarySource,
  recordedTransport,
} from "../discovery/fixtures/harvest-fixtures.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

let db: Database;
let admin: Actor;
let adminId: string;
const ids: Record<string, string> = {};

async function grant(kind: "work" | "edition", id: string) {
  await recordRightsDecision(db, admin, {
    object: { kind, id },
    action: "index_metadata",
    decision: "granted",
    basis: "test: reviewer grant",
  });
}

before(async () => {
  db = await freshDb();
  adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
  admin = await loadActor(db, adminId);
  await approveOpenLibrary(db, adminId);
  const source = openLibrarySource(recordedTransport(db));
  await createCohort(
    db,
    systemActor("system:harvest"),
    "open-library",
    "principia",
    { subjects: [], works: ["OL104736W"], maxWorks: 1, maxEditionsPerWork: 200, maxRequests: 20 },
    source,
  );
  await runHarvest(db, { source, cohortId: "principia" });

  // A controlled work: a domain, a preservation priority, one indexable and one withheld edition.
  ids.controlled = await createWork(db, admin, {
    title: "Tractatus de sphaera",
    originalTitle: "De sphaera mundi",
    originalLanguage: "lat",
    created: parseHistoricalDate("c. 1230"),
    creators: [{ name: "Johannes de Sacrobosco" }],
    domains: ["F.02"],
  });
  await grant("work", ids.controlled);
  ids.shown = await createEdition(db, admin, {
    workId: ids.controlled,
    title: "Sphaera mundi",
    language: "lat",
    publisher: "Ratdolt",
    published: parseHistoricalDate("1482"),
    identifiers: [{ type: "oclc", value: "12345678" }],
  });
  await grant("edition", ids.shown);
  // Never granted: its fields must not appear.
  await createEdition(db, admin, {
    workId: ids.controlled,
    title: "Withheld Sphaera",
    publisher: "Secret Press",
  });
  await db.query(
    `insert into work_assessment (work_id, dimension, value, rationale, assessor_id, assessor_kind)
     values ($1, 'preservation_priority', 'high', 'test: only early printed copy', $2, 'reviewer')`,
    [ids.controlled, adminId],
  );
  // A credibility assessment revised once: only the current one may appear.
  await db.query(
    `with cur as (
       insert into work_assessment (work_id, dimension, value, rationale, assessor_id, assessor_kind)
       values ($1, 'credibility', 'high', 'test: current judgement', $2, 'reviewer') returning id
     )
     insert into work_assessment (work_id, dimension, value, rationale, assessor_id, assessor_kind, superseded_by)
     select $1, 'credibility', 'low', 'test: superseded judgement', $2, 'reviewer', id from cur`,
    [ids.controlled, adminId],
  );

  // A bare work: nothing stated beyond its title.
  ids.bare = await createWork(db, admin, { title: "Anonymous fragment" });
  await grant("work", ids.bare);
  // A work with no rights to index its metadata.
  ids.hidden = await createWork(db, admin, { title: "Not indexable" });
  // Two works, one merged into the other.
  ids.survivor = await createWork(db, admin, { title: "Merged survivor" });
  await grant("work", ids.survivor);
  ids.merged = await createWork(db, admin, { title: "Merged duplicate" });
  await grant("work", ids.merged);
  await mergeWorks(db, admin, ids.survivor, ids.merged, "test: same work");
  await runSearchConsumerCycle(db);

  const r = await db.query<{ id: string }>(
    "select work_id::text as id from identifier where type = 'olid_work' and value = 'OL104736W'",
  );
  ids.principia = r.rows[0]?.id ?? "";
  assert.ok(ids.principia, "Principia harvested");
});

after(async () => {
  await db?.close();
});

async function found(id: string): Promise<WorkPassport> {
  const r = await workPassport(db, id);
  assert.equal(r.kind, "found", `${id}: ${JSON.stringify(r)}`);
  return (r as { passport: WorkPassport }).passport;
}

test("a harvested work's passport lists its editions, sources with provenance, identifiers and rights", async () => {
  const p = await found(ids.principia ?? "");
  assert.equal(p.passport_version, 1);
  assert.equal(p.work_id, ids.principia);
  assert.equal(p.title, "Philosophiae naturalis principia mathematica");
  const doc = (
    await db.query<{ document: { editions: unknown[]; sources: unknown[] } }>(
      "select document from search_document where work_id = $1",
      [ids.principia],
    )
  ).rows[0]?.document;
  assert.ok(doc);
  assert.equal(p.editions.length, doc.editions.length, "every indexable edition, and only those");
  assert.ok(p.editions.length > 1);
  assert.ok(p.identifiers.some((i) => i.type === "olid_work" && i.value === "OL104736W"));

  // Each source reference carries the retrieval time and the hash of the bytes received.
  assert.equal(p.sources.length, doc.sources.length);
  const work = p.sources.find((s) => s.record_kind === "work");
  assert.ok(work);
  assert.equal(work.source_id, "open-library");
  assert.equal(work.source_name, "Open Library");
  assert.equal(work.url, "https://openlibrary.org/works/OL104736W");
  const row = (
    await db.query<{ observed_at: Date; raw_sha256: string }>(
      "select observed_at, raw_sha256 from source_record where source_id = 'open-library' and external_id = 'OL104736W'",
    )
  ).rows[0];
  assert.ok(row);
  assert.equal(work.retrieved_at, new Date(row.observed_at).toISOString());
  assert.equal(work.record_sha256, row.raw_sha256);

  // Rights for every action: metadata through the approved source policy, nothing else decided.
  const rights = Object.fromEntries(p.rights.map((r) => [r.action, r]));
  assert.deepEqual(Object.keys(rights).sort(), [
    "acquire",
    "discover",
    "index_metadata",
    "preserve",
    "redistribute",
    "transform",
  ]);
  assert.deepEqual(rights.index_metadata, {
    action: "index_metadata",
    allowed: true,
    basis: "source_policy",
  });
  assert.deepEqual(rights.acquire, { action: "acquire", allowed: false, basis: "unknown_rights" });
  assert.equal(p.access_status.value, "metadata_only");
  assert.match(p.access_status.note, /a description of the work, not the work itself/);

  // What the library cannot give yet is said, not left out.
  assert.deepEqual(p.content_hashes.status, "not_held");
  assert.equal(p.related_works.status, "not_yet_available");
  assert.equal(p.citations.status, "not_yet_available");
  assert.equal(p.assessments.status, "not_assessed");
  assert.equal(p.preservation_priority.status, "not_assessed");

  // Nothing of the raw source payloads.
  const text = JSON.stringify(p);
  for (const withheld of ["raw_payload", "subject_people", "covers", "latest_revision"])
    assert.ok(!text.includes(withheld), `passport holds ${withheld}`);
});

test("stated fields are known; unstated fields are explicitly missing, with a reason", async () => {
  const c = await found(ids.controlled ?? "");
  assert.deepEqual(c.original_title, { status: "known", value: "De sphaera mundi" });
  assert.deepEqual(c.original_language, { status: "known", value: "lat" });
  assert.equal(c.created.status, "known");
  if (c.created.status === "known") {
    assert.equal(c.created.value.circa, true);
    assert.equal(c.created.value.text, "c. 1230");
    assert.equal(c.created.value.earliest_year !== null && c.created.value.earliest_year <= 1230, true);
  }
  assert.equal(c.domains.status, "known");
  if (c.domains.status === "known")
    assert.deepEqual(c.domains.value, [
      { code: "F.02", label: "Formal and Fundamental Sciences", assigned_by: "reviewer" },
    ]);
  assert.equal(c.preservation_priority.status, "known");
  if (c.preservation_priority.status === "known") assert.equal(c.preservation_priority.value.value, "high");
  assert.equal(c.assessments.status, "known");
  if (c.assessments.status === "known")
    assert.deepEqual(
      c.assessments.value.map((a) => [a.dimension, a.value, a.rationale, a.assessor_kind]),
      [["credibility", "high", "test: current judgement", "reviewer"]],
      "only the current assessment; the superseded one and the preservation priority are not listed here",
    );
  assert.equal(c.sources.length, 0);

  // Only the indexable edition, with its own fields; the withheld edition is absent entirely.
  assert.equal(c.editions.length, 1);
  const e = c.editions[0];
  assert.ok(e);
  assert.equal(e.title, "Sphaera mundi");
  assert.deepEqual(e.publisher, { status: "known", value: "Ratdolt" });
  assert.equal(e.edition_statement.status, "unknown");
  assert.ok(!JSON.stringify(c).includes("Secret Press"));
  assert.ok(!JSON.stringify(c).includes("Withheld"));

  const b = await found(ids.bare ?? "");
  for (const field of [
    "original_title",
    "creators",
    "form",
    "original_language",
    "created",
    "languages",
  ] as const) {
    const f = b[field];
    assert.equal(f.status, "unknown", field);
    assert.ok("note" in f && f.note.length > 0, `${field} says why`);
  }
  assert.equal(b.domains.status, "not_assessed");
  assert.deepEqual(b.editions, []);
});

test("unknown, unindexable and merged works have no passport", async () => {
  assert.deepEqual(await workPassport(db, ids.hidden ?? ""), { kind: "not_found" });
  assert.deepEqual(await workPassport(db, "00000000-0000-4000-8000-000000000000"), { kind: "not_found" });
  assert.deepEqual(await workPassport(db, "not-a-uuid"), { kind: "not_found" });
  assert.deepEqual(await workPassport(db, ids.merged ?? ""), { kind: "merged", into: ids.survivor });
});

test("the API serves the passport at /api/v1/works/{id} and names what it cannot serve", async () => {
  const server = createApiServer({ db, log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/works`;
  try {
    const ok = await fetch(`${base}/${ids.controlled}`);
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { api_version: number; work: WorkPassport; correlation_id: string };
    assert.equal(body.api_version, 1);
    assert.equal(body.work.title, "Tractatus de sphaera");
    assert.ok(body.correlation_id);

    const hidden = await fetch(`${base}/${ids.hidden}`);
    assert.equal(hidden.status, 404);
    assert.equal(((await hidden.json()) as { error: { code: string } }).error.code, "not_found");

    const merged = await fetch(`${base}/${ids.merged}`);
    assert.equal(merged.status, 404);
    const m = (await merged.json()) as { error: { code: string; moved_to?: string } };
    assert.equal(m.error.code, "not_found");
    assert.equal(m.error.moved_to, ids.survivor);

    const bad = await fetch(`${base}/not-a-uuid`);
    assert.equal(bad.status, 404);
    const extra = await fetch(`${base}/${ids.controlled}?fields=all`);
    assert.equal(extra.status, 400);
    assert.equal(((await extra.json()) as { error: { field: string } }).error.field, "fields");
    const post = await fetch(`${base}/${ids.controlled}`, { method: "POST" });
    assert.equal(post.status, 405);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a merged work names its survivor only when the survivor is shown, following later merges (A-L4)", async () => {
  // Two works nobody may index, one merged into the other: neither is confirmed to exist.
  const hiddenSurvivor = await createWork(db, admin, { title: "Hidden survivor" });
  const hiddenMerged = await createWork(db, admin, { title: "Hidden duplicate" });
  await mergeWorks(db, admin, hiddenSurvivor, hiddenMerged, "test: same work");
  // A chain: first into middle, middle into last; only the last is shown.
  const last = await createWork(db, admin, { title: "Chain end" });
  await grant("work", last);
  const middle = await createWork(db, admin, { title: "Chain middle" });
  await grant("work", middle);
  const first = await createWork(db, admin, { title: "Chain start" });
  await grant("work", first);
  await mergeWorks(db, admin, middle, first, "test: same work");
  await mergeWorks(db, admin, last, middle, "test: same work");
  await runSearchConsumerCycle(db);
  assert.deepEqual(await workPassport(db, hiddenMerged), { kind: "not_found" });
  assert.deepEqual(await workPassport(db, hiddenSurvivor), { kind: "not_found" });
  assert.deepEqual(await workPassport(db, first), { kind: "merged", into: last });
  assert.deepEqual(await workPassport(db, middle), { kind: "merged", into: last });
});

test("the API never serves a rights change recorded before the request, with no cycle run (A-H1)", async () => {
  const isbn = "9782070408504";
  const work = await createWork(db, admin, { title: "Les Misérables (A-H1)", form: "book" });
  const edition = await createEdition(db, admin, {
    workId: work,
    title: "Les Misérables, édition A-H1",
    language: "fre",
    identifiers: [{ type: "isbn13", value: isbn }],
  });
  await grant("work", work);
  await grant("edition", edition);
  await runSearchConsumerCycle(db);
  const server = createApiServer({ db, log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const served = async () => {
    const s = (await (await fetch(`${base}/search?q=${isbn}`)).json()) as { total_matches: number };
    const res = await fetch(`${base}/works/${work}`);
    const p = res.ok ? ((await res.json()) as { work: WorkPassport }).work : null;
    return { matches: s.total_matches, status: res.status, editions: p?.editions.map((e) => e.title) ?? [] };
  };
  try {
    assert.deepEqual(await served(), { matches: 1, status: 200, editions: ["Les Misérables, édition A-H1"] });
    // The edition is withdrawn: its title and ISBN are gone from the very next requests.
    await recordRightsDecision(db, admin, {
      object: { kind: "edition", id: edition },
      action: "index_metadata",
      decision: "denied",
      basis: "test: rights holder objection",
    });
    assert.deepEqual(await served(), { matches: 0, status: 200, editions: [] });
    // A grant that expires: it is gone once it has expired, with no event and no cycle run.
    const timed = await createWork(db, admin, { title: "Expiring grant (A-H1)" });
    await recordRightsDecision(db, admin, {
      object: { kind: "work", id: timed },
      action: "index_metadata",
      decision: "granted",
      basis: "test: grant for a short time",
      expiresAt: new Date(Date.now() + 1500),
    });
    assert.equal((await fetch(`${base}/works/${timed}`)).status, 200, "shown while granted");
    await new Promise((resolve) => setTimeout(resolve, 1700));
    assert.equal((await fetch(`${base}/works/${timed}`)).status, 404, "not shown once expired");
    // The whole work is withdrawn.
    await recordRightsDecision(db, admin, {
      object: { kind: "work", id: work },
      action: "index_metadata",
      decision: "denied",
      basis: "test: withdrawn",
    });
    assert.equal((await served()).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the consumer loop brings new works into search without a cycle run by hand (A-H1)", async () => {
  const loop = startSearchConsumerLoop(db, { intervalMs: 50 });
  try {
    const work = await createWork(db, admin, { title: "Quaestiones looped" });
    await grant("work", work);
    const deadline = Date.now() + 5000;
    let found = false;
    while (!found && Date.now() < deadline) {
      found = (await search(db, { q: "quaestiones looped" })).results.some((r) => r.work_id === work);
      if (!found) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(found, "the loop delivered the work's events");
  } finally {
    await loop.stop();
  }
});

test("a record the source withdrew is not reported as withheld by this library; a denied one is (re-audit N12)", async () => {
  const work = ids.principia ?? "";
  const before = await found(work);
  assert.equal(before.sources_withheld, false);
  // The source deleted one edition record (what the harvest records on a re-observation).
  const r = await db.query<{ id: string; state: string }>(
    `select sr.id::text, sr.state from source_record sr join edition e on e.id = sr.edition_id
      where e.work_id = $1 order by sr.id limit 1`,
    [work],
  );
  const withdrawn = r.rows[0]?.id ?? "";
  await db.query("update source_record set state = 'withdrawn' where id = $1", [withdrawn]);
  await writeSearchDocument(db, work);
  const after = await found(work);
  assert.equal(after.sources.length, before.sources.length - 1, "the withdrawn record is not listed");
  assert.equal(after.sources_withheld, false, "nothing is withheld by this library");
  // A record this library may not index is withheld.
  const other = await db.query<{ id: string }>(
    `select sr.id::text from source_record sr join edition e on e.id = sr.edition_id
      where e.work_id = $1 and sr.state <> 'withdrawn' order by sr.id limit 1`,
    [work],
  );
  await recordRightsDecision(db, admin, {
    object: { kind: "source_record", id: other.rows[0]?.id ?? "" },
    action: "index_metadata",
    decision: "denied",
    basis: "test: record withheld",
  });
  await runSearchConsumerCycle(db);
  assert.equal((await found(work)).sources_withheld, true);
  await db.query("update source_record set state = $2 where id = $1", [withdrawn, r.rows[0]?.state]);
});
