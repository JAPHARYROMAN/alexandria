// M01-T03 acceptance: constraint tests and the AX-024 Principia-shaped gate fixture.
// Fixture provenance: identifiers and edition facts below are RECORDED values from
// the live Open Library API on 2026-11-30 (verification/evidence/M00/stack-spike/run-output.txt):
// work OL104736W (Newton, "Philosophiae naturalis principia mathematica", first published 1687),
// editions OL13975175M [lat|1972], OL25646595M [eng|1850]. The translator name and the
// second source's record are SYNTHETIC structure for the test and are labelled as such.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { evaluateRights, recordRightsDecision } from "../../src/admission/rights.ts";
import { parseHistoricalDate } from "../../src/catalogue/historical-date.ts";
import { attachIdentifier, createEdition, createWork } from "../../src/catalogue/works.ts";
import { loadActor } from "../../src/identity/authz.ts";
import { freshDb, insertPrincipal, rejectsWithConstraint } from "../helpers.ts";

describe("canonical schema (M01-T03)", () => {
  test("rejects duplicate (source_id, external_id)", async () => {
    const db = await freshDb();
    await db.exec("insert into source(id, name) values ('openlibrary', 'Open Library')");
    const ins = () =>
      db.query(
        `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version)
         values ('openlibrary', 'OL104736W', 'work', now(), $1, 'test')`,
        ["a".repeat(64)],
      );
    await ins();
    await rejectsWithConstraint(ins(), "source_record_source_external_uq");
    await db.close();
  });

  test("rejects an orphan edition", async () => {
    const db = await freshDb();
    await rejectsWithConstraint(
      db.query("insert into edition(work_id, title) values (gen_random_uuid(), 'x')"),
      "edition_work_id_fkey",
    );
    await db.close();
  });

  test("rejects malformed artifact checksums and stored bytes without fixity", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ id: string }>(
      "insert into work(title, title_normalized) values ('w','w') returning id",
    );
    const wid = rows[0]?.id;
    await assert.rejects(
      db.query(
        `insert into artifact(work_id, representation, media_type, sha256, byte_size, storage_locator)
         values ($1, 'original', 'text/plain', 'not-a-hash', 10, 'obj://x')`,
        [wid],
      ),
      /artifact_sha256_check/,
    );
    await assert.rejects(
      db.query(
        `insert into artifact(work_id, representation, media_type, storage_locator)
         values ($1, 'original', 'text/plain', 'obj://x')`,
        [wid],
      ),
      /check constraint/,
      "stored bytes require sha256 and size",
    );
    await assert.rejects(
      db.query(
        `insert into artifact(work_id, representation, media_type, external_url)
         values ($1, 'derivative', 'text/plain', 'https://example.org/x')`,
        [wid],
      ),
      /check constraint/,
      "derivatives must reference their original",
    );
    await db.close();
  });

  test("rejects unknown identifier types and ISBNs attached to works", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ id: string }>(
      "insert into work(title, title_normalized) values ('w','w') returning id",
    );
    const wid = rows[0]?.id;
    await rejectsWithConstraint(
      db.query("insert into identifier(type, value, work_id) values ('ssn', '1', $1)", [wid]),
      "identifier_type_fkey",
    );
    await rejectsWithConstraint(
      db.query("insert into identifier(type, value, work_id) values ('isbn13', '9780306406157', $1)", [wid]),
      "must be attached to an edition",
    );
    await db.close();
  });

  test("worthiness, credibility and rights live in separate structures", async () => {
    const db = await freshDb();
    const cols = async (t: string) =>
      (
        await db.query<{ column_name: string }>(
          "select column_name from information_schema.columns where table_name = $1",
          [t],
        )
      ).rows.map((r) => r.column_name);
    const rights = await cols("rights_decision");
    const assess = await cols("work_assessment");
    for (const c of ["worthiness", "credibility", "dimension"])
      assert.ok(!rights.includes(c), `rights has ${c}`);
    for (const c of ["action", "decision", "basis", "license"])
      assert.ok(!assess.includes(c), `assessment has ${c}`);
    const { rows } = await db.query<{ code: string; dimension: string }>(
      "select code, dimension from epistemic_status where dimension = 'availability' order by code",
    );
    assert.deepEqual(
      rows.map((r) => r.code),
      ["forgotten", "lost"],
      "lost/forgotten are availability, not truth ratings (Doc I ch. 016)",
    );
    const domains = await db.query("select 1 from knowledge_domain");
    assert.equal(domains.rows.length, 16);
    await db.close();
  });

  test("AX-024 gate: work with Latin and English editions, a translation and two sources keeps per-representation rights", async () => {
    const db = await freshDb();
    const reviewerId = await insertPrincipal(db, ["contributor", "reviewer"], "rights reviewer");
    const reviewer = await loadActor(db, reviewerId);

    const workId = await createWork(db, reviewer, {
      title: "Philosophiae naturalis principia mathematica",
      form: "book",
      originalLanguage: "la",
      created: parseHistoricalDate("1687"),
      creators: [{ name: "Isaac Newton", kind: "person", identifiers: [] }],
      identifiers: [{ type: "olid_work", value: "OL104736W" }],
      domains: ["F.02"],
    });
    const latin = await createEdition(db, reviewer, {
      workId,
      title: "Philosophiae naturalis principia mathematica",
      language: "la",
      relationToOriginal: "facsimile",
      published: parseHistoricalDate("1972"),
      identifiers: [{ type: "olid_edition", value: "OL13975175M" }],
    });
    const english = await createEdition(db, reviewer, {
      workId,
      title: "The mathematical principles of natural philosophy",
      language: "en",
      relationToOriginal: "translation",
      translatedFromLanguage: "la",
      published: parseHistoricalDate("1850"),
      contributors: [{ name: "SYNTHETIC translator (fixture)", role: "translator" }],
      identifiers: [{ type: "olid_edition", value: "OL25646595M" }],
    });
    await db.exec(
      `insert into source(id, name) values ('openlibrary', 'Open Library'), ('synthetic-b', 'Synthetic source B')`,
    );
    for (const [src, ext, ed] of [
      ["openlibrary", "OL13975175M", latin],
      ["synthetic-b", "SYNTH-0001", english],
    ] as const) {
      await db.query(
        `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, work_id, edition_id)
         values ($1, $2, 'edition', now(), $3, 'fixture', $4, $5)`,
        [src, ext, "b".repeat(64), workId, ed],
      );
    }
    await recordRightsDecision(db, reviewer, {
      object: { kind: "edition", id: latin },
      action: "redistribute",
      decision: "granted",
      basis: "public_domain:US (fixture assertion)",
    });

    const editions = await db.query<{ id: string; language: string; relation_to_original: string }>(
      "select id, language, relation_to_original from edition where work_id = $1 order by language",
      [workId],
    );
    assert.equal(editions.rows.length, 2, "editions are not collapsed");
    const sources = await db.query("select distinct source_id from source_record where work_id = $1", [
      workId,
    ]);
    assert.equal(sources.rows.length, 2);
    assert.equal((await evaluateRights(db, { kind: "edition", id: latin }, "redistribute")).allowed, true);
    const translation = await evaluateRights(db, { kind: "edition", id: english }, "redistribute");
    assert.deepEqual(
      translation,
      { allowed: false, reason: "unknown_rights", decisionIds: [] },
      "a modern translation is not assumed public domain because the original is old",
    );
    const workLevel = await evaluateRights(db, { kind: "work", id: workId }, "redistribute");
    assert.equal(workLevel.allowed, false, "edition rights do not leak to the work");
    await db.close();
  });
  test("historical-date check: components and precision must agree with the interval (review L5)", async () => {
    const db = await freshDb();
    const bad: Array<[string, number, number, string]> = [
      ["day precision spanning two days", 18590101, 18590102, "day"],
      ["month 13", 18591301, 18591331, "range"],
      ["day 0", 18590100, 18590131, "range"],
      ["month precision across months", 18590101, 18590228, "month"],
      ["year precision across years", 18590101, 18601231, "year"],
    ];
    for (const [label, e, l, p] of bad) {
      await assert.rejects(
        db.query(
          `insert into work(title, title_normalized, created_earliest, created_latest, created_precision, created_circa)
           values ('t', 't', $1, $2, $3, false)`,
          [e, l, p],
        ),
        /check constraint/,
        label,
      );
    }
    // BCE keys (negative) with valid components are accepted: 300 BCE = astronomical -299.
    const bce = parseHistoricalDate("300 BCE");
    await db.query(
      `insert into work(title, title_normalized, created_earliest, created_latest, created_precision, created_circa)
       values ('t', 't', $1, $2, 'year', false)`,
      [bce.earliest, bce.latest],
    );
    await db.close();
  });

  test("attachIdentifier refuses an unknown target column (review L4)", async () => {
    const db = await freshDb();
    await assert.rejects(
      attachIdentifier(db, { "work_id) values (null); --": "x" } as never, {
        type: "doi",
        value: "10.1000/x",
      }),
      /identifier target/,
    );
    await db.close();
  });
});
