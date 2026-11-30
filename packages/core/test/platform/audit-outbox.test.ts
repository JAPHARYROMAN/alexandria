// M01-T08 (outbox) and M01-T09 (audit) acceptance tests.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createWork } from "../../src/catalogue/works.ts";
import { loadActor, systemActor } from "../../src/identity/authz.ts";
import { canonicalJson, recordAudit, sha256Json } from "../../src/platform/audit.ts";
import { deliver, drain, type OutboxEvent, publish } from "../../src/platform/outbox.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

describe("audit trail (M01-T09)", () => {
  test("UPDATE, DELETE and TRUNCATE on audit_event are rejected by the database", async () => {
    const db = await freshDb();
    const id = await recordAudit(db, {
      actor: systemActor("system:test"),
      action: "x",
      objectKind: "k",
      objectId: "1",
    });
    await assert.rejects(db.query("update audit_event set action = 'y' where id = $1", [id]), /append-only/);
    await assert.rejects(db.query("delete from audit_event where id = $1", [id]), /append-only/);
    await assert.rejects(db.exec("truncate audit_event"), /append-only/);
    const { rows } = await db.query("select action from audit_event where id = $1", [id]);
    assert.deepEqual(rows, [{ action: "x" }]);
    await db.close();
  });

  test("mutations write exactly one audit row naming the principal", async () => {
    const db = await freshDb();
    const pid = await insertPrincipal(db, ["contributor"], "Contributor One");
    const actor = await loadActor(db, pid);
    const workId = await createWork(db, actor, { title: "Audited work" });
    const { rows } = await db.query<{ actor_principal_id: string; action: string; after_sha256: string }>(
      "select actor_principal_id, action, after_sha256 from audit_event where object_id = $1",
      [workId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.actor_principal_id, pid);
    assert.equal(rows[0]?.action, "work.create");
    assert.equal(rows[0]?.after_sha256, sha256Json({ title: "Audited work" }));
    await db.close();
  });

  test("canonical JSON is key-order independent", () => {
    assert.equal(
      canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }),
      canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }),
    );
  });
});

describe("transactional outbox (M01-T08)", () => {
  test("canonical write and event commit atomically: forced rollback leaves neither", async () => {
    const db = await freshDb();
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.query("insert into work(title, title_normalized) values ('ghost', 'ghost')");
        await publish(tx, "work.changed", "work", "ghost", { change: "created" });
        throw new Error("crash before commit");
      }),
      /crash/,
    );
    assert.equal((await db.query("select 1 from work")).rows.length, 0);
    assert.equal((await db.query("select 1 from outbox_event")).rows.length, 0);
    await assert.rejects(publish(db, "t", "k", "1", {}), /inside the transaction/);
    await db.close();
  });

  test("redelivery is a no-op: replaying events twice yields identical consumer state", async () => {
    const db = await freshDb();
    await db.exec("create table projection (aggregate_id text primary key, changes int not null)");
    const actor = systemActor("system:test");
    for (const t of ["A", "B", "C"]) await createWork(db, actor, { title: t });
    const handler = async (tx: Parameters<Parameters<typeof deliver>[3]>[0], e: OutboxEvent) => {
      await tx.query(
        `insert into projection values ($1, 1) on conflict (aggregate_id) do update set changes = projection.changes + 1`,
        [e.aggregate_id],
      );
    };
    assert.equal(await drain(db, "projector", ["work.changed"], handler), 3);
    const snapshot = (await db.query("select * from projection order by aggregate_id")).rows;
    assert.equal(await drain(db, "projector", ["work.changed"], handler), 0);
    const { rows: events } = await db.query<OutboxEvent>(
      "select id, seq::int as seq, topic, aggregate_kind, aggregate_id, payload, correlation_id from outbox_event",
    );
    for (const e of events)
      assert.equal(await deliver(db, "projector", e, handler), false, "explicit redelivery");
    assert.deepEqual((await db.query("select * from projection order by aggregate_id")).rows, snapshot);
    assert.ok(snapshot.every((r) => r.changes === 1));
    // An independent consumer still receives everything.
    assert.equal(await drain(db, "other", ["work.changed"], async () => {}), 3);
    await db.close();
  });

  test("a failing handler leaves the event undelivered for retry", async () => {
    const db = await freshDb();
    await createWork(db, systemActor("system:test"), { title: "x" });
    await assert.rejects(
      drain(db, "fragile", ["work.changed"], async () => {
        throw new Error("handler down");
      }),
      /handler down/,
    );
    assert.equal(await drain(db, "fragile", ["work.changed"], async () => {}), 1);
    await db.close();
  });

  test("a poison event is dead-lettered after maxAttempts and no longer blocks later events (review M9)", async () => {
    const db = await freshDb();
    const actor = systemActor("system:test");
    const poison = await createWork(db, actor, { title: "poison" });
    await createWork(db, actor, { title: "healthy" });
    const seen: string[] = [];
    const handler = async (_tx: unknown, e: OutboxEvent) => {
      if (e.aggregate_id === poison) throw new Error("cannot project");
      seen.push(e.aggregate_id);
    };
    for (let i = 0; i < 2; i++) {
      await assert.rejects(drain(db, "c", ["work.changed"], handler, { maxAttempts: 3 }), /cannot project/);
    }
    assert.deepEqual(
      seen,
      [],
      "order is kept: nothing overtakes the failing event before it is dead-lettered",
    );
    assert.equal(await drain(db, "c", ["work.changed"], handler, { maxAttempts: 3 }), 1);
    assert.equal(seen.length, 1);
    const { rows } = await db.query<{ outcome: string; attempts: number; last_error: string }>(
      `select r.outcome, f.attempts, f.last_error from consumer_receipt r
         join consumer_failure f using (consumer, event_id) where r.consumer = 'c'`,
    );
    assert.deepEqual(rows, [{ outcome: "dead_letter", attempts: 3, last_error: "cannot project" }]);
    await db.close();
  });
});
