// Outbox semantics under concurrent publishers, on REAL PostgreSQL (review M9, second part).
// outbox_event.seq is assigned at insert, not at commit, so a transaction that took a lower
// seq can commit after one with a higher seq. This test pins down the guarantee: such an
// event is delivered late (out of seq order), but never lost, because drain selects every
// event without a receipt rather than advancing a seq cursor.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openPostgres } from "../../src/platform/db.ts";
import { drain, type OutboxEvent, publish } from "../../src/platform/outbox.ts";
import { freshDb, PG_URL, pgDatabaseUrl } from "../helpers.ts";

const skip = PG_URL
  ? false
  : "DATABASE_URL unset: start the test database (npm run db:test:up) and set DATABASE_URL to run real-PostgreSQL tests";

test("a lower-seq event committing late is delivered late, not lost [@pg-real]", { skip }, async () => {
  const db = await freshDb();
  try {
    const { rows } = await db.query<{ d: string }>("select current_database() as d");
    const other = await openPostgres({ connectionString: pgDatabaseUrl(rows[0]?.d as string), max: 1 });
    try {
      let releaseSlow: () => void = () => {};
      const gate = new Promise<void>((r) => {
        releaseSlow = r;
      });
      // Transaction A takes the lower seq and stays open; B takes a higher seq and commits first.
      const slow = other.transaction(async (tx) => {
        await publish(tx, "t", "k", "A", {});
        await gate;
      });
      await sleep(100);
      await db.transaction((tx) => publish(tx, "t", "k", "B", {}));
      const seen: string[] = [];
      const handler = async (_tx: unknown, e: OutboxEvent) => {
        seen.push(e.aggregate_id);
      };
      assert.equal(await drain(db, "c", ["t"], handler), 1);
      assert.deepEqual(seen, ["B"], "only the committed event is visible");
      releaseSlow();
      await slow;
      assert.equal(await drain(db, "c", ["t"], handler), 1);
      assert.deepEqual(seen, ["B", "A"], "A arrives late, after B, but is delivered");
      const seqs = await db.query<{ aggregate_id: string; seq: number }>(
        "select aggregate_id, seq::int as seq from outbox_event order by seq",
      );
      assert.deepEqual(
        seqs.rows.map((r) => r.aggregate_id),
        ["A", "B"],
        "A did hold the lower seq",
      );
    } finally {
      await other.close();
    }
  } finally {
    await db.close();
  }
});
