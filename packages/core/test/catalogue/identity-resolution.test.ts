// M01-T05 acceptance: deduplication benchmark + reversible merge/split.
// FIXTURE PROVENANCE: SYNTHETIC. Titles and authors mirror public bibliographic
// facts (Darwin, "On the Origin of Species", 1859 and 1872 editions; German
// translation), but every identifier below (OL9000xx*, ISBNs built by isbn13())
// is fabricated for the test and must never be presented as a real record.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseHistoricalDate } from "../../src/catalogue/historical-date.ts";
import {
  CANDIDATE_THRESHOLD,
  MergeConflictError,
  mergeWorks,
  type Observation,
  proposeMergeCandidate,
  resolveWork,
  splitMerge,
} from "../../src/catalogue/identity-resolution.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { AuthorizationError, loadActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

function isbn13(core12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core12[i]) * (i % 2 === 0 ? 1 : 3);
  return core12 + String((10 - (sum % 10)) % 10);
}
const ISBN_1859 = isbn13("978000000001");
const ISBN_DE = isbn13("978000000002");
const ISBN_SHARED_BAD = isbn13("978000000003");
const SHA_SCAN = "d".repeat(64);

async function seed(db: Database) {
  const reviewer = await loadActor(db, await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"));
  const origin = await createWork(db, reviewer, {
    title: "On the Origin of Species",
    form: "book",
    originalLanguage: "en",
    created: parseHistoricalDate("1859"),
    creators: [{ name: "Charles Darwin", kind: "person" }],
    identifiers: [{ type: "olid_work", value: "OL900001W" }],
  });
  const e1859 = await createEdition(db, reviewer, {
    workId: origin,
    title: "On the Origin of Species",
    language: "en",
    relationToOriginal: "original",
    published: parseHistoricalDate("1859"),
    identifiers: [{ type: "isbn13", value: ISBN_1859 }],
  });
  await createEdition(db, reviewer, {
    workId: origin,
    title: "The Origin of Species, 6th edition",
    language: "en",
    relationToOriginal: "revision",
    published: parseHistoricalDate("1872"),
    identifiers: [{ type: "olid_edition", value: "OL900011M" }],
  });
  await createEdition(db, reviewer, {
    workId: origin,
    title: "Über die Entstehung der Arten",
    language: "de",
    relationToOriginal: "translation",
    translatedFromLanguage: "en",
    identifiers: [{ type: "isbn13", value: ISBN_DE }],
  });
  await db.query(
    `insert into artifact(edition_id, representation, media_type, sha256, byte_size, storage_locator)
     values ($1, 'original', 'application/pdf', $2, 1000, 'fixture://scan')`,
    [e1859, SHA_SCAN],
  );
  const principlesA = await createWork(db, reviewer, {
    title: "Principles",
    created: parseHistoricalDate("1990"),
    creators: [{ name: "John Smith", kind: "person" }],
  });
  const principlesB = await createWork(db, reviewer, {
    title: "Principles",
    created: parseHistoricalDate("2005"),
    creators: [{ name: "Jane Doe", kind: "person" }],
  });
  const essays = await createWork(db, reviewer, {
    title: "Collected Essays",
    created: parseHistoricalDate("1920"),
    creators: [{ name: "John Smith", kind: "person" }],
  });
  // Dirty source data: one ISBN asserted on editions of two unrelated works.
  for (const w of [principlesA, principlesB]) {
    await createEdition(db, reviewer, {
      workId: w,
      title: "Principles",
      identifiers: [{ type: "isbn13", value: ISBN_SHARED_BAD }],
    });
  }
  return { reviewer, origin, principlesA, principlesB, essays };
}

describe("identity resolution (M01-T05)", () => {
  test("dedup benchmark: 0 false merges, 100% of exact-identifier duplicates linked", async () => {
    const db = await freshDb();
    const s = await seed(db);
    const workCountBefore = (await db.query("select 1 from work where lifecycle = 'active'")).rows.length;

    const exact: Array<[string, Observation]> = [
      [
        "same edition via ISBN (other source)",
        {
          title: "Origin of species",
          creators: ["Darwin"],
          identifiers: [{ type: "isbn13", value: ISBN_1859 }],
        },
      ],
      [
        "variant edition via edition OLID",
        {
          title: "Origin of Species (6th ed.)",
          creators: [],
          identifiers: [{ type: "olid_edition", value: "OL900011M" }],
        },
      ],
      [
        "translation via its own ISBN",
        {
          title: "Über die Entstehung der Arten",
          creators: ["Darwin, Charles"],
          identifiers: [{ type: "isbn13", value: ISBN_DE }],
        },
      ],
    ];
    let linked = 0;
    for (const [label, obs] of exact) {
      const r = await resolveWork(db, obs);
      assert.equal(r.outcome, "matched", label);
      if (r.outcome === "matched") {
        assert.equal(r.workId, s.origin, label);
        linked++;
      }
    }

    const bytes = await resolveWork(db, {
      title: "scan.pdf",
      creators: [],
      identifiers: [],
      contentSha256: SHA_SCAN,
    });
    assert.equal(bytes.outcome, "unmatched", "identical bytes never auto-link");
    assert.equal(bytes.outcome === "unmatched" && bytes.candidates[0]?.evidence.identicalBytes, true);

    const noIds = await resolveWork(db, {
      title: "On the origin of species",
      creators: ["Darwin, Charles"],
      year: 1859,
      identifiers: [],
    });
    assert.equal(noIds.outcome, "unmatched", "similarity alone never auto-links");
    assert.equal(noIds.outcome === "unmatched" && noIds.candidates[0]?.workId, s.origin);

    const sameTitle = await resolveWork(db, {
      title: "Principles",
      creators: ["Jane Doe"],
      year: 2005,
      identifiers: [],
    });
    assert.ok(sameTitle.outcome === "unmatched");
    assert.deepEqual(
      sameTitle.candidates.map((c) => c.workId),
      [s.principlesB],
      "unrelated same-title work is not a candidate",
    );

    const ambiguous = await resolveWork(db, {
      title: "Collected Essays",
      creators: ["John Smith"],
      year: 1850,
      identifiers: [],
    });
    assert.equal(ambiguous.outcome, "unmatched", "same-name author: at most a review candidate");

    const conflict = await resolveWork(db, {
      title: "Principles",
      creators: [],
      identifiers: [{ type: "isbn13", value: ISBN_SHARED_BAD }],
    });
    assert.equal(conflict.outcome, "conflict", "identifier on two works is a conflict, not a link");

    const invalid = await resolveWork(db, {
      title: "x",
      creators: [],
      identifiers: [{ type: "isbn13", value: "9780000000000" }],
    });
    assert.equal(invalid.outcome, "unmatched", "invalid identifiers are evidence of nothing");

    const merges = (await db.query("select 1 from work_merge")).rows.length;
    const workCountAfter = (await db.query("select 1 from work where lifecycle = 'active'")).rows.length;
    assert.equal(merges, 0, "false merges = 0 (no merge happens without review)");
    assert.equal(workCountAfter, workCountBefore);
    assert.equal(linked / exact.length, 1, "exact-identifier duplicates linked = 100%");
    assert.ok(CANDIDATE_THRESHOLD >= 0.75);
    await db.close();
  });

  async function snapshot(db: Database) {
    const q = async (sql: string) => (await db.query(sql)).rows;
    return {
      work: await q("select id, title, lifecycle, merged_into from work order by id"),
      edition: await q("select id, work_id from edition order by id"),
      identifier: await q("select id::int, type, value, work_id, edition_id from identifier order by id"),
      source_record: await q("select id, work_id, edition_id from source_record order by id"),
      work_agent: await q("select work_id, agent_id, role from work_agent order by work_id, agent_id, role"),
      work_domain: await q("select work_id, domain_code from work_domain order by work_id, domain_code"),
      artifact: await q("select id, work_id, edition_id from artifact order by id"),
    };
  }

  test("merge then split restores every row exactly; both are audited", async () => {
    const db = await freshDb();
    const s = await seed(db);
    const dup = await createWork(db, s.reviewer, {
      title: "Origin of Species",
      creators: [{ name: "C. Darwin", kind: "person" }],
      identifiers: [{ type: "olid_work", value: "OL900099W" }],
      domains: ["F.03"],
    });
    await createEdition(db, s.reviewer, { workId: dup, title: "Origin of Species (reprint)" });
    await db.exec("insert into source(id, name) values ('synthetic-c', 'Synthetic C')");
    await db.query(
      `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, work_id)
       values ('synthetic-c', 'C-1', 'work', now(), $1, 'fixture', $2)`,
      ["e".repeat(64), dup],
    );
    await db.query(
      "insert into artifact(work_id, representation, media_type, external_url) values ($1, 'original', 'text/html', 'https://example.org/c1')",
      [dup],
    );
    const cand = await proposeMergeCandidate(db, s.origin, dup, 0.8, { reason: "fixture" });

    const before = await snapshot(db);
    const mergeId = await mergeWorks(db, s.reviewer, s.origin, dup, "same work, reprint record", cand);
    const merged = await snapshot(db);
    assert.notDeepEqual(merged, before);
    assert.deepEqual(
      (await db.query("select lifecycle, merged_into from work where id = $1", [dup])).rows[0],
      { lifecycle: "merged", merged_into: s.origin },
      "merged work keeps its row and old ID",
    );
    // Old identifiers now resolve to the survivor.
    const r = await resolveWork(db, {
      title: "x",
      creators: [],
      identifiers: [{ type: "olid_work", value: "OL900099W" }],
    });
    assert.deepEqual(r.outcome === "matched" && r.workId, s.origin);

    await splitMerge(db, s.reviewer, mergeId, "editorial review: separate record");
    assert.deepEqual(await snapshot(db), before, "row-level diff after split is empty");
    const audits = await db.query<{ action: string }>(
      "select action from audit_event where action like 'identity.%' order by id",
    );
    assert.deepEqual(
      audits.rows.map((a) => a.action),
      ["identity.merge", "identity.split"],
    );
    await assert.rejects(splitMerge(db, s.reviewer, mergeId, "again"), MergeConflictError);
    await db.close();
  });

  test("contributors cannot merge; merging into self or a merged work is refused", async () => {
    const db = await freshDb();
    const s = await seed(db);
    const contributor = await loadActor(db, await insertPrincipal(db, ["contributor"], "c"));
    await assert.rejects(mergeWorks(db, contributor, s.origin, s.essays, "nope"), AuthorizationError);
    await assert.rejects(mergeWorks(db, s.reviewer, s.origin, s.origin, "self"), MergeConflictError);
    await mergeWorks(db, s.reviewer, s.principlesA, s.principlesB, "test merge");
    await assert.rejects(
      mergeWorks(db, s.reviewer, s.essays, s.principlesB, "already merged"),
      MergeConflictError,
    );
    await db.close();
  });
});
