// M01-T07 acceptance tests (PGlite). The multi-connection contention test is
// in jobs.pg.test.ts and requires real PostgreSQL (B-01).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  backoffSeconds,
  claim,
  complete,
  enqueue,
  fail,
  heartbeat,
  PermanentJobError,
  pauseQueue,
  resumeQueue,
  runOnce,
} from "../../src/compute/jobs.ts";
import { ANONYMOUS, AuthorizationError, systemActor } from "../../src/identity/authz.ts";
import { openPglite } from "../../src/platform/db.ts";
import { migrate } from "../../src/platform/migrations.ts";
import { freshDb, tempDir } from "../helpers.ts";

const SYSTEM = systemActor("system:test");

describe("durable jobs (M01-T07)", () => {
  test("idempotency key: duplicate enqueue returns the existing job", async () => {
    const db = await freshDb();
    const a = await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "src:rec:v1:harvest" });
    const b = await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "src:rec:v1:harvest" });
    assert.equal(a.created, true);
    assert.equal(b.created, false);
    assert.equal(a.id, b.id);
    await db.close();
  });

  test("a leased job cannot be claimed by a second worker until its lease expires", async () => {
    const db = await freshDb();
    await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "one" });
    const first = await claim(db, { queue: "q", workerId: "w1", leaseSeconds: 0.4 });
    assert.ok(first);
    assert.equal(await claim(db, { queue: "q", workerId: "w2", leaseSeconds: 30 }), null);
    await sleep(600);
    const second = await claim(db, { queue: "q", workerId: "w2", leaseSeconds: 30 });
    assert.equal(second?.id, first.id);
    assert.equal(second?.attempts, 2);
    // The original worker lost its lease: heartbeat and completion are refused, nothing is committed.
    assert.ok(first.lease_owner?.startsWith("w1#") && second?.lease_owner?.startsWith("w2#"));
    assert.equal(await heartbeat(db, first.id, first.lease_owner as string, 30), false);
    assert.equal(await complete(db, first.id, first.lease_owner as string, { by: "w1" }), false);
    assert.equal(await complete(db, first.id, "w2", { by: "w2" }), false, "a bare worker id is not a lease");
    assert.equal(await complete(db, first.id, second?.lease_owner as string, { by: "w2" }), true);
    const { rows } = await db.query<{ state: string; result: { by: string } }>(
      "select state, result from job where id = $1",
      [first.id],
    );
    assert.deepEqual(rows[0], { state: "succeeded", result: { by: "w2" } });
    await db.close();
  });

  test("effects commit atomically with success; failing effects leave no partial result", async () => {
    const db = await freshDb();
    await db.exec("create table effect_probe (job_id int primary key, note text not null)");
    const { id } = await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "atomic" });
    const job = await claim(db, { queue: "q", workerId: "w", leaseSeconds: 30 });
    assert.equal(job?.id, id);
    await assert.rejects(
      complete(db, id, job?.lease_owner as string, { ok: true }, async (tx) => {
        await tx.query("insert into effect_probe values ($1, 'first')", [id]);
        await tx.query("insert into effect_probe values ($1, null)", [id]); // violates not null
      }),
    );
    const probe = await db.query("select * from effect_probe");
    assert.equal(probe.rows.length, 0, "no partial effects");
    const { rows } = await db.query<{ state: string }>("select state from job where id = $1", [id]);
    assert.equal(rows[0]?.state, "leased", "job remains leased and retryable");
    await db.close();
  });

  test("retryable failures back off; exhausted attempts dead-letter with error class preserved", async () => {
    const db = await freshDb();
    const { id } = await enqueue(db, SYSTEM, {
      queue: "q",
      kind: "k",
      idempotencyKey: "flaky",
      maxAttempts: 2,
    });
    let job = await claim(db, { queue: "q", workerId: "w", leaseSeconds: 30 });
    assert.equal(
      await fail(
        db,
        id,
        job?.lease_owner as string,
        { errorClass: "Timeout", message: "t1", retryable: true },
        { baseSeconds: 0.01 },
      ),
      "queued",
    );
    await sleep(50);
    job = await claim(db, { queue: "q", workerId: "w", leaseSeconds: 30 });
    assert.equal(job?.attempts, 2);
    assert.equal(
      await fail(db, id, job?.lease_owner as string, {
        errorClass: "Timeout",
        message: "t2",
        retryable: true,
      }),
      "dead_letter",
    );
    const { rows } = await db.query<{ state: string; last_error_class: string; last_error: string }>(
      "select state, last_error_class, last_error from job where id = $1",
      [id],
    );
    assert.deepEqual(rows[0], { state: "dead_letter", last_error_class: "Timeout", last_error: "t2" });
    await db.close();
  });

  test("an expired lease on the final attempt is dead-lettered, not lost", async () => {
    const db = await freshDb();
    const { id } = await enqueue(db, SYSTEM, {
      queue: "q",
      kind: "k",
      idempotencyKey: "last",
      maxAttempts: 1,
    });
    await claim(db, { queue: "q", workerId: "w", leaseSeconds: 0.2 });
    await sleep(400);
    assert.equal(await claim(db, { queue: "q", workerId: "w2", leaseSeconds: 30 }), null);
    const { rows } = await db.query<{ state: string; last_error_class: string }>(
      "select state, last_error_class from job where id = $1",
      [id],
    );
    assert.deepEqual(rows[0], { state: "dead_letter", last_error_class: "lease_expired" });
    await db.close();
  });

  test("backoff is exponential, jittered and capped", () => {
    assert.equal(backoffSeconds(1, { random: () => 0.5 }), 2);
    assert.equal(backoffSeconds(4, { random: () => 0.5 }), 16);
    assert.equal(backoffSeconds(30, { random: () => 0.99 }), 3600);
    assert.ok(backoffSeconds(3, { random: () => 0 }) >= 4);
  });

  test("pausing a queue stops new claims; resume continues; anonymous cannot pause", async () => {
    const db = await freshDb();
    await enqueue(db, SYSTEM, { queue: "pausable", kind: "k", idempotencyKey: "p1" });
    await assert.rejects(pauseQueue(db, ANONYMOUS, "pausable", "quota"), AuthorizationError);
    await pauseQueue(db, SYSTEM, "pausable", "daily quota reached");
    assert.equal(await claim(db, { queue: "pausable", workerId: "w", leaseSeconds: 30 }), null);
    await resumeQueue(db, SYSTEM, "pausable");
    assert.ok(await claim(db, { queue: "pausable", workerId: "w", leaseSeconds: 30 }));
    const audits = await db.query("select action from audit_event where object_kind = 'queue' order by id");
    assert.deepEqual(
      audits.rows.map((r) => r.action),
      ["queue.pause", "queue.resume"],
    );
    await db.close();
  });

  test("runOnce: permanent errors fail without retry; unknown kinds fail", async () => {
    const db = await freshDb();
    await enqueue(db, SYSTEM, { queue: "q", kind: "bad", idempotencyKey: "perm" });
    await enqueue(db, SYSTEM, { queue: "q", kind: "mystery", idempotencyKey: "unknown" });
    const handlers = {
      bad: async () => {
        throw new PermanentJobError("malformed payload");
      },
    };
    const r1 = await runOnce(db, { queue: "q", workerId: "w", leaseSeconds: 30, handlers });
    const r2 = await runOnce(db, { queue: "q", workerId: "w", leaseSeconds: 30, handlers });
    assert.deepEqual([r1.status, r2.status], ["failed", "failed"]);
    const { rows } = await db.query<{ state: string }>("select state from job order by id");
    assert.deepEqual(
      rows.map((r) => r.state),
      ["failed", "failed"],
    );
    assert.deepEqual(await runOnce(db, { queue: "q", workerId: "w", leaseSeconds: 30, handlers }), {
      status: "idle",
    });
    await db.close();
  });

  test("runOnce: a handler is told when its lease is lost (M02 review B-M1)", async () => {
    const db = await freshDb();
    const { id } = await enqueue(db, SYSTEM, { queue: "q", kind: "long", idempotencyKey: "abort" });
    let aborted = false;
    const handlers = {
      long: async (_job: unknown, context?: { signal: AbortSignal }) => {
        // Another worker takes the lease (as after an expiry): the next heartbeat fails.
        await db.query("update job set lease_owner = 'other#x' where id = $1", [id]);
        const signal = context?.signal;
        await Promise.race([
          sleep(3000),
          new Promise<void>((r) => signal?.addEventListener("abort", () => r(), { once: true })),
        ]);
        aborted = signal?.aborted ?? false;
        return { result: {} };
      },
    };
    const r = await runOnce(db, {
      queue: "q",
      workerId: "w",
      leaseSeconds: 30,
      heartbeatEveryMs: 50,
      handlers,
    });
    assert.equal(aborted, true, "the signal was aborted on lease loss");
    assert.deepEqual(r, { status: "lease_lost", jobId: id });
    await db.close();
  });

  test("same worker id, stale attempt: the earlier execution cannot complete the later lease (review M1)", async () => {
    const db = await freshDb();
    const { id } = await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "fence" });
    const att1 = await claim(db, { queue: "q", workerId: "host-1", leaseSeconds: 0.3 });
    await sleep(450);
    const att2 = await claim(db, { queue: "q", workerId: "host-1", leaseSeconds: 30 });
    assert.equal(att2?.id, id);
    assert.notEqual(att1?.lease_owner, att2?.lease_owner, "each claim gets its own fencing token");
    assert.equal(await complete(db, id, att1?.lease_owner as string, { by: "attempt-1" }), false);
    assert.equal(await complete(db, id, att2?.lease_owner as string, { by: "attempt-2" }), true);
    const { rows } = await db.query<{ result: unknown }>("select result from job where id = $1", [id]);
    assert.deepEqual(rows[0]?.result, { by: "attempt-2" });
    await db.close();
  });

  test("an expired but not yet reclaimed lease cannot complete (review M1, low)", async () => {
    const db = await freshDb();
    const { id } = await enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "expired" });
    const job = await claim(db, { queue: "q", workerId: "w", leaseSeconds: 0.2 });
    await sleep(350);
    assert.equal(await complete(db, id, job?.lease_owner as string, { late: true }), false);
    await db.close();
  });

  test("enqueue requires job.enqueue and refuses source queues (review M2)", async () => {
    const db = await freshDb();
    await assert.rejects(
      enqueue(db, ANONYMOUS, { queue: "q", kind: "k", idempotencyKey: "anon" }),
      AuthorizationError,
    );
    await assert.rejects(
      enqueue(db, SYSTEM, {
        queue: "source:ex",
        kind: "k",
        idempotencyKey: "bypass",
        payload: { operation: "redistribute" },
      }),
      /enqueueSourceJob/,
    );
    await assert.rejects(
      enqueue(db, SYSTEM, { queue: "q", kind: "k", idempotencyKey: "bypass2", sourceId: "ex" }),
      /enqueueSourceJob/,
    );
    assert.equal((await db.query("select 1 from job")).rows.length, 0);
    await db.close();
  });

  test("kill test: worker process killed mid-job; job re-leased after expiry, effects committed exactly once", async () => {
    const dir = await tempDir("killtest");
    const dataDir = join(dir.path, "pgdata");
    try {
      const setup = await openPglite({ dataDir });
      await migrate(setup);
      await setup.exec("create table effect_probe (job_id int primary key, worker text not null)");
      const { id } = await enqueue(setup, SYSTEM, {
        queue: "harvest",
        kind: "probe",
        idempotencyKey: "kill-1",
      });
      await setup.close();

      const child = spawn(
        process.execPath,
        [join(import.meta.dirname, "fixtures", "claim-and-hang.ts"), dataDir, "harvest", "1"],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      let out = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (c: string) => {
        out += c;
      });
      const deadline = Date.now() + 60_000;
      while (!out.includes("\n") && Date.now() < deadline) await sleep(50);
      const claimed = JSON.parse(out.trim()) as { claimed: number; worker: string };
      assert.equal(claimed.claimed, id, "child claimed the job");
      child.kill("SIGKILL");
      await once(child, "exit");

      const db = await openPglite({ dataDir });
      const before = await db.query<{ state: string; lease_owner: string; attempts: number }>(
        "select state, lease_owner, attempts from job where id = $1",
        [id],
      );
      assert.deepEqual(before.rows[0], { state: "leased", lease_owner: claimed.worker, attempts: 1 });
      await sleep(1200); // lease (1 s) expires
      const outcome = await runOnce(db, {
        queue: "harvest",
        workerId: "survivor",
        leaseSeconds: 30,
        handlers: {
          probe: async () => ({
            result: { done: true },
            effects: async (tx) => {
              await tx.query("insert into effect_probe values ($1, 'survivor')", [id]);
            },
          }),
        },
      });
      assert.deepEqual(outcome, { status: "succeeded", jobId: id });
      const effects = await db.query("select * from effect_probe");
      assert.deepEqual(effects.rows, [{ job_id: id, worker: "survivor" }]);
      const after = await db.query<{ state: string; attempts: number }>(
        "select state, attempts from job where id = $1",
        [id],
      );
      assert.deepEqual(after.rows[0], { state: "succeeded", attempts: 2 });
      await db.close();
    } finally {
      await dir.cleanup();
    }
  });
});
