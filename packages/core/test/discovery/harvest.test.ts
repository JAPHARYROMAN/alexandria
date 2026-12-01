// M02-T05 acceptance: bounded harvest on RECORDED Open Library fixtures.
//   - Crash test: kill after each state transition and replay → 0 duplicate source_records,
//     the cursor resumes from its last committed page, and the audit trail is complete.
//   - Re-running a completed cohort creates 0 new rows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { runOnce } from "../../src/compute/jobs.ts";
import { sha256Hex } from "../../src/discovery/connector.ts";
import { olRef } from "../../src/discovery/connectors/open-library/mapper.ts";
import type { FixtureTransport } from "../../src/discovery/fixture-transport.ts";
import {
  type CohortDefinition,
  createCohort,
  enqueueHarvest,
  HARVEST_JOB_KIND,
  harvestJobHandler,
  resumeCohort,
  runHarvest,
  type Transition,
} from "../../src/discovery/harvest.ts";
import { disableSource } from "../../src/discovery/source-registry.ts";
import { ANONYMOUS, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database, Sql } from "../../src/platform/db.ts";
import { freshDb, freshPostgres, insertPrincipal, PG_URL } from "../helpers.ts";
import { approveOpenLibrary, openLibrarySource, recordedTransport } from "./fixtures/harvest-fixtures.ts";
import { loadRecorded } from "./fixtures/open-library-harness.ts";

const SOURCE = "open-library";
const HARVESTER = systemActor("system:harvest");

/** First 3 works of the recorded incunabula page, their 4 authors, 2 editions each. */
export const SUBJECT_COHORT: CohortDefinition = {
  subjects: ["incunabula"],
  works: [],
  maxWorks: 3,
  maxEditionsPerWork: 2,
  maxRequests: 30,
};
/** The Principia work, Newton, and all 104 editions over three recorded pages. */
export const PRINCIPIA_COHORT: CohortDefinition = {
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

async function harvest(
  db: Sql,
  cohortId: string,
  def: CohortDefinition,
  t: FixtureTransport = recordedTransport(),
) {
  const source = openLibrarySource(t);
  await createCohort(db, HARVESTER, SOURCE, cohortId, def, source);
  return { run: await runHarvest(db, { source, cohortId }), transport: t };
}

const TABLES = [
  "source_record",
  "work",
  "edition",
  "agent",
  "agent_alias",
  "identifier",
  "work_agent",
  "edition_agent",
  "merge_candidate",
  "rights_decision",
  "observation_rights",
  "harvest_cohort",
  "harvest_cursor",
  "harvest_item",
  "audit_event",
  "outbox_event",
  "job",
  "source_request_day",
];

async function rowCounts(db: Sql): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABLES)
    out[t] = (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0]?.n ?? -1;
  return out;
}

/** Database state with ids and timestamps removed, for comparing runs. */
async function snapshot(db: Sql) {
  const q = async (text: string) => (await db.query(text)).rows;
  return {
    counts: await rowCounts(db),
    records: await q(
      `select record_kind, external_id, state, raw_sha256, work_id is not null as w, edition_id is not null as e,
              agent_id is not null as a from source_record order by external_id`,
    ),
    items: await q(
      "select external_id, record_kind, seq, status, discovered_from from harvest_item order by seq",
    ),
    cursors: await q(
      "select stream, ordinal, checkpoint, pages_committed, admitted, done from harvest_cursor order by ordinal",
    ),
    rights: await q(
      `select sr.external_id, o.action, o.allowed, o.reason from observation_rights o
         join source_record sr on sr.id = o.source_record_id order by 1, 2`,
    ),
    trail: await q(
      `select e.action, e.object_kind, e.details->>'subject' as subject, e.details->>'from' as "from",
              e.details->>'to' as "to" from audit_event e where e.action like 'harvest.%' order by e.id`,
    ),
    cohort: await q("select id, status, requests_used, paused_reason from harvest_cohort order by id"),
  };
}

