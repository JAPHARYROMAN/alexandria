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
      row.expired = (
        await evaluateRights(db, obj, action, { at: new Date(Date.now() + 86400e3 * 365 * 100) })
      ).allowed;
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
      row.expiredReal = (
        await evaluateRights(db, obj, action, { at: new Date(Date.now() + 2 * 86400e3) })
      ).allowed;
    }
    for (const action of RIGHTS_ACTIONS) {
      assert.deepEqual(
        results[action],
        { unknown: false, granted: true, expired: true, revoked: false, expiredReal: false },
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
    assert.equal(
      (await evaluateRights(db, obj, "index_metadata")).allowed,
      false,
      "disabled source grants nothing",
    );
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
