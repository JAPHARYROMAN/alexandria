// M03-T01 acceptance: derived search documents.
// - Drop and rebuild gives a document set identical to the incremental set (hash compare).
// - A rights revocation purges prohibited fields from search_document within one consumer cycle.
// Data: the RECORDED Open Library fixtures harvested through the real M02 harvest (approved
// envelope from the real registry file); catalogue changes made through the real APIs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { recordRightsDecision, revokeRightsDecision } from "../../src/admission/rights.ts";
import { mergeWorks, splitMerge } from "../../src/catalogue/identity-resolution.ts";
import { createWork } from "../../src/catalogue/works.ts";
import { type CohortDefinition, createCohort, runHarvest } from "../../src/discovery/harvest.ts";
import { disableSource } from "../../src/discovery/source-registry.ts";
import { ANONYMOUS, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database, Sql } from "../../src/platform/db.ts";
import {
  buildSearchDocument,
  languageConfig,
  rebuildSearchDocuments,
  runSearchConsumerCycle,
  type SearchDocument,
  searchDocumentSetHash,
} from "../../src/search/documents.ts";
import {
  approveOpenLibrary,
  openLibrarySource,
  recordedTransport,
} from "../discovery/fixtures/harvest-fixtures.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

const HARVESTER = systemActor("system:harvest");
const INDEXER = systemActor("system:search");
const SUBJECT_COHORT: CohortDefinition = {
  subjects: ["incunabula"],
  works: [],
  maxWorks: 3,
  maxEditionsPerWork: 2,
  maxRequests: 30,
};
const PRINCIPIA_COHORT: CohortDefinition = {
  subjects: [],
  works: ["OL104736W"],
  maxWorks: 1,
  maxEditionsPerWork: 200,
  maxRequests: 20,
};

async function setup(): Promise<{ db: Database; adminId: string }> {
  const db = await freshDb();
  const adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
  await approveOpenLibrary(db, adminId);
  return { db, adminId };
}

/** Harvests a cohort; with `cycleEvery`, a search consumer cycle runs after every n-th commit. */
async function harvest(db: Database, id: string, def: CohortDefinition, cycleEvery?: number) {
  const source = openLibrarySource(recordedTransport(db));
  await createCohort(db, HARVESTER, "open-library", id, def, source);
  let n = 0;
  return runHarvest(db, {
    source,
    cohortId: id,
    ...(cycleEvery
      ? {
          afterCommit: async () => {
            if (++n % cycleEvery === 0) await runSearchConsumerCycle(db);
          },
        }
      : {}),
  });
}

/** Every document: work, hash, version and the stored vector, in work order. */
async function documentSet(db: Sql) {
  return (
    await db.query<{
      work_id: string;
      doc_sha256: string;
      index_version: number;
      tsv: string;
      document: unknown;
      titles_normalized: string;
    }>(
      "select work_id::text, doc_sha256, index_version, tsv::text as tsv, document, titles_normalized from search_document order by work_id",
    )
  ).rows;
}

async function docOf(db: Sql, olid: string): Promise<SearchDocument | undefined> {
  const r = await db.query<{ document: SearchDocument }>(
    `select d.document from search_document d join identifier i on i.work_id = d.work_id
      where i.type = 'olid_work' and i.value = $1`,
    [olid],
  );
  return r.rows[0]?.document;
}

async function workIdOf(db: Sql, olid: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    "select work_id::text as id from identifier where type = 'olid_work' and value = $1",
    [olid],
  );
  const id = r.rows[0]?.id;
  if (!id) throw new Error(`no work for ${olid}`);
  return id;
}

/** Compares the incrementally maintained set with a full rebuild; returns the rebuilt set. */
async function assertRebuildEqualsIncremental(db: Database, adminId: string) {
  await runSearchConsumerCycle(db);
  const incremental = await documentSet(db);
  const incrementalHash = await searchDocumentSetHash(db);
  const rebuilt = await rebuildSearchDocuments(db, await loadActor(db, adminId));
  assert.deepEqual(await documentSet(db), incremental, "rebuilt documents differ from the incremental set");
  assert.deepEqual(rebuilt, incrementalHash);
  return incremental;
}