/** Every observation's audit trail is an unbroken chain ending in its current state. */
async function assertAuditChains(db: Sql): Promise<void> {
  const { rows } = await db.query<{
    id: string;
    state: string;
    trail: Array<{ from: string | null; to: string }>;
  }>(
    `select sr.id::text, sr.state,
            coalesce(json_agg(json_build_object('from', e.details->>'from', 'to', e.details->>'to') order by e.id)
                     filter (where e.id is not null), '[]') as trail
       from source_record sr
       left join audit_event e on e.object_kind = 'source_record' and e.object_id = sr.id::text
                              and e.action in ('harvest.observe', 'harvest.accept', 'harvest.resolve', 'harvest.finalize')
                              and coalesce(e.details->>'reused', 'false') = 'false' and e.details->>'to' not like 'reused%'
      group by sr.id, sr.state`,
  );
  assert.ok(rows.length > 0);
  for (const r of rows) {
    assert.equal(r.trail[0]?.from ?? null, null, `${r.id}: trail does not start at observation`);
    for (let i = 1; i < r.trail.length; i++)
      assert.equal(r.trail[i]?.from, r.trail[i - 1]?.to, `${r.id}: broken chain at ${i}`);
    assert.equal(
      r.trail.at(-1)?.to,
      r.state,
      `${r.id}: trail ends in ${r.trail.at(-1)?.to}, state is ${r.state}`,
    );
  }
  const pages = await db.query<{ stream: string; audited: number; pages_committed: number }>(
    `select c.stream, c.pages_committed,
            (select count(*)::int from audit_event e where e.action = 'harvest.page'
               and e.object_id = c.cohort_id || '/' || c.stream and e.details->>'to' <> 'done (bound reached)') as audited
       from harvest_cursor c`,
  );
  for (const p of pages.rows) assert.equal(p.audited, p.pages_committed, `${p.stream}: page audits`);
}

