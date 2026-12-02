// M03-end re-audit of the A-H1 fix: rights changes applied before each read must stay applied
// whatever the consumer loop is doing at the time (N1), must include merges and splits (N2), must
// all be applied (S1), must never be served unapplied (N5), and must not hold a request for long (N7).
// The races need two database connections, so those tests run on PostgreSQL only.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { createApiServer } from "../../src/api/http.ts";
import { mergeWorks } from "../../src/catalogue/identity-resolution.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { type Actor, loadActor } from "../../src/identity/authz.ts";
import { type Database, openPostgres } from "../../src/platform/db.ts";
import { publish } from "../../src/platform/outbox.ts";
import {
  applyRecordedRightsChanges,
  RightsNotAppliedError,
  runSearchConsumerCycle,
  SEARCH_WRITER_LOCK,
} from "../../src/search/documents.ts";
import { search } from "../../src/search/query.ts";
import { freshDb, freshPostgres, insertPrincipal, PG_URL } from "../helpers.ts";

const PG_ONLY = { skip: PG_URL ? false : "needs DATABASE_URL (two connections)", timeout: 30_000 };

async function adminOf(db: Database): Promise<Actor> {
  return loadActor(db, await insertPrincipal(db, ["admin", "reviewer"], "founder (test)"));
}

function rights(db: Database, admin: Actor) {
  const decide = (kind: "work" | "edition", id: string, decision: "granted" | "denied") =>
    recordRightsDecision(db, admin, {
      object: { kind, id },
      action: "index_metadata",
      decision,
      basis: `test: ${decision}`,
    });
  return {
    grant: (k: "work" | "edition", id: string) => decide(k, id, "granted"),
    deny: (id: string) => decide("edition", id, "denied"),
  };
}

/** A granted work with one granted edition carrying `isbn`. */
async function workWithEdition(db: Database, admin: Actor, title: string, isbn: string) {
  const { grant } = rights(db, admin);
  const work = await createWork(db, admin, { title });
  const edition = await createEdition(db, admin, {
    workId: work,
    title: `${title}, the edition`,
    identifiers: [{ type: "isbn13", value: isbn }],
  });
  await grant("work", work);
  await grant("edition", edition);
  return { work, edition, isbn };
}