test("drop and rebuild gives the incremental document set, through a harvest, a merge, a split, rights changes and a disabled source", async () => {
  const { db, adminId } = await setup();
  const admin = await loadActor(db, adminId);
  try {
    // Harvest two cohorts with consumer cycles interleaved at different points of each run.
    await harvest(db, "principia", PRINCIPIA_COHORT, 7);
    await harvest(db, "incunabula", SUBJECT_COHORT, 3);
    const afterHarvest = await assertRebuildEqualsIncremental(db, adminId);
    const works = (await db.query<{ n: number }>("select count(*)::int as n from work")).rows[0]?.n;
    assert.equal(afterHarvest.length, works, "every harvested work has a document");
    assert.ok(afterHarvest.length >= 4);

    const principia = await docOf(db, "OL104736W");
    assert.ok(principia);
    assert.equal(principia.editions.length, 104, "all 104 recorded editions are indexed");
    assert.ok(principia.creators.some((c) => /Newton/.test(c.name)));
    assert.ok(principia.identifiers.some((i) => i.type === "isbn10" || i.type === "isbn13"));
    assert.ok(principia.sources.some((s) => s.sourceId === "open-library" && s.externalId === "OL104736W"));
    assert.equal(principia.accessStatus, "metadata_only");

    // A merge, then a split, each followed by a cycle at a different point.
    const [a, b] = (
      await db.query<{ id: string }>(
        "select w.id::text from work w where w.id <> $1 and lifecycle = 'active' order by w.title limit 2",
        [await workIdOf(db, "OL104736W")],
      )
    ).rows.map((r) => r.id);
    assert.ok(a && b);
    const mergeId = await mergeWorks(db, admin, a, b, "test merge");
    await runSearchConsumerCycle(db);
    assert.equal(
      (await db.query("select 1 from search_document where work_id = $1", [b])).rows.length,
      0,
      "a merged work has no document",
    );
    await splitMerge(db, admin, mergeId, "test split");
    // Checked here: a later event that touches every work (the disabled source) would hide a stale survivor.
    await assertRebuildEqualsIncremental(db, adminId);
    // Rights: a denial on one edition, a denial on a source record, then the source disabled.
    const edition = (
      await db.query<{ id: string }>(
        "select e.id::text from edition e join identifier i on i.edition_id = e.id where i.type like 'isbn%' order by i.value limit 1",
      )
    ).rows[0]?.id;
    assert.ok(edition);
    await recordRightsDecision(db, admin, {
      object: { kind: "edition", id: edition },
      action: "index_metadata",
      decision: "denied",
      basis: "test: edition withheld",
    });
    await runSearchConsumerCycle(db);
    const record = (
      await db.query<{ id: string }>(
        "select id::text from source_record where record_kind = 'work' order by external_id limit 1",
      )
    ).rows[0]?.id;
    assert.ok(record);
    await recordRightsDecision(db, admin, {
      object: { kind: "source_record", id: record },
      action: "index_metadata",
      decision: "denied",
      basis: "test: record withheld",
    });
    await disableSource(db, admin, "open-library", "test: kill switch");
    const final = await assertRebuildEqualsIncremental(db, adminId);
    // C-15 (registered acceptance): a source disabled after approval keeps its records searchable.
    assert.ok(final.length >= afterHarvest.length - 2);
  } finally {
    await db.close();
  }
});