describe("bounded harvest on recorded Open Library data (M02-T05)", () => {
  test("directed cohort: the Principia, Newton and 104 editions over three pages, 5 requests", async () => {
    const { db } = await setup();
    try {
      const { run, transport } = await harvest(db, "principia", PRINCIPIA_COHORT);
      assert.equal(run.status, "completed");
      // 1 work + 1 author + 3 editions pages; editions come inline from the listing, not one request each.
      assert.equal(transport.calls.length, 5, transport.calls.join("\n"));
      const c = await rowCounts(db);
      assert.equal(c.source_record, 106);
      assert.equal(c.work, 1);
      assert.equal(c.edition, 104);
      const states = await db.query<{ state: string; n: number }>(
        "select state, count(*)::int as n from source_record group by state",
      );
      assert.deepEqual(states.rows, [{ state: "external_only", n: 106 }]);
      // Rights evaluated and recorded for every observation: index_metadata (source policy) and acquire (not permitted).
      const rights = await db.query<{ action: string; allowed: boolean; reason: string; n: number }>(
        "select action, allowed, reason, count(*)::int as n from observation_rights group by 1, 2, 3 order by 1",
      );
      assert.deepEqual(rights.rows, [
        { action: "acquire", allowed: false, reason: "unknown_rights", n: 106 },
        { action: "index_metadata", allowed: true, reason: "source_policy", n: 106 },
      ]);
      // Newton is linked to the work; the 1850 translation records its source language.
      const link = await db.query(
        `select a.display_name from work_agent wa join agent a on a.id = wa.agent_id`,
      );
      assert.deepEqual(link.rows, [{ display_name: "Sir Isaac Newton" }]);
      const tr = await db.query(
        `select e.relation_to_original, e.translated_from_language, e.language from edition e
           join identifier i on i.edition_id = e.id where i.type = 'olid_edition' and i.value = 'OL25646595M'`,
      );
      assert.deepEqual(tr.rows, [
        { relation_to_original: "translation", translated_from_language: "lat", language: "eng" },
      ]);
      // Each inline edition keeps its page's provenance: the page audit carries the recorded page's byte hash.
      const pageHashes = await db.query<{ sha: string }>(
        "select details->>'containerSha256' as sha from audit_event where action = 'harvest.page' order by id",
      );
      assert.deepEqual(
        pageHashes.rows.map((r) => r.sha),
        [1, 2, 3].map((i) => loadRecorded(`principia-editions-${i}`).sha256),
      );
      const ed = await db.query<{ raw_sha256: string; raw_payload: unknown }>(
        "select raw_sha256, raw_payload from source_record where external_id = 'OL25646536M'",
      );
      const row = ed.rows[0];
      assert.ok(row);
      assert.notEqual(
        row.raw_sha256,
        loadRecorded("edition-first-1687").sha256,
        "not claimed as the record's own bytes",
      );
      await assertAuditChains(db);
    } finally {
      await db.close();
    }
  });

  test("subject cohort is bounded: 3 of 50 listed works, their 4 authors, 2 editions each", async () => {
    const { db } = await setup();
    try {
      const { run, transport } = await harvest(db, "incunabula-3", SUBJECT_COHORT);
      assert.equal(run.status, "completed");
      // 1 subject page + 3 works + 4 authors + 3 editions pages.
      assert.equal(transport.calls.length, 11, transport.calls.join("\n"));
      const items = await db.query<{ record_kind: string; n: number }>(
        "select record_kind, count(*)::int as n from harvest_item group by 1 order by 1",
      );
      assert.deepEqual(items.rows, [
        { record_kind: "agent", n: 4 },
        { record_kind: "edition", n: 6 },
        { record_kind: "work", n: 3 },
      ]);
      const page = JSON.parse(loadRecorded("subject-incunabula").body) as { works: Array<{ key: string }> };
      const works = await db.query<{ external_id: string }>(
        "select external_id from harvest_item where record_kind = 'work' order by seq",
      );
      assert.deepEqual(
        works.rows.map((r) => `/works/${r.external_id}`),
        page.works.slice(0, 3).map((w) => w.key),
        "the first three in listing order",
      );
      const cursors = await db.query(
        "select stream, pages_committed, admitted, done from harvest_cursor order by ordinal",
      );
      assert.deepEqual(cursors.rows, [
        { stream: "subject:incunabula", pages_committed: 1, admitted: 3, done: true },
        { stream: "editions:OL15314568W", pages_committed: 1, admitted: 2, done: true },
        { stream: "editions:OL16247898W", pages_committed: 1, admitted: 2, done: true },
        { stream: "editions:OL158334W", pages_committed: 1, admitted: 2, done: true },
      ]);
      const authors = await db.query(
        `select a.display_name, count(*)::int as works from work_agent wa join agent a on a.id = wa.agent_id
          group by 1 order by 1`,
      );
      assert.deepEqual(authors.rows, [
        { display_name: "Aristotle", works: 1 },
        { display_name: "Kennedy, Daniel Joseph, 1862-1930", works: 1 },
        { display_name: "Moses Maimonides", works: 1 },
        { display_name: "Thomas Aquinas", works: 1 },
      ]);
      await assertAuditChains(db);
    } finally {
      await db.close();
    }
  });

  test("re-running a completed cohort creates 0 new rows and makes 0 requests (direct and through the job queue)", async () => {
    const { db, adminId } = await setup();
    try {
      const admin = await loadActor(db, adminId);
      const t = recordedTransport();
      const source = openLibrarySource(t);
      await createCohort(db, HARVESTER, SOURCE, "incunabula-3", SUBJECT_COHORT, source);
      const job = await enqueueHarvest(db, admin, "incunabula-3");
      const handlers = { [HARVEST_JOB_KIND]: harvestJobHandler(db, () => source) };
      const first = await runOnce(db, {
        queue: `source:${SOURCE}`,
        workerId: "w1",
        leaseSeconds: 60,
        handlers,
      });
      assert.deepEqual(first, { status: "succeeded", jobId: job.id });
      const before = await rowCounts(db);
      const calls = t.calls.length;

      assert.deepEqual(await createCohort(db, HARVESTER, SOURCE, "incunabula-3", SUBJECT_COHORT, source), {
        created: false,
      });
      assert.equal((await runHarvest(db, { source, cohortId: "incunabula-3" })).status, "completed");
      assert.deepEqual(await enqueueHarvest(db, admin, "incunabula-3"), { id: job.id, created: false });
      assert.deepEqual(
        await runOnce(db, { queue: `source:${SOURCE}`, workerId: "w2", leaseSeconds: 60, handlers }),
        {
          status: "idle",
        },
      );
      assert.deepEqual(await rowCounts(db), before);
      assert.equal(t.calls.length, calls);
    } finally {
      await db.close();
    }
  });

  test("a new cohort over already-harvested records adds 0 catalogue rows and fetches no record again", async () => {
    const { db } = await setup();
    try {
      await harvest(db, "principia", PRINCIPIA_COHORT);
      const before = await rowCounts(db);
      const { run, transport } = await harvest(db, "principia-again", PRINCIPIA_COHORT);
      assert.equal(run.status, "completed");
      const after = await rowCounts(db);
      for (const table of [
        "source_record",
        "work",
        "edition",
        "agent",
        "identifier",
        "work_agent",
        "edition_agent",
        "merge_candidate",
        "observation_rights",
      ])
        assert.equal(after[table], before[table], table);
      // Only the three editions listings are requested again; the work and author are reused.
      assert.ok(
        transport.calls.every((u) => u.includes("/editions.json")),
        transport.calls.join("\n"),
      );
      assert.equal(transport.calls.length, 3);
    } finally {
      await db.close();
    }
  });
});

