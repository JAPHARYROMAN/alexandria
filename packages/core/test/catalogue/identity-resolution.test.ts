// M01-T05 acceptance: deduplication benchmark + reversible merge/split.
// FIXTURE PROVENANCE: SYNTHETIC. Titles and authors mirror public bibliographic
// facts (Darwin, "On the Origin of Species", 1859 and 1872 editions; German
// translation), but every identifier below (OL9000xx*, ISBNs built by isbn13())
// is fabricated for the test and must never be presented as a real record.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { evaluateRights, recordRightsDecision, revokeRightsDecision } from "../../src/admission/rights.ts";
import { parseHistoricalDate } from "../../src/catalogue/historical-date.ts";
import {
  CANDIDATE_THRESHOLD,
  MergeConflictError,
  mergeWorks,
  type Observation,
  proposeMergeCandidate,
  rejectMergeCandidate,
  resolveWork,
  splitMerge,
} from "../../src/catalogue/identity-resolution.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { ANONYMOUS, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

async function agentOf(db: Database, workId: string): Promise<string> {
  const { rows } = await db.query<{ agent_id: string }>(
    "select agent_id from work_agent where work_id = $1 limit 1",
    [workId],
  );
  const id = rows[0]?.agent_id;
  if (!id) throw new Error("fixture work has no agent");
  return id;
}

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
    // Since M04-T02 (migration 0012) stored bytes need their acquisition record.
    `insert into artifact(edition_id, representation, media_type, sha256, byte_size, storage_locator,
       acquisition_method, acquired_at, acquisition_rights)
     values ($1, 'original', 'application/pdf', $2, 1000, 'fixture://scan', 'import', now(), '{"fixture": true}')`,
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
      edition_agent: await q("select edition_id, agent_id, role from edition_agent order by 1, 2, 3"),
      rights_decision: await q(
        "select id, work_id, edition_id, action, decision, revoked_at from rights_decision order by id",
      ),
      work_assessment: await q("select id, work_id, dimension, value from work_assessment order by id"),
      merge_candidate: await q(
        "select id, work_a, work_b, status, reviewed_by, reviewed_at from merge_candidate order by id",
      ),
    };
  }

  test("shared work identifiers and authors: merge succeeds, split restores exactly (review H1)", async () => {
    const db = await freshDb();
    const s = await seed(db);
    // Two records of the same work, both asserting the same Wikidata item and the same author.
    const dup = await createWork(db, s.reviewer, {
      title: "Origin of Species",
      creators: [{ id: await agentOf(db, s.origin), kind: "person" }],
      identifiers: [
        { type: "wikidata", value: "Q900001" },
        { type: "olid_work", value: "OL900098W" },
      ],
    });
    await db.query("insert into identifier(type, value, work_id) values ('wikidata', 'Q900001', $1)", [
      s.origin,
    ]);
    const conflict = await resolveWork(db, {
      title: "x",
      creators: [],
      identifiers: [{ type: "wikidata", value: "Q900001" }],
    });
    assert.equal(conflict.outcome, "conflict", "the documented review case");
    const before = await snapshot(db);
    const mergeId = await mergeWorks(db, s.reviewer, s.origin, dup, "same work");
    for (const value of ["Q900001", "OL900098W"]) {
      const r = await resolveWork(db, {
        title: "x",
        creators: [],
        identifiers: [{ type: value.startsWith("Q") ? "wikidata" : "olid_work", value }],
      });
      assert.deepEqual(r.outcome === "matched" && r.workId, s.origin, value);
    }
    await splitMerge(db, s.reviewer, mergeId, "undo");
    assert.deepEqual(await snapshot(db), before);
    await db.close();
  });

  test("a merge that would drop an active rights denial is refused (review H2)", async () => {
    const db = await freshDb();
    const s = await seed(db);
    const dup = await createWork(db, s.reviewer, { title: "Origin of Species (record B)" });
    await recordRightsDecision(db, s.reviewer, {
      object: { kind: "work", id: s.origin },
      action: "redistribute",
      decision: "granted",
      basis: "public domain",
    });
    const takedown = await recordRightsDecision(db, s.reviewer, {
      object: { kind: "work", id: dup },
      action: "redistribute",
      decision: "denied",
      basis: "takedown",
    });
    await assert.rejects(mergeWorks(db, s.reviewer, s.origin, dup, "dup"), /active rights denial/);
    assert.equal(
      (await evaluateRights(db, { kind: "work", id: dup }, "redistribute")).allowed,
      false,
      "denial still in force on its work",
    );
    await revokeRightsDecision(db, s.reviewer, takedown, "re-decided on survivor");
    await mergeWorks(db, s.reviewer, s.origin, dup, "dup, rights re-decided");
    await db.close();
  });

  test("splits are last-in-first-out per survivor (review M5)", async () => {
    const db = await freshDb();
    const s = await seed(db);
    const author = [{ name: "Author X", kind: "person" as const }];
    const a = await createWork(db, s.reviewer, { title: "A", creators: author });
    const b = await createWork(db, s.reviewer, { title: "B" });
    const c = await createWork(db, s.reviewer, { title: "C", creators: author });
    const before = await snapshot(db);
    const m1 = await mergeWorks(db, s.reviewer, b, a, "a is b");
    const m2 = await mergeWorks(db, s.reviewer, b, c, "c is b");
    await assert.rejects(splitMerge(db, s.reviewer, m1, "out of order"), /reverse later merge/);
    await splitMerge(db, s.reviewer, m2, "undo c");
    await splitMerge(db, s.reviewer, m1, "undo a");
    assert.deepEqual(await snapshot(db), before);
    await db.close();
  });

  test("candidates: proposals are authorized and audited; merge validates the pair; split reopens it (review M6, M7)", async () => {
    const db = await freshDb();
    const s = await seed(db);
    await assert.rejects(
      proposeMergeCandidate(db, ANONYMOUS, s.principlesA, s.principlesB, 0.8, {}),
      AuthorizationError,
    );
    const system = systemActor("system:resolver");
    const pq = await proposeMergeCandidate(db, system, s.principlesA, s.principlesB, 0.8, { title: 1 });
    const oe = await proposeMergeCandidate(db, system, s.origin, s.essays, 0.76, { title: 0.5 });
    const audits = await db.query("select 1 from audit_event where action = 'identity.propose_candidate'");
    assert.equal(audits.rows.length, 2);
    await assert.rejects(
      mergeWorks(db, s.reviewer, s.origin, s.essays, "wrong candidate", pq),
      /not about these two works/,
    );
    const contributor = await loadActor(db, await insertPrincipal(db, ["contributor"], "c2"));
    await assert.rejects(rejectMergeCandidate(db, contributor, pq, "no"), AuthorizationError);
    await rejectMergeCandidate(db, s.reviewer, pq, "different authors and dates");
    await assert.rejects(
      mergeWorks(db, s.reviewer, s.principlesA, s.principlesB, "rejected pair", pq),
      /is rejected/,
    );
    const mergeId = await mergeWorks(db, s.reviewer, s.origin, s.essays, "fixture", oe);
    await splitMerge(db, s.reviewer, mergeId, "undo");
    const { rows } = await db.query<{ status: string }>("select status from merge_candidate where id = $1", [
      oe,
    ]);
    assert.equal(rows[0]?.status, "open", "split reopens the candidate for review");
    await db.close();
  });

  test("identifiers of a withdrawn work never match (review M8)", async () => {
    const db = await freshDb();
    const s = await seed(db);
    await db.query("update work set lifecycle = 'withdrawn' where id = $1", [s.origin]);
    const r = await resolveWork(db, {
      title: "x",
      creators: [],
      identifiers: [{ type: "olid_work", value: "OL900001W" }],
    });
    assert.deepEqual(r, { outcome: "unmatched", candidates: [] });
    await db.close();
  });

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
    const cand = await proposeMergeCandidate(db, s.reviewer, s.origin, dup, 0.8, { reason: "fixture" });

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
      ["identity.propose_candidate", "identity.merge", "identity.split"],
    );
    await assert.rejects(splitMerge(db, s.reviewer, mergeId, "again"), MergeConflictError);
    await db.close();
  });

  test("the similarity pool keeps the most similar works when more than 50 share the longest word (M02-T06)", async () => {
    const db = await freshDb();
    try {
      const reviewer = await loadActor(
        db,
        await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"),
      );
      // Found by the M02-T06 live run: real Open Library titles, one candidate pair (score 0.758).
      const target = await createWork(db, reviewer, {
        title: "Sexual Culture in the Literature of Medieval Britain",
        creators: [{ name: "Amanda Hopkins", kind: "person" }],
      });
      // 2,000 SYNTHETIC works that contain the longest word ("literature") and nothing else in common.
      await db.query(
        "insert into work(title, title_normalized) select 'Literature ' || g, 'literature ' || g from generate_series(1, 2000) g",
      );
      const r = await resolveWork(db, {
        title: "The erotic in the literature of medieval Britain",
        creators: ["Amanda Hopkins"],
        identifiers: [],
      });
      assert.equal(r.outcome, "unmatched");
      const ids = r.outcome === "unmatched" ? r.candidates.map((c) => c.workId) : [];
      assert.deepEqual(ids, [target], "the similar work is scored, not cut from an unordered pool");
    } finally {
      await db.close();
    }
  });

  test("decoys that share more words, or sort first, never push a candidate out of the pool (M02 review B-M2)", async () => {
    for (const [label, decoys] of [
      // 60 longer titles containing all five observation words (title similarity 5/7).
      [
        "share every word",
        "'The literature of medieval Britain volume ' || g, 'the literature of medieval britain volume ' || g",
      ],
      // 60 titles sharing four words whose titles sort before the target's.
      ["sort first", "'Aa literature of medieval Britain ' || g, 'aa literature of medieval britain ' || g"],
    ] as const) {
      const db = await freshDb();
      try {
        const reviewer = await loadActor(
          db,
          await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"),
        );
        const target = await createWork(db, reviewer, {
          title: "Literature of Medieval Britain",
          creators: [{ name: "Amanda Hopkins", kind: "person" }],
        });
        await db.query(
          `insert into work(title, title_normalized) select ${decoys} from generate_series(1, 60) g`,
        );
        const r = await resolveWork(db, {
          title: "The literature of medieval Britain",
          creators: ["Amanda Hopkins"],
          identifiers: [],
        });
        assert.equal(r.outcome, "unmatched", label);
        const got = r.outcome === "unmatched" ? r.candidates.map((c) => [c.workId, c.score]) : [];
        assert.deepEqual(got, [[target, 0.825]], label);
      } finally {
        await db.close();
      }
    }
  });

  test("more decoys than the pool cap never push a candidate out (M02 review re-audit, B-M2)", async () => {
    // 1,100 decoys each time, more than POOL_CAP (1,000), all created before the target.
    for (const c of [
      {
        label: "same title, other creator",
        title: "'Poems', 'poems'",
        decoyCreator: ["Other Person", "other person"],
        target: { title: "Poems", creator: "Emily Dickinson" },
        obs: { title: "Poems", creator: "Emily Dickinson" },
        score: 0.925,
      },
      {
        // Same creator, title similarity 4/7, sorting before the target: only the ranking keeps it.
        label: "same creator, less similar titles that sort first",
        title: "'Aa literature of medieval Britain ' || g, 'aa literature of medieval britain ' || g",
        decoyCreator: ["Amanda Hopkins", "amanda hopkins"],
        target: { title: "Literature of Medieval Britain", creator: "Amanda Hopkins" },
        obs: { title: "The literature of medieval Britain", creator: "Amanda Hopkins" },
        score: 0.825,
      },
    ]) {
      const db = await freshDb();
      try {
        const reviewer = await loadActor(
          db,
          await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"),
        );
        await db.query(
          `with a as (insert into agent(kind, display_name, name_normalized) values ('person', $1, $2) returning id),
                w as (insert into work(title, title_normalized, created_at)
                      select ${c.title}, now() - interval '1 day' from generate_series(1, 1100) g returning id)
           insert into work_agent(work_id, agent_id, role) select w.id, a.id, 'author' from w, a`,
          c.decoyCreator,
        );
        const target = await createWork(db, reviewer, {
          title: c.target.title,
          creators: [{ name: c.target.creator, kind: "person" }],
        });
        const r = await resolveWork(db, { title: c.obs.title, creators: [c.obs.creator], identifiers: [] });
        assert.equal(r.outcome, "unmatched", c.label);
        const got = r.outcome === "unmatched" ? r.candidates.map((x) => [x.workId, x.score]) : [];
        assert.deepEqual(got, [[target, c.score]], c.label);
      } finally {
        await db.close();
      }
    }
  });

  test("an observation without creators has no similarity candidates (none could reach the threshold)", async () => {
    const db = await freshDb();
    try {
      const reviewer = await loadActor(
        db,
        await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"),
      );
      await createWork(db, reviewer, {
        title: "Poems",
        creators: [{ name: "Emily Dickinson", kind: "person" }],
      });
      // Best possible without creator evidence: 0.5·1 + 0.35·0 + 0.15·1 = 0.65 < 0.75.
      const r = await resolveWork(db, { title: "Poems", creators: [], identifiers: [] });
      assert.deepEqual(r, { outcome: "unmatched", candidates: [] });
    } finally {
      await db.close();
    }
  });

  test("a work at exactly the least title similarity that can reach the threshold is scored (M02 review B-M2)", async () => {
    const db = await freshDb();
    try {
      const reviewer = await loadActor(
        db,
        await insertPrincipal(db, ["contributor", "reviewer"], "reviewer"),
      );
      // Title similarity 4/8 = 0.5; creators 1; same year: 0.25 + 0.35 + 0.15 = 0.75, the threshold.
      const target = await createWork(db, reviewer, {
        title: "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta",
        creators: [{ name: "Ada Lovelace", kind: "person" }],
        created: parseHistoricalDate("1843"),
      });
      const r = await resolveWork(db, {
        title: "Alpha Beta Gamma Delta",
        creators: ["Ada Lovelace"],
        year: 1843,
        identifiers: [],
      });
      const got = r.outcome === "unmatched" ? r.candidates.map((c) => [c.workId, c.score]) : [];
      assert.deepEqual(got, [[target, 0.75]]);
    } finally {
      await db.close();
    }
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