test("a harvested record that links to an existing work updates that work's document in the next cycle", async () => {
  const { db, adminId } = await setup();
  const admin = await loadActor(db, adminId);
  try {
    // The work exists before the harvest (indexable by a reviewer grant), so the harvest's work
    // record resolves to it by identifier ("matched"): nothing is created, the record is linked.
    // With no editions admitted, only the harvest's own event announces that link.
    const w = await createWork(db, admin, {
      title: "Philosophiae naturalis principia mathematica",
      identifiers: [{ type: "olid_work", value: "OL104736W" }],
    });
    await recordRightsDecision(db, admin, {
      object: { kind: "work", id: w },
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
    await runSearchConsumerCycle(db);
    assert.deepEqual((await docOf(db, "OL104736W"))?.sources, []);

    const source = openLibrarySource(recordedTransport(db));
    const def: CohortDefinition = { ...PRINCIPIA_COHORT, maxEditionsPerWork: 0 };
    await createCohort(db, HARVESTER, "open-library", "principia-matched", def, source);
    let commits = 0;
    const stale: number[] = [];
    await runHarvest(db, {
      source,
      cohortId: "principia-matched",
      afterCommit: async () => {
        commits++;
        await runSearchConsumerCycle(db);
        const stored = (
          await db.query<{ sha: string }>(
            "select doc_sha256 as sha from search_document where work_id = $1",
            [w],
          )
        ).rows[0]?.sha;
        if (stored !== (await buildSearchDocument(db, w))?.sha256) stale.push(commits);
      },
    });
    const linked = await db.query(
      "select 1 from source_record where work_id = $1 and external_id = 'OL104736W'",
      [w],
    );
    assert.equal(linked.rows.length, 1, "the work record was linked to the existing work, not a new one");
    assert.equal((await db.query("select 1 from work")).rows.length, 1, "no work was created");
    assert.deepEqual(stale, [], `the document was stale after commits ${stale.join(", ")}`);
    assert.ok((await docOf(db, "OL104736W"))?.sources.some((s) => s.externalId === "OL104736W"));
  } finally {
    await db.close();
  }
});

test("a rights revocation purges what it no longer permits within one consumer cycle", async () => {
  const { db, adminId } = await setup();
  const admin = await loadActor(db, adminId);
  try {
    await harvest(db, "principia", PRINCIPIA_COHORT);
    // The time pass's watermark is put an hour ahead of every decision this test makes, as when a
    // decision's transaction began before a cycle and committed after it: only events deliver them.
    await runSearchConsumerCycle(db, { now: new Date(Date.now() + 3_600_000) });
    const before = await docOf(db, "OL104736W");
    assert.ok(before);

    // An edition denied: its title, identifiers and record leave the work's document in one cycle.
    const e = (
      await db.query<{ id: string; value: string; olid: string }>(
        `select e.id::text, i.value, o.value as olid from edition e
           join identifier i on i.edition_id = e.id and i.type = 'isbn10'
           join identifier o on o.edition_id = e.id and o.type = 'olid_edition'
          -- an ISBN no other edition carries (records share ISBNs; a shared one stays while another edition is indexable)
          where not exists (select 1 from identifier i2 where i2.type = i.type and i2.value = i.value and i2.edition_id <> e.id)
          order by o.value limit 1`,
      )
    ).rows[0];
    assert.ok(e);
    assert.ok(before.identifiers.some((i) => i.value === e.value));
    const denial = await recordRightsDecision(db, admin, {
      object: { kind: "edition", id: e.id },
      action: "index_metadata",
      decision: "denied",
      basis: "test: rights holder objection",
    });
    const cycle = await runSearchConsumerCycle(db);
    assert.equal(cycle.events, 1);
    const after = await docOf(db, "OL104736W");
    assert.ok(after);
    assert.equal(after.editions.length, before.editions.length - 1);
    assert.ok(!after.identifiers.some((i) => i.value === e.value), "the denied edition's ISBN is purged");
    assert.ok(!after.sources.some((s) => s.externalId === e.olid), "the denied edition's record is purged");
    const stored = (
      await db.query<{ ids: string[] }>("select identifiers as ids from search_document where work_id = $1", [
        await workIdOf(db, "OL104736W"),
      ])
    ).rows[0];
    assert.ok(
      stored && !stored.ids.some((x) => x.endsWith(`:${e.value}`)),
      "purged from the identifier column",
    );

    // Revoking the denial restores the edition in one cycle.
    await revokeRightsDecision(db, admin, denial, "test: objection withdrawn");
    await runSearchConsumerCycle(db);
    assert.equal((await docOf(db, "OL104736W"))?.editions.length, before.editions.length);

    // A record denied while the edition it describes stays permitted (by a reviewer grant): the
    // record leaves the document, the edition and its fields stay.
    await recordRightsDecision(db, admin, {
      object: { kind: "edition", id: e.id },
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
    const edRecord = (
      await db.query<{ id: string }>(
        "select id::text from source_record where edition_id = $1 and external_id = $2",
        [e.id, e.olid],
      )
    ).rows[0]?.id;
    assert.ok(edRecord);
    await recordRightsDecision(db, admin, {
      object: { kind: "source_record", id: edRecord },
      action: "index_metadata",
      decision: "denied",
      basis: "test: record withheld",
    });
    await runSearchConsumerCycle(db);
    const granted = await docOf(db, "OL104736W");
    assert.ok(granted);
    assert.equal(granted.editions.length, before.editions.length, "the granted edition stays");
    assert.ok(
      granted.identifiers.some((i) => i.value === e.value),
      "its ISBN stays",
    );
    assert.ok(!granted.sources.some((s) => s.externalId === e.olid), "the denied record is purged");

    // A work indexable only by a grant: revoking the grant removes its document in one cycle.
    const w = await createWork(db, admin, { title: "A work with no source record" });
    await runSearchConsumerCycle(db);
    assert.equal(await buildSearchDocument(db, w), null, "no rights: no document");
    const grant = await recordRightsDecision(db, admin, {
      object: { kind: "work", id: w },
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
    await runSearchConsumerCycle(db);
    assert.equal((await db.query("select 1 from search_document where work_id = $1", [w])).rows.length, 1);
    await revokeRightsDecision(db, admin, grant, "test: grant revoked");
    await runSearchConsumerCycle(db);
    assert.equal(
      (await db.query("select 1 from search_document where work_id = $1", [w])).rows.length,
      0,
      "the revoked grant's document is purged",
    );

    // A denial on the work's only work record: the work is no longer indexable at all.
    const rec = (
      await db.query<{ id: string }>(
        "select id::text from source_record where record_kind = 'work' and external_id = 'OL104736W'",
      )
    ).rows[0]?.id;
    assert.ok(rec);
    await recordRightsDecision(db, admin, {
      object: { kind: "source_record", id: rec },
      action: "index_metadata",
      decision: "denied",
      basis: "test: record withheld",
    });
    await runSearchConsumerCycle(db);
    assert.equal(await docOf(db, "OL104736W"), undefined);
  } finally {
    await db.close();
  }
});

test("a grant that expires is purged by the next cycle, without any event", async () => {
  const { db, adminId } = await setup();
  const admin = await loadActor(db, adminId);
  try {
    const w = await createWork(db, admin, { title: "An expiring grant" });
    await recordRightsDecision(db, admin, {
      object: { kind: "work", id: w },
      action: "index_metadata",
      decision: "granted",
      basis: "test: time-limited grant",
      expiresAt: new Date(Date.now() + 1500),
    });
    await runSearchConsumerCycle(db);
    assert.equal((await db.query("select 1 from search_document where work_id = $1", [w])).rows.length, 1);
    await sleep(1700);
    const cycle = await runSearchConsumerCycle(db);
    assert.equal(cycle.events, 0, "no event announced the expiry");
    assert.equal(cycle.expiryWorks, 1);
    assert.equal((await db.query("select 1 from search_document where work_id = $1", [w])).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("text is tokenized without stemming and, per edition language, with it", async () => {
  const { db } = await setup();
  try {
    await harvest(db, "principia", PRINCIPIA_COHORT);
    await runSearchConsumerCycle(db);
    const doc = await docOf(db, "OL104736W");
    assert.ok(doc);
    assert.ok(doc.languages.includes("eng"));
    const id = await workIdOf(db, "OL104736W");
    const hit = async (cfg: string, q: string) =>
      (
        await db.query<{ hit: boolean }>(
          "select tsv @@ plainto_tsquery($2::regconfig, $3) as hit from search_document where work_id = $1",
          [id, cfg, q],
        )
      ).rows[0]?.hit;
    // An exact title word, unstemmed.
    assert.equal(await hit("simple", "principia"), true);
    // An English inflection of a title word matches through the English stem only.
    const english = doc.editions.find((e) => e.language === "eng" && /principles/i.test(e.title));
    assert.ok(english, "an English edition titled with 'principles'");
    assert.equal(await hit("english", "principle"), true);
    assert.equal(await hit("simple", "principle"), false, "the unstemmed form alone does not match");
    assert.equal(languageConfig("fre"), "french");
    assert.equal(languageConfig("xx"), null);
  } finally {
    await db.close();
  }
});

test("a full rebuild needs search.rebuild and is recorded", async () => {
  const { db, adminId } = await setup();
  try {
    await assert.rejects(rebuildSearchDocuments(db, ANONYMOUS), AuthorizationError);
    const contributorId = await insertPrincipal(db, ["contributor"], "contributor (test)");
    await assert.rejects(rebuildSearchDocuments(db, await loadActor(db, contributorId)), AuthorizationError);
    const set = await rebuildSearchDocuments(db, INDEXER);
    const builds = (
      await db.query<{ documents: number; set_sha256: string; ordered: boolean }>(
        "select *, finished_at > started_at as ordered from search_index_build",
      )
    ).rows;
    assert.equal(builds.length, 1);
    assert.equal(builds[0]?.set_sha256, set.sha256);
    assert.equal(builds[0]?.ordered, true, "the build records when it finished, after it started");
    const audit = await db.query("select 1 from audit_event where action = 'search.rebuild'");
    assert.equal(audit.rows.length, 1);
    await rebuildSearchDocuments(db, await loadActor(db, adminId));
  } finally {
    await db.close();
  }
});