class Crash extends Error {}

/**
 * Replays a cohort as a series of short-lived workers: each attempt starts from the database alone
 * (fresh transport and connector) and is killed (a) inside its first transaction, before commit, or
 * (b) right after committing exactly one transition, alternating when `mode` is "both".
 */
async function crashLoop(db: Sql, cohortId: string, def: CohortDefinition, mode: "after" | "both") {
  const calls: string[] = [];
  const committed: Transition[] = [];
  let attempts = 0;
  await createCohort(db, HARVESTER, SOURCE, cohortId, def, openLibrarySource(recordedTransport()));
  for (;;) {
    attempts++;
    assert.ok(attempts < 2000, "crash loop did not converge");
    const t = recordedTransport();
    const killBefore = mode === "both" && attempts % 2 === 1;
    try {
      const r = await runHarvest(db, {
        source: openLibrarySource(t),
        cohortId,
        beforeCommit: () => {
          if (killBefore) throw new Crash("killed before commit");
        },
        afterCommit: (tr) => {
          committed.push(tr);
          throw new Crash("killed after commit");
        },
      });
      calls.push(...t.calls);
      if (r.status === "completed") return { calls, committed, attempts };
      assert.fail(`cohort ended ${r.status}`);
    } catch (e) {
      if (!(e instanceof Crash)) throw e;
      calls.push(...t.calls);
    }
  }
}

describe("crash and replay (M02-T05)", () => {
  for (const [label, def] of [
    ["subject cohort", SUBJECT_COHORT],
    ["directed cohort, 3 editions", { ...PRINCIPIA_COHORT, maxEditionsPerWork: 3 }],
  ] as const) {
    test(`${label}: killed after every transition, replay equals an uninterrupted run`, async () => {
      const ref = await setup();
      const crashed = await setup();
      try {
        const clean = await harvest(ref.db, "c1", def);
        const r = await crashLoop(crashed.db, "c1", def, "after");
        assert.equal(
          r.committed.length,
          clean.run.transitions + 1,
          "one kill per transition (plus completion)",
        );
        assert.deepEqual(await snapshot(crashed.db), await snapshot(ref.db));
        // Nothing committed is ever requested again: no page re-listed, no record refetched.
        assert.deepEqual([...r.calls].sort(), [...clean.transport.calls].sort());
        await assertAuditChains(crashed.db);
        const dup = await crashed.db.query(
          "select external_id from source_record group by 1 having count(*) > 1",
        );
        assert.equal(dup.rows.length, 0);
      } finally {
        await ref.db.close();
        await crashed.db.close();
      }
    });

    test(`${label}: also killed inside every transaction; rolled-back steps leave no trace`, async () => {
      const ref = await setup();
      const crashed = await setup();
      try {
        await harvest(ref.db, "c1", def);
        const r = await crashLoop(crashed.db, "c1", def, "both");
        assert.deepEqual(await snapshot(crashed.db), await snapshot(ref.db));
        await assertAuditChains(crashed.db);
        // Rolled-back steps repeat their request; each listing page is still committed exactly once.
        const pages = await crashed.db.query<{ pages: number }>(
          "select sum(pages_committed)::int as pages from harvest_cursor",
        );
        const refPages = await ref.db.query<{ pages: number }>(
          "select sum(pages_committed)::int as pages from harvest_cursor",
        );
        assert.deepEqual(pages.rows, refPages.rows);
        assert.ok(r.calls.length > 0);
      } finally {
        await ref.db.close();
        await crashed.db.close();
      }
    });
  }

  test("the cursor resumes from its last committed page", async () => {
    const { db } = await setup();
    try {
      const source = openLibrarySource(recordedTransport());
      await createCohort(db, HARVESTER, SOURCE, "resume", PRINCIPIA_COHORT, source);
      // Stop right after the first editions page commits.
      let stopNext = false;
      await assert.rejects(
        runHarvest(db, {
          source,
          cohortId: "resume",
          afterCommit: (t) => {
            if (t.step === "page") stopNext = true;
            if (stopNext) throw new Crash("killed");
          },
        }),
        Crash,
      );
      const cursor = await db.query<{ checkpoint: string; pages_committed: number }>(
        "select checkpoint, pages_committed from harvest_cursor where stream = 'editions:OL104736W'",
      );
      assert.equal(cursor.rows[0]?.pages_committed, 1);
      assert.equal(JSON.parse(cursor.rows[0]?.checkpoint ?? "{}").page, "50");
      const t = recordedTransport();
      const run = await runHarvest(db, { source: openLibrarySource(t), cohortId: "resume" });
      assert.equal(run.status, "completed");
      assert.deepEqual(
        t.calls.filter((u) => u.includes("editions.json")),
        [50, 100].map((o) => `https://openlibrary.org/works/OL104736W/editions.json?limit=50&offset=${o}`),
        "page 1 is not requested again",
      );
    } finally {
      await db.close();
    }
  });
});

