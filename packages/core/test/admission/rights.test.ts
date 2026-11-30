// M01-T06 acceptance: every action × {granted, unknown, expired, revoked}.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  evaluateRights,
  RIGHTS_ACTIONS,
  RightsDecisionNotActive,
  recordRightsDecision,
  revokeRightsDecision,
} from "../../src/admission/rights.ts";
import { ANONYMOUS, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

async function setup() {
  const db = await freshDb();
  const reviewer = await loadActor(db, await insertPrincipal(db, ["reviewer"], "reviewer"));
  const contributor = await loadActor(db, await insertPrincipal(db, ["contributor"], "contributor"));
  const { rows } = await db.query<{ id: string }>(
    "insert into work(title, title_normalized) values ('w','w') returning id",
  );
  const workId = rows[0]?.id as string;
  const e = await db.query<{ id: string }>(
    "insert into edition(work_id, title) values ($1, 'e') returning id",
    [workId],
  );
  const editionId = e.rows[0]?.id as string;
  return { db, reviewer, contributor, workId, editionId };
}

describe("rights evaluation (M01-T06)", () => {
  test("matrix: only granted+unexpired permits; unknown denies all but source-policy metadata actions", async () => {
    const { db, reviewer, editionId } = await setup();
    const obj = { kind: "edition", id: editionId } as const;
    const results: Record<string, Record<string, boolean>> = {};
    for (const action of RIGHTS_ACTIONS) {
      results[action] = {};
      const row = results[action] as Record<string, boolean>;
      row.unknown = (await evaluateRights(db, obj, action)).allowed;
      const granted = await recordRightsDecision(db, reviewer, {
        object: obj,
        action,
        decision: "granted",
        basis: "test",
      });
      row.granted = (await evaluateRights(db, obj, action)).allowed;
      await revokeRightsDecision(db, reviewer, granted, "test revocation");
      row.revoked = (await evaluateRights(db, obj, action)).allowed;
      // expiry: a grant that expires tomorrow is inactive the day after
      await recordRightsDecision(db, reviewer, {
        object: obj,
        action,
        decision: "granted",
        basis: "time-limited",
        expiresAt: new Date(Date.now() + 86400e3),
      });
      row.expired = (
        await evaluateRights(db, obj, action, { at: new Date(Date.now() + 2 * 86400e3) })
      ).allowed;
    }
    for (const action of RIGHTS_ACTIONS) {
      assert.deepEqual(
        results[action],
        { unknown: false, granted: true, revoked: false, expired: false },
        action,
      );
    }
    await db.close();
  });

  test("an active denial overrides a grant; jurisdiction scoping applies", async () => {
    const { db, reviewer, editionId } = await setup();
    const obj = { kind: "edition", id: editionId } as const;
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "acquire",
      decision: "granted",
      basis: "license",
    });
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "acquire",
      decision: "denied",
      basis: "takedown",
      jurisdiction: "DE",
    });
    assert.equal((await evaluateRights(db, obj, "acquire", { jurisdiction: "US" })).allowed, true);
    const de = await evaluateRights(db, obj, "acquire", { jurisdiction: "DE" });
    assert.equal(de.allowed, false);
    assert.equal(de.reason, "denied");
    await db.close();
  });

  test("metadata actions on unknown rights follow approved source policy only", async () => {
    const { db, editionId, workId } = await setup();
    const admin = await insertPrincipal(db, ["admin"], "admin");
    await db.query(
      `insert into source(id, name, status, permitted_operations, allowed_hosts, rate_limit_per_minute, policy_urls,
         policy_reviewed_on, policy_reviewer, approved_by, approved_at)
       values ('src', 'Src', 'approved', '{discover,index_metadata}', '{example.org}', 60, '{https://example.org/terms}',
         '2026-11-30', 'test', $1, now())`,
      [admin],
    );
    await db.query(
      `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, work_id, edition_id)
       values ('src', 'x1', 'edition', now(), $1, 't', $2, $3)`,
      ["c".repeat(64), workId, editionId],
    );
    const obj = { kind: "edition", id: editionId } as const;
    assert.deepEqual(await evaluateRights(db, obj, "index_metadata"), {
      allowed: true,
      reason: "source_policy",
      decisionIds: [],
    });
    assert.equal((await evaluateRights(db, obj, "acquire")).reason, "unknown_rights");
    await db.query("update source set status = 'disabled', disabled_reason = 'test' where id = 'src'");
    // M01-T11: disabling stops new requests but keeps catalogued records searchable.
    assert.equal((await evaluateRights(db, obj, "index_metadata")).reason, "source_policy");
    assert.equal((await evaluateRights(db, obj, "acquire")).allowed, false);
    // A source that was never approved confers nothing, even with operations listed.
    await db.query(
      `insert into source(id, name, status, permitted_operations, disabled_reason)
       values ('never', 'Never approved', 'disabled', '{discover,index_metadata}', 'x')`,
    );
    const { rows } = await db.query<{ id: string }>(
      "insert into edition(work_id, title) values ($1, 'other') returning id",
      [workId],
    );
    const other = rows[0]?.id as string;
    await db.query(
      `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, edition_id)
       values ('never', 'n1', 'edition', now(), $1, 't', $2)`,
      ["c".repeat(64), other],
    );
    assert.equal((await evaluateRights(db, { kind: "edition", id: other }, "discover")).allowed, false);
    await db.close();
  });

  test("source-policy fallback ignores withdrawn/restricted/quarantined records and record-level denials (review M3)", async () => {
    const { db, reviewer, workId } = await setup();
    const admin = await insertPrincipal(db, ["admin"], "admin");
    await db.query(
      `insert into source(id, name, status, permitted_operations, allowed_hosts, rate_limit_per_minute, policy_urls,
         policy_reviewed_on, policy_reviewer, approved_by, approved_at)
       values ('src', 'Src', 'approved', '{discover,index_metadata}', '{example.org}', 60, '{https://example.org/terms}',
         '2026-11-30', 'test', $1, now())`,
      [admin],
    );
    const insertRecord = async (ext: string, state: string) => {
      const { rows } = await db.query<{ id: string }>(
        `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, work_id, state)
         values ('src', $1, 'work', now(), $2, 't', $3, $4) returning id`,
        [ext, "c".repeat(64), workId, state],
      );
      return rows[0]?.id as string;
    };
    const work = { kind: "work", id: workId } as const;
    for (const state of ["withdrawn", "restricted", "quarantined"]) {
      await insertRecord(`r-${state}`, state);
      assert.equal((await evaluateRights(db, work, "discover")).allowed, false, state);
    }
    const denied = await insertRecord("r-denied", "metadata_accepted");
    await recordRightsDecision(db, reviewer, {
      object: { kind: "source_record", id: denied },
      action: "discover",
      decision: "denied",
      basis: "takedown request",
    });
    assert.equal(
      (await evaluateRights(db, { kind: "source_record", id: denied }, "discover")).allowed,
      false,
    );
    assert.equal((await evaluateRights(db, work, "discover")).allowed, false, "not via the denied record");
    assert.equal(
      (await evaluateRights(db, work, "index_metadata")).reason,
      "source_policy",
      "other actions unaffected",
    );
    await db.close();
  });

  test("no jurisdiction given: any country's denial applies, only global grants count (review M4)", async () => {
    const { db, reviewer, editionId } = await setup();
    const obj = { kind: "edition", id: editionId } as const;
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "acquire",
      decision: "granted",
      basis: "license",
    });
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "acquire",
      decision: "denied",
      basis: "court order",
      jurisdiction: "DE",
    });
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "preserve",
      decision: "granted",
      basis: "national exception",
      jurisdiction: "FR",
    });
    assert.equal((await evaluateRights(db, obj, "acquire")).allowed, false);
    assert.equal((await evaluateRights(db, obj, "acquire", { jurisdiction: "US" })).allowed, true);
    assert.equal((await evaluateRights(db, obj, "preserve")).allowed, false, "a country grant is not global");
    assert.equal((await evaluateRights(db, obj, "preserve", { jurisdiction: "FR" })).allowed, true);
    await assert.rejects(evaluateRights(db, obj, "preserve", { jurisdiction: "global" }), /ISO 3166/);
    await db.close();
  });

  test("point-in-time evaluation honours revocation time (review L2)", async () => {
    const { db, reviewer, editionId } = await setup();
    const obj = { kind: "edition", id: editionId } as const;
    await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "transform",
      decision: "granted",
      basis: "license",
    });
    const denial = await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "transform",
      decision: "denied",
      basis: "dispute",
    });
    const duringDenial = new Date();
    await new Promise((r) => setTimeout(r, 20));
    await revokeRightsDecision(db, reviewer, denial, "dispute resolved");
    assert.equal((await evaluateRights(db, obj, "transform", { at: duringDenial })).allowed, false);
    assert.equal((await evaluateRights(db, obj, "transform")).allowed, true);
    await db.close();
  });

  test("revocation publishes rights.revoked atomically; forced rollback leaves no event", async () => {
    const { db, reviewer, editionId } = await setup();
    const obj = { kind: "edition", id: editionId } as const;
    const id = await recordRightsDecision(db, reviewer, {
      object: obj,
      action: "redistribute",
      decision: "granted",
      basis: "b",
    });
    await assert.rejects(
      db.transaction(async (tx) => {
        await revokeRightsDecision(tx, reviewer, id, "rolled back");
        throw new Error("force rollback");
      }),
      /force rollback/,
    );
    const none = await db.query("select 1 from outbox_event where topic = 'rights.revoked'");
    assert.equal(none.rows.length, 0);
    assert.equal((await evaluateRights(db, obj, "redistribute")).allowed, true, "revocation rolled back too");
    await revokeRightsDecision(db, reviewer, id, "real");
    const ev = await db.query<{ payload: { decisionId: string } }>(
      "select payload from outbox_event where topic = 'rights.revoked'",
    );
    assert.equal(ev.rows[0]?.payload.decisionId, id);
    await assert.rejects(revokeRightsDecision(db, reviewer, id, "again"), RightsDecisionNotActive);
    // M01-T09: each successful mutation wrote exactly one audit row; the rolled-back and refused ones none.
    const audits = await db.query<{ action: string; object_id: string }>(
      "select action, object_id from audit_event where action like 'rights.%' order by id",
    );
    assert.deepEqual(
      audits.rows.map((r) => [r.action, r.object_id]),
      [
        ["rights.decide", editionId],
        ["rights.revoke", editionId],
      ],
    );
    await db.close();
  });

  test("only reviewers/admins decide rights; anonymous, contributors and system workers cannot", async () => {
    const { db, contributor, editionId } = await setup();
    const input = {
      object: { kind: "edition", id: editionId } as const,
      action: "acquire" as const,
      decision: "granted" as const,
      basis: "b",
    };
    for (const actor of [ANONYMOUS, contributor, systemActor("system:harvest")]) {
      await assert.rejects(recordRightsDecision(db, actor, input), AuthorizationError);
    }
    const n = await db.query("select 1 from rights_decision");
    assert.equal(n.rows.length, 0);
    await db.close();
  });
});
