// M01-T07 / M01-T12 acceptance on REAL PostgreSQL (multi-connection). PGlite is
// single-connection and cannot prove SKIP LOCKED safety under contention (ADR-003),
// so without DATABASE_URL these tests report SKIPPED, never PASS (M01-T12 acceptance).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { claim, enqueue, pauseQueue, resumeQueue, runOnce } from "../../src/compute/jobs.ts";
import { systemActor } from "../../src/identity/authz.ts";
import { type Database, openPostgres } from "../../src/platform/db.ts";
import { freshDb, PG_URL, pgDatabaseUrl } from "../helpers.ts";

const skip = PG_URL
  ? false
  : "DATABASE_URL unset: start the test database (npm run db:test:up) and set DATABASE_URL to run real-PostgreSQL tests";
const SYSTEM = systemActor("system:test");
/** Each test skips individually so the run summary counts them as skipped. */
const pgTest = (name: string, fn: () => Promise<void>) => test(name, { skip }, fn);

async function urlOf(db: Database): Promise<string> {
  const { rows } = await db.query<{ d: string }>("select current_database() as d");
  return pgDatabaseUrl(rows[0]?.d as string);
}

describe("durable jobs on real PostgreSQL [@pg-real]", () => {
  pgTest("4 concurrent workers × 1,000 jobs: 0 double-claims, 0 lost jobs", async () => {
    const db = await freshDb();
    const JOBS = 1000;
    const WORKERS = 4;
    try {
      await db.exec(`
        create table claim_log (job_id bigint not null, worker text not null, at timestamptz not null default clock_timestamp());
        create table effect_probe (job_id bigint primary key, worker text not null);`);
      for (let i = 0; i < JOBS; i++) {
        await enqueue(db, SYSTEM, { queue: "contention", kind: "probe", idempotencyKey: `c-${i}` });
      }
      const url = await urlOf(db);
      // One pool of one connection per worker: real, independent sessions contending on the same rows.
      const pools = await Promise.all(
        Array.from({ length: WORKERS }, (_, w) =>
          openPostgres({ connectionString: url, max: 1, applicationName: `worker-${w}` }),
        ),
      );
      try {
        const processed = await Promise.all(
          pools.map(async (pool, w) => {
            const workerId = `worker-${w}`;
            let n = 0;
            for (;;) {
              const outcome = await runOnce(pool, {
                queue: "contention",
                workerId,
                leaseSeconds: 30,
                handlers: {
                  probe: async (job) => {
                    // Logged outside the completion transaction: every claim that reached a handler.
                    await pool.query("insert into claim_log(job_id, worker) values ($1, $2)", [
                      job.id,
                      workerId,
                    ]);
                    if (job.id % 7 === 0) await sleep(1); // vary timing to interleave workers
                    return {
                      result: { workerId },
                      effects: async (tx) => {
                        await tx.query("insert into effect_probe values ($1, $2)", [job.id, workerId]);
                      },
                    };
                  },
                },
              });
              if (outcome.status === "idle") return n;
              assert.equal(outcome.status, "succeeded", `${workerId}: ${JSON.stringify(outcome)}`);
              n++;
            }
          }),
        );
        const q = async <T>(sql: string) => (await db.query<T>(sql)).rows[0] as T;
        const claims = await q<{ total: number; distinct_jobs: number }>(
          "select count(*)::int as total, count(distinct job_id)::int as distinct_jobs from claim_log",
        );
        const jobs = await q<{ succeeded: number; max_attempts: number; other: number }>(
          `select count(*) filter (where state = 'succeeded')::int as succeeded,
                  max(attempts)::int as max_attempts,
                  count(*) filter (where state <> 'succeeded')::int as other from job`,
        );
        const effects = await q<{ n: number }>("select count(*)::int as n from effect_probe");
        assert.equal(claims.total, JOBS, "0 double-claims: every job reached a handler exactly once");
        assert.equal(claims.distinct_jobs, JOBS, "0 lost jobs");
        assert.deepEqual(jobs, { succeeded: JOBS, max_attempts: 1, other: 0 });
        assert.equal(effects.n, JOBS, "exactly one committed effect per job");
        assert.equal(
          processed.reduce((a, b) => a + b, 0),
          JOBS,
        );
        for (const [w, n] of processed.entries()) assert.ok(n > 0, `worker-${w} took part (processed ${n})`);
        console.log(`contention: per-worker jobs ${JSON.stringify(processed)}`);
      } finally {
        await Promise.all(pools.map((p) => p.close()));
      }
    } finally {
      await db.close();
    }
  });

  pgTest(
    "kill test on PostgreSQL: worker killed mid-job, job re-leased after expiry, effect committed once",
    async () => {
      const db = await freshDb();
      try {
        await db.exec("create table effect_probe (job_id bigint primary key, worker text not null)");
        const { id } = await enqueue(db, SYSTEM, {
          queue: "harvest",
          kind: "probe",
          idempotencyKey: "kill-pg",
        });
        const child = spawn(
          process.execPath,
          [join(import.meta.dirname, "fixtures", "claim-and-hang.ts"), await urlOf(db), "harvest", "1"],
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
        assert.equal(claimed.claimed, id);
        child.kill("SIGKILL");
        await once(child, "exit");
        assert.equal(
          await claim(db, { queue: "harvest", workerId: "early", leaseSeconds: 30 }),
          null,
          "lease still held",
        );
        await sleep(1200);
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
        assert.deepEqual((await db.query("select * from effect_probe")).rows, [
          { job_id: id, worker: "survivor" },
        ]);
        const { rows } = await db.query("select state, attempts from job where id = $1", [id]);
        assert.deepEqual(rows[0], { state: "succeeded", attempts: 2 });
      } finally {
        await db.close();
      }
    },
  );

  pgTest("pausing a queue stops claims from other sessions immediately; resume continues", async () => {
    const db = await freshDb();
    try {
      for (let i = 0; i < 5; i++)
        await enqueue(db, SYSTEM, { queue: "p", kind: "k", idempotencyKey: `p-${i}` });
      const other = await openPostgres({ connectionString: await urlOf(db), max: 1 });
      try {
        assert.ok(await claim(other, { queue: "p", workerId: "w", leaseSeconds: 30 }));
        await pauseQueue(db, SYSTEM, "p", "operator kill switch");
        assert.equal(await claim(other, { queue: "p", workerId: "w", leaseSeconds: 30 }), null);
        await resumeQueue(db, SYSTEM, "p");
        assert.ok(await claim(other, { queue: "p", workerId: "w", leaseSeconds: 30 }));
      } finally {
        await other.close();
      }
    } finally {
      await db.close();
    }
  });
});