describe("harvest gates and failures (M02-T05)", () => {
  test("the request budget pauses the cohort at the ceiling", async () => {
    const { db } = await setup();
    try {
      const { run, transport } = await harvest(db, "small", { ...SUBJECT_COHORT, maxRequests: 4 });
      assert.equal(run.status, "paused");
      assert.equal(transport.calls.length, 4);
      const c = await db.query("select status, requests_used, paused_reason from harvest_cohort");
      assert.deepEqual(c.rows, [
        { status: "paused", requests_used: 4, paused_reason: "request budget reached (4 of 4)" },
      ]);
    } finally {
      await db.close();
    }
  });

  test("disabling the source (kill switch) pauses the cohort before its next request", async () => {
    const { db, adminId } = await setup();
    try {
      const admin = await loadActor(db, adminId);
      const t = recordedTransport();
      const source = openLibrarySource(t);
      await createCohort(db, HARVESTER, SOURCE, "kill-switch", SUBJECT_COHORT, source);
      let n = 0;
      const run = await runHarvest(db, {
        source,
        cohortId: "kill-switch",
        afterCommit: async () => {
          if (++n === 3) await disableSource(db, admin, SOURCE, "test: kill switch");
        },
      });
      assert.equal(run.status, "paused");
      const callsAtDisable = t.calls.length;
      const c = await db.query<{ paused_reason: string }>("select paused_reason from harvest_cohort");
      assert.equal(c.rows[0]?.paused_reason, "source open-library is disabled");
      assert.equal((await runHarvest(db, { source, cohortId: "kill-switch" })).status, "paused");
      assert.equal(t.calls.length, callsAtDisable, "no request after the kill switch");
    } finally {
      await db.close();
    }
  });

  test("a rights denial on an observation is recorded and keeps it out of the catalogue", async () => {
    const { db, adminId } = await setup();
    try {
      const reviewer = await loadActor(db, adminId);
      const source = openLibrarySource(recordedTransport());
      await createCohort(db, HARVESTER, SOURCE, "rights", PRINCIPIA_COHORT, source);
      await runHarvest(db, { source, cohortId: "rights", maxTransitions: 1 }); // the work is observed
      const sr = await db.query<{ id: string }>(
        "select id::text from source_record where external_id = 'OL104736W'",
      );
      const id = sr.rows[0]?.id as string;
      await recordRightsDecision(db, reviewer, {
        object: { kind: "source_record", id },
        action: "index_metadata",
        decision: "denied",
        basis: "test: reviewer withholds this record",
      });
      const run = await runHarvest(db, { source, cohortId: "rights" });
      assert.equal(run.status, "completed");
      const row = await db.query("select state, work_id from source_record where id = $1", [id]);
      assert.deepEqual(row.rows, [{ state: "restricted", work_id: null }]);
      const rights = await db.query(
        "select action, allowed, reason from observation_rights where source_record_id = $1",
        [id],
      );
      assert.deepEqual(rights.rows, [{ action: "index_metadata", allowed: false, reason: "denied" }]);
      assert.equal((await rowCounts(db)).work, 0, "no canonical work, no editions listed");
    } finally {
      await db.close();
    }
  });

  test("deleted, moved and malformed records: gone, followed once, quarantined", async () => {
    const { db } = await setup();
    try {
      // SYNTHETIC responses for ids the recorded data does not cover.
      const t = recordedTransport();
      t.set("https://openlibrary.org/works/OL1W.json", { status: 404, body: "not found" });
      t.set("https://openlibrary.org/works/OL2W.json", {
        body: '{"key": "/works/OL2W", "title": ',
        contentType: "application/json",
      });
      t.json("https://openlibrary.org/works/OL3W.json", {
        key: "/works/OL3W",
        type: { key: "/type/redirect" },
        location: "/works/OL104736W",
      });
      const { run } = await harvest(
        db,
        "odd",
        {
          subjects: [],
          works: ["OL1W", "OL2W", "OL3W", "OL104736W"],
          maxWorks: 4,
          maxEditionsPerWork: 0,
          maxRequests: 20,
        },
        t,
      );
      assert.equal(run.status, "completed");
      const items = await db.query(
        "select external_id, status, detail from harvest_item where record_kind = 'work' order by seq",
      );
      assert.deepEqual(items.rows, [
        { external_id: "OL1W", status: "gone", detail: "HTTP 404" },
        { external_id: "OL2W", status: "observed", detail: null },
        {
          external_id: "OL3W",
          status: "gone",
          detail: "source redirect (/type/redirect) to /works/OL104736W; now OL104736W",
        },
        { external_id: "OL104736W", status: "observed", detail: null },
      ]);
      const q = await db.query("select state, raw_payload from source_record where external_id = 'OL2W'");
      assert.deepEqual(q.rows, [{ state: "quarantined", raw_payload: null }]);
      assert.equal(
        t.calls.filter((u) => u.endsWith("/works/OL104736W.json")).length,
        1,
        "the redirect target is not fetched twice",
      );
    } finally {
      await db.close();
    }
  });
});