async function api(db: Database) {
  const server = createApiServer({ db, log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  return {
    async search(
      q: string,
    ): Promise<{ status: number; matches: number | undefined; code: string | undefined }> {
      const res = await fetch(`${base}/search?q=${encodeURIComponent(q)}`);
      const body = (await res.json()) as { total_matches?: number; error?: { code: string } };
      return { status: res.status, matches: body.total_matches, code: body.error?.code };
    },
    async work(id: string): Promise<number> {
      return (await fetch(`${base}/works/${id}`)).status;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const matches = async (db: Database, q: string) => (await search(db, { q })).total_matches;

test("every pending rights change is applied before the read, not only the first batch (re-audit S1)", async () => {
  const db = await freshDb();
  try {
    const admin = await adminOf(db);
    const isbns = ["9780306406157", "9781861972712", "9780140449136"];
    const items = [];
    for (const [i, isbn] of isbns.entries())
      items.push(await workWithEdition(db, admin, `Batch work ${i}`, isbn));
    await runSearchConsumerCycle(db);
    for (const isbn of isbns) assert.equal(await matches(db, isbn), 1);
    for (const { edition } of items) await rights(db, admin).deny(edition);
    const r = await applyRecordedRightsChanges(db, { batch: 1 });
    assert.equal(r.events, 3);
    for (const isbn of isbns) assert.equal(await matches(db, isbn), 0, `${isbn} still served`);
  } finally {
    await db.close();
  }
});

test("a merge is applied before the read: the merged work's document does not outlive it (re-audit N2)", async () => {
  const db = await freshDb();
  const http = await api(db);
  try {
    const admin = await adminOf(db);
    const isbn = "9780306406157";
    const merged = await workWithEdition(db, admin, "Duplicate record of a treatise", isbn);
    const survivor = await createWork(db, admin, { title: "A treatise" });
    await rights(db, admin).grant("work", survivor);
    await runSearchConsumerCycle(db);
    // The edition moves to the survivor with the merge, and is then denied: no cycle runs.
    await mergeWorks(db, admin, survivor, merged.work, "test: same work");
    await rights(db, admin).deny(merged.edition);
    assert.deepEqual(await http.search(isbn), { status: 200, matches: 0, code: undefined });
    assert.equal(await http.work(merged.work), 404, "the merged work's passport is not served");
  } finally {
    await http.close();
    await db.close();
  }
});

test("a rights event that cannot be applied stops the search answering, and is never dead-lettered (re-audit N5)", async () => {
  const db = await freshDb();
  const http = await api(db);
  const logged = console.error;
  console.error = () => {}; // the API logs each refusal
  try {
    const admin = await adminOf(db);
    const isbn = "9780306406157";
    await workWithEdition(db, admin, "Served until the bad event", isbn);
    await runSearchConsumerCycle(db);
    assert.equal((await http.search(isbn)).matches, 1);
    const bad = await db.transaction((tx) => publish(tx, "rights.decided", "no_such_kind", "x", {}));
    await assert.rejects(applyRecordedRightsChanges(db), RightsNotAppliedError);
    assert.deepEqual(await http.search(isbn), { status: 503, matches: undefined, code: "unavailable" });
    // The consumer loop retries it more times than it would before dead-lettering (5): it stays.
    for (let i = 0; i < 7; i++) await runSearchConsumerCycle(db);
    const receipts = await db.query("select 1 from consumer_receipt where event_id = $1", [bad]);
    assert.equal(receipts.rows.length, 0, "not dead-lettered");
    assert.equal((await http.search(isbn)).status, 503, "still refused");
  } finally {
    console.error = logged;
    await http.close();
    await db.close();
  }
});

describe("on PostgreSQL, with the consumer loop running at the same time", PG_ONLY, () => {
  test("a denial the API applied is not undone by a loop batch that started before it (re-audit N1)", async () => {
    const { db, url } = await freshPostgres({ max: 6 });
    const other = await openPostgres({ connectionString: url, max: 1 });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const admin = await adminOf(db);
      // Two works with pending events; the batch writes them in work id order and is held at the
      // first. The second work's edition is denied while the batch is held.
      const a = await workWithEdition(db, admin, "Alpha work", "9781861972712");
      const b = await workWithEdition(db, admin, "Beta work", "9780306406157");
      const [first, second] = a.work < b.work ? [a, b] : [b, a];
      const denied = second;
      const deniedIsbn = second.isbn;
      await runSearchConsumerCycle(db);
      await db.transaction(async (tx) => {
        await publish(tx, "work.changed", "work", first.work, { change: "updated" });
        await publish(tx, "work.changed", "work", second.work, { change: "updated" });
      });
      const holding = other.transaction(async (tx) => {
        await tx.query("select 1 from search_document where work_id = $1 for update", [first.work]);
        await held;
      });
      await sleep(100);
      const cycle = runSearchConsumerCycle(db); // the loop's batch: started, now held
      await sleep(300);
      await rights(db, admin).deny(denied.edition);
      const applying = applyRecordedRightsChanges(db, { waitMs: 10_000 }); // a request arrives
      await sleep(300);
      release();
      await holding;
      await cycle;
      await applying;
      assert.equal(await matches(db, deniedIsbn), 0, "denied edition served after the batch");
      await runSearchConsumerCycle(db);
      await applyRecordedRightsChanges(db);
      assert.equal(await matches(db, deniedIsbn), 0, "denied edition served after another cycle");
    } finally {
      release();
      await other.close();
      await db.close();
    }
  });

  test("a loop batch waiting for the writer lock evaluates rights when it gets it, not when it started (re-audit N1)", async () => {
    const { db, url } = await freshPostgres({ max: 6 });
    const other = await openPostgres({ connectionString: url, max: 1 });
    const third = await openPostgres({ connectionString: url, max: 1 });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const admin = await adminOf(db);
      const isbn = "9780306406157";
      const w = await workWithEdition(db, admin, "Gamma work", isbn);
      await runSearchConsumerCycle(db);
      await db.transaction((tx) => publish(tx, "work.changed", "work", w.work, { change: "updated" }));
      // The cycle's time pass would re-evaluate the work afterwards (the denial's decided_at falls in
      // its window) and hide what the batch wrote, so it is held at its consumer-state row: the
      // documents are read between the batch and the time pass.
      const holdingState = third.transaction(async (tx) => {
        await tx.query("select 1 from search_consumer_state where consumer = 'search-document' for update");
        await held;
      });
      await other.query("select pg_advisory_lock($1)", [SEARCH_WRITER_LOCK]);
      const cycle = runSearchConsumerCycle(db); // its transaction starts, then waits for the lock
      await sleep(300);
      await rights(db, admin).deny(w.edition); // recorded after the batch's transaction started
      await other.query("select pg_advisory_unlock($1)", [SEARCH_WRITER_LOCK]);
      await sleep(500); // the batches commit; the time pass waits for the consumer-state row
      // The batch delivered the denial with the work's event; its document must reflect it.
      assert.equal(await matches(db, isbn), 0, "the batch evaluated rights before the denial");
      release();
      await holdingState;
      await cycle;
      await applyRecordedRightsChanges(db);
      assert.equal(await matches(db, isbn), 0);
    } finally {
      release();
      await third.close();
      await other.close();
      await db.close();
    }
  });

  test("a request waits at most a few seconds for the writer lock, then answers 503 (re-audit N7)", async () => {
    const { db, url } = await freshPostgres({ max: 6 });
    const other = await openPostgres({ connectionString: url, max: 1 });
    const http = await api(db);
    const logged = console.error;
    console.error = () => {};
    try {
      const admin = await adminOf(db);
      const isbn = "9780306406157";
      const w = await workWithEdition(db, admin, "Delta work", isbn);
      await runSearchConsumerCycle(db);
      await other.query("select pg_advisory_lock($1)", [SEARCH_WRITER_LOCK]); // a long batch
      await rights(db, admin).deny(w.edition);
      const t0 = performance.now();
      const r = await http.search(isbn);
      const ms = performance.now() - t0;
      assert.deepEqual(r, { status: 503, matches: undefined, code: "unavailable" });
      assert.ok(ms < 6000, `answered after ${ms.toFixed(0)} ms`);
      await other.query("select pg_advisory_unlock($1)", [SEARCH_WRITER_LOCK]);
      assert.deepEqual(await http.search(isbn), { status: 200, matches: 0, code: undefined });
    } finally {
      console.error = logged;
      await http.close();
      await other.close();
      await db.close();
    }
  });
});