describe("stale plans and pre-filled bounds (M02-T05)", () => {
  test("another worker commits between a step's plan and its commit: the stale commit writes nothing", async () => {
    const ref = await setup();
    const { db } = await setup();
    try {
      await harvest(ref.db, "stale", SUBJECT_COHORT);
      await createCohort(
        db,
        HARVESTER,
        SOURCE,
        "stale",
        SUBJECT_COHORT,
        openLibrarySource(recordedTransport()),
      );
      // Every other plan, a second worker commits one step first: the same step, planned from the same state.
      let plans = 0;
      let interleaved = 0;
      const run = await runHarvest(db, {
        source: openLibrarySource(recordedTransport()),
        cohortId: "stale",
        beforeTransaction: async () => {
          if (plans++ % 2 !== 0) return;
          const other = await runHarvest(db, {
            source: openLibrarySource(recordedTransport()),
            cohortId: "stale",
            maxTransitions: 1,
          });
          interleaved += other.transitions;
        },
      });
      assert.equal(run.status, "completed");
      assert.ok(interleaved >= 20, `only ${interleaved} interleaved commits`);
      assert.deepEqual(await snapshot(db), await snapshot(ref.db));
      await assertAuditChains(db);
    } finally {
      await ref.db.close();
      await db.close();
    }
  });

  test("a step planned before the kill switch does not commit after the cohort pauses", async () => {
    const { db, adminId } = await setup();
    try {
      const admin = await loadActor(db, adminId);
      await createCohort(
        db,
        HARVESTER,
        SOURCE,
        "late",
        SUBJECT_COHORT,
        openLibrarySource(recordedTransport()),
      );
      let stale: Transition | null = null;
      const run = await runHarvest(db, {
        source: openLibrarySource(recordedTransport()),
        cohortId: "late",
        beforeTransaction: async (t) => {
          if (stale || t.step !== "observe") return;
          stale = { ...t };
          // The kill switch lands, and another worker pauses the cohort, while this step is in flight.
          await disableSource(db, admin, SOURCE, "test: kill switch during a step");
          const other = await runHarvest(db, {
            source: openLibrarySource(recordedTransport()),
            cohortId: "late",
          });
          assert.equal(other.status, "paused");
        },
      });
      assert.equal(run.status, "paused");
      assert.ok(stale, "an observe step was planned");
      const trail = await db.query<{ action: string; subject: string }>(
        "select action, details->>'subject' as subject from audit_event where action like 'harvest.%' order by id",
      );
      assert.equal(trail.rows.at(-1)?.action, "harvest.pause", "nothing committed after the pause");
      const item = await db.query<{ status: string }>(
        "select status from harvest_item where cohort_id = 'late' and external_id = $1",
        [(stale as Transition).subject],
      );
      assert.equal(item.rows[0]?.status, "pending", "the stale observation was not written");
    } finally {
      await db.close();
    }
  });

  test("a stream whose bound is already filled is closed without a request", async () => {
    const { db } = await setup();
    try {
      // The directed work fills maxWorks before the subject stream is reached.
      const def: CohortDefinition = {
        subjects: ["incunabula"],
        works: ["OL104736W"],
        maxWorks: 1,
        maxEditionsPerWork: 0,
        maxRequests: 10,
      };
      const { run, transport } = await harvest(db, "filled", def);
      assert.equal(run.status, "completed");
      assert.deepEqual(transport.calls, [
        "https://openlibrary.org/works/OL104736W.json",
        "https://openlibrary.org/authors/OL18916A.json",
      ]);
      const cursor = await db.query("select stream, pages_committed, done from harvest_cursor");
      assert.deepEqual(cursor.rows, [{ stream: "subject:incunabula", pages_committed: 0, done: true }]);
      const audit = await db.query<{ reason: string }>(
        "select details->>'reason' as reason from audit_event where action = 'harvest.page'",
      );
      assert.deepEqual(audit.rows, [{ reason: "cohort bound reached before listing" }]);
    } finally {
      await db.close();
    }
  });
});

describe("per-source daily quota and resume (M02-T06)", () => {
  /** A low ceiling for the test; the approved envelope's is 10,000. */
  const setCeiling = (db: Sql, n: number) =>
    db.query("update source set daily_request_budget = $1 where id = 'open-library'", [n]);
  const usedToday = async (db: Sql) =>
    (
      await db.query<{ requests: number }>(
        "select requests from source_request_day where source_id = 'open-library' and day = (now() at time zone 'utc')::date",
      )
    ).rows[0]?.requests ?? 0;

  test("the source's daily quota pauses every cohort of that source at the ceiling, before the request", async () => {
    const { db } = await setup();
    try {
      await setCeiling(db, 6);
      const a = await harvest(db, "quota-a", { ...SUBJECT_COHORT, maxWorks: 1, maxEditionsPerWork: 0 });
      assert.equal(a.run.status, "completed");
      assert.equal(a.transport.calls.length, 4); // subject page, the work, its two authors
      const b = await harvest(db, "quota-b", PRINCIPIA_COHORT);
      assert.equal(b.run.status, "paused");
      assert.equal(b.transport.calls.length, 2, "the quota is shared: 6 - 4 = 2 requests left");
      assert.equal(await usedToday(db), 6);
      const c = await db.query<{ paused_reason: string }>(
        "select paused_reason from harvest_cohort where id = 'quota-b'",
      );
      assert.match(
        c.rows[0]?.paused_reason ?? "",
        /^daily request budget reached for source open-library \(6 of 6 on \d{4}-\d{2}-\d{2} UTC\)$/,
      );
    } finally {
      await db.close();
    }
  });

  test("resumed while the quota still holds, the cohort pauses again without a request; on the next UTC day it completes", async () => {
    const ref = await setup();
    const { db } = await setup();
    try {
      await harvest(ref.db, "next-day", SUBJECT_COHORT);
      await setCeiling(db, 4);
      const t = recordedTransport();
      const source = openLibrarySource(t);
      const first = await harvest(db, "next-day", SUBJECT_COHORT, t);
      assert.equal(first.run.status, "paused");
      const admin = HARVESTER;
      assert.deepEqual(await resumeCohort(db, admin, "next-day"), { resumed: true });
      assert.equal((await runHarvest(db, { source, cohortId: "next-day" })).status, "paused");
      assert.equal(t.calls.length, 4, "no request while the quota holds");
      // The next UTC day: today's counter becomes yesterday's.
      await db.query("update source_request_day set day = day - 1");
      await setCeiling(db, 10_000);
      assert.deepEqual(await resumeCohort(db, admin, "next-day"), { resumed: true });
      assert.equal((await runHarvest(db, { source, cohortId: "next-day" })).status, "completed");
      assert.deepEqual(
        await resumeCohort(db, admin, "next-day"),
        { resumed: false },
        "a completed cohort is not resumed",
      );
      const [got, want] = [await snapshot(db), await snapshot(ref.db)];
      for (const k of ["records", "items", "cursors", "rights"] as const)
        assert.deepEqual(got[k], want[k], k);
      assert.equal(got.cohort[0]?.requests_used, want.cohort[0]?.requests_used);
      const trail = got.trail.filter((e) => e.action === "harvest.pause").length;
      assert.equal(trail, 2);
      assert.equal(
        (await db.query("select 1 from audit_event where action = 'harvest.resume'")).rows.length,
        2,
      );
    } finally {
      await ref.db.close();
      await db.close();
    }
  });

  test("a request whose step rolls back still counts against the quota", async () => {
    const { db } = await setup();
    try {
      const source = openLibrarySource(recordedTransport());
      await createCohort(db, HARVESTER, SOURCE, "rollback", PRINCIPIA_COHORT, source);
      let thrown = false;
      await assert.rejects(
        runHarvest(db, {
          source,
          cohortId: "rollback",
          beforeCommit: () => {
            if (thrown) return;
            thrown = true;
            throw new Error("crash inside the first transaction");
          },
        }),
        /crash inside/,
      );
      const run = await runHarvest(db, { source, cohortId: "rollback" });
      assert.equal(run.status, "completed");
      const c = await db.query<{ requests_used: number }>("select requests_used from harvest_cohort");
      assert.equal(c.rows[0]?.requests_used, 5);
      assert.equal(await usedToday(db), 6, "5 committed + 1 sent and rolled back");
    } finally {
      await db.close();
    }
  });

  test("only an actor allowed to enqueue jobs may create or resume a cohort", async () => {
    const { db } = await setup();
    try {
      const source = openLibrarySource(recordedTransport());
      await assert.rejects(
        createCohort(db, ANONYMOUS, SOURCE, "anon", PRINCIPIA_COHORT, source),
        AuthorizationError,
      );
      await createCohort(db, HARVESTER, SOURCE, "anon", PRINCIPIA_COHORT, source);
      await assert.rejects(resumeCohort(db, ANONYMOUS, "anon"), AuthorizationError);
      assert.equal((await db.query("select 1 from harvest_cohort")).rows.length, 1);
    } finally {
      await db.close();
    }
  });
});

describe("process kill on PostgreSQL (M02-T05)", { skip: PG_URL ? false : "needs DATABASE_URL" }, () => {
  test("a worker process SIGKILLed inside and after every transition; replay equals an uninterrupted run", async (t) => {
    const def: CohortDefinition = { ...PRINCIPIA_COHORT, maxEditionsPerWork: 3 };
    const ref = await setup();
    const { db, url } = await freshPostgres();
    try {
      await harvest(ref.db, "c1", def);
      const adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
      await approveOpenLibrary(db, adminId);
      await createCohort(db, HARVESTER, SOURCE, "c1", def, openLibrarySource(recordedTransport()));
      const child = new URL("./fixtures/harvest-child.ts", import.meta.url);
      const exits: string[] = [];
      for (let i = 0; i < 200; i++) {
        const mode = i % 2 === 0 ? "kill-in-transaction" : "kill-after-commit";
        const r = spawnSync(process.execPath, [fileURLToPath(child), url, "c1", mode], {
          encoding: "utf8",
          timeout: 60_000,
        });
        const out = r.stdout.trim();
        if (out.endsWith("completed")) {
          assert.equal(r.status, 0, `final child failed: ${r.stderr}`);
          break;
        }
        // Every other child must have died by its own SIGKILL at the hook, not by an error.
        assert.equal(out, `killed ${mode}`, `child did not reach its kill point: ${out} ${r.stderr}`);
        assert.notEqual(r.status, 0, `child printed its kill marker but exited normally`);
        exits.push(mode);
      }
      const inTx = exits.filter((m) => m === "kill-in-transaction").length;
      const afterCommit = exits.length - inTx;
      t.diagnostic(`kills: ${inTx} inside a transaction, ${afterCommit} after a commit`);
      assert.ok(inTx >= 15 && afterCommit >= 15, `only ${inTx} + ${afterCommit} kills`);
      assert.deepEqual(await snapshot(db), await snapshot(ref.db));
      await assertAuditChains(db);
    } finally {
      await ref.db.close();
      await db.close();
    }
  });
});

test("fixture sanity: recorded page hashes are hashes of the served bytes", () => {
  const fx = loadRecorded("principia-editions-1");
  assert.equal(sha256Hex(new TextEncoder().encode(fx.body)), fx.sha256);
  assert.equal(olRef("work", "OL1W").url, "https://openlibrary.org/works/OL1W");
});
