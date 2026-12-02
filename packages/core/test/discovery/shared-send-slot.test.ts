// M03-end review A-M4: a source's rate and concurrency hold across processes. Two transports with
// their own in-process limiters stand in for two processes (the API's federation and a harvest): only
// the shared send slot in the database keeps them together within the approved envelope. Measured at
// a local server, as the source would see it. Each test has a timeout: a slot that is never freed
// must fail the test, not hang it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ConnectorError } from "../../src/discovery/connector.ts";
import {
  buildUserAgent,
  HttpTransport,
  RateLimiter,
  type TransportEvent,
} from "../../src/discovery/http-transport.ts";
import { dailyQuotaHook } from "../../src/discovery/request-quota.ts";
import { paceMarginMs, sharedSendSlot } from "../../src/discovery/shared-send-slot.ts";
import { approveSource, disableSource, importRegistry } from "../../src/discovery/source-registry.ts";
import { testOnlyTransportForSource } from "../../src/discovery/source-transport.ts";
import { type Actor, loadActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { type FaultServer, startFaultServer } from "./fixtures/fault-server.ts";

const RATE = 300; // 200 ms interval
const INTERVAL = 60_000 / RATE;
const UA = buildUserAgent("0.1", "ops@alexandria.example");

let server: FaultServer;
let db: Database;
let admin: Actor;

before(async () => {
  server = await startFaultServer("127.0.0.1", {
    // Holds the response a while, so overlapping requests would show.
    "/slower": (_q, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
      }, 400);
    },
    "/slow": (_q, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
      }, 60);
    },
  });
  db = await freshDb();
  admin = await loadActor(db, await insertPrincipal(db, ["admin"], "admin"));
  await importRegistry(db, admin, "sources:\n- name: Fault Source\n");
  await approve();
});
after(async () => {
  await db?.close();
  await server?.close();
});

async function approve() {
  await approveSource(db, admin, "fault-source", {
    policyUrls: ["https://fault.test/terms"],
    reviewedOn: "2026-12-02",
    reviewer: "test fixture (not a real review)",
    permittedOperations: ["discover"],
    allowedHosts: [`fault.test:${server.port}`],
    rateLimitPerMinute: RATE,
    maxConcurrency: 1,
    dailyRequestBudget: 1000,
  });
}

const LOCAL = {
  schemes: ["http"] as const,
  resolver: async (h: string) => (h === "fault.test" ? ["127.0.0.1"] : Promise.reject(new Error("NXDOMAIN"))),
  addressPolicy: (a: string, p: number) => a === "127.0.0.1" && p === server.port,
};

/**
 * One "process": its own in-process limiter, the database's shared slot (or none, as before A-M4).
 * `taken` collects each start as the database took it.
 */
function processTransport(
  shared: boolean,
  events: TransportEvent[] = [],
  taken: number[] = [],
): HttpTransport {
  const slot = sharedSendSlot(db, "fault-source", { leaseMs: 20_000 });
  return new HttpTransport({
    sourceId: "fault-source",
    userAgent: UA,
    allowedHosts: [`fault.test:${server.port}`],
    limiter: new RateLimiter(RATE, 1),
    maxRetries: 0,
    timeoutMs: 5000,
    observer: (e) => events.push(e),
    beforeRequest: dailyQuotaHook(db, "fault-source"),
    ...(shared
      ? {
          sendSlot: async (deadline?: number) => {
            const s = await slot(deadline);
            if (s) taken.push(s.takenAt);
            return s;
          },
        }
      : {}),
    ...LOCAL,
  });
}

const url = () => `http://fault.test:${server.port}/slow`;

async function twoProcesses(shared: boolean, each: number) {
  const before = server.arrivals.length;
  const taken: number[] = [];
  const a = processTransport(shared, [], taken);
  const b = processTransport(shared, [], taken);
  try {
    await Promise.all([
      ...Array.from({ length: each }, () => a.get(url())),
      ...Array.from({ length: each }, () => b.get(url())),
    ]);
  } finally {
    a.close();
    b.close();
  }
  const arrivals = server.arrivals.slice(before).sort((x, y) => x.at - y.at);
  const gaps = arrivals.slice(1).map((x, i) => x.at - (arrivals[i]?.at ?? 0));
  // Requests in progress at once, from the server's arrival and close times.
  let overlaps = 0;
  for (let i = 1; i < arrivals.length; i++)
    if ((arrivals[i]?.at ?? 0) < (arrivals[i - 1]?.closedAt ?? Number.POSITIVE_INFINITY)) overlaps++;
  // Shortest span of k + 1 consecutive arrivals (k intervals). Arrival stamps share the test's event
  // loop, so under load one stamp can be late by tens of ms and the next single gap look short (D-08;
  // seen here: 190.7 ms at a 200 ms interval in a full verify run that took 14 s for this test).
  // Spans over k intervals bound that error.
  const k = Math.min(10, arrivals.length - 1);
  const minSpan = Math.min(...arrivals.slice(k).map((x, i) => x.at - (arrivals[i]?.at ?? 0)));
  taken.sort((x, y) => x - y);
  const takenGaps = taken.slice(1).map((x, i) => x - (taken[i] ?? 0));
  return {
    n: arrivals.length,
    minGap: Math.min(...gaps),
    k,
    minSpan,
    overlaps,
    taken: taken.length,
    takenGaps,
  };
}

const STEP = INTERVAL + paceMarginMs(INTERVAL);

test("two processes together keep the approved rate and one request at a time (A-M4)", {
  timeout: 20_000,
}, async () => {
  const m = await twoProcesses(true, 6);
  assert.equal(m.n, 12);
  // The shared pace's own guarantee, exactly: every start the database took is at least one interval
  // plus the margin after the previous one, whichever process took it.
  assert.equal(m.taken, 12);
  const minTaken = Math.min(...m.takenGaps);
  assert.ok(minTaken >= STEP - 0.01, `database starts ${minTaken.toFixed(3)} ms apart (step ${STEP} ms)`);
  // As the source sees it: any 11 consecutive arrivals span at least 80% of the 2,000 ms the starts
  // are spaced by (unshared, they arrive two at a time: see the control).
  assert.ok(m.minSpan >= 0.8 * m.k * INTERVAL, `${m.k + 1} arrivals within ${m.minSpan.toFixed(1)} ms`);
  assert.equal(m.overlaps, 0, "never two requests at once");
  console.log(
    `# shared: min database start gap ${minTaken.toFixed(2)} ms; min arrival gap ${m.minGap.toFixed(2)} ms; min ${m.k}-interval span ${m.minSpan.toFixed(1)} ms`,
  );
});

test("control: without the shared slot, two in-process limiters exceed the envelope together", {
  timeout: 20_000,
}, async () => {
  // What A-M4 found: each process kept its own envelope, so together they did not.
  const m = await twoProcesses(false, 4);
  assert.equal(m.n, 8);
  assert.ok(m.minGap < INTERVAL / 2, `closest sends ${m.minGap.toFixed(1)} ms apart`);
  // The span check the shared test relies on catches it too.
  assert.ok(m.minSpan < 0.8 * m.k * INTERVAL, `${m.k + 1} arrivals spread over ${m.minSpan.toFixed(1)} ms`);
});

test("transports built from the registry take the shared slot", { timeout: 20_000 }, async () => {
  await db.query("delete from source_send_pace where source_id = 'fault-source'");
  const t = await testOnlyTransportForSource(db, "fault-source", { userAgent: UA, maxRetries: 0 }, LOCAL);
  try {
    await t.get(url());
  } finally {
    t.close();
  }
  const pace = await db.query<{ ahead: boolean }>(
    "select next_start > clock_timestamp() as ahead from source_send_pace where source_id = 'fault-source'",
  );
  assert.equal(pace.rows[0]?.ahead, true, "the request moved the shared next start");
  const held = await db.query(
    "select 1 from source_send_slot where source_id = 'fault-source' and holder is not null",
  );
  assert.equal(held.rows.length, 0, "the slot was given back after the response");
});

test("a slot held by a process that died blocks the source only until its lease ends", {
  timeout: 20_000,
}, async () => {
  await db.query(
    `update source_send_slot set holder = 'dead process', held_until = clock_timestamp() + interval '700 milliseconds'
      where source_id = 'fault-source' and slot = 0`,
  );
  const events: TransportEvent[] = [];
  const t = processTransport(true, events);
  const t0 = performance.now();
  try {
    await t.get(url());
  } finally {
    t.close();
  }
  const waited = performance.now() - t0;
  assert.ok(waited >= 600, `waited ${waited.toFixed(0)} ms for the lease`);
  assert.ok(waited < 3000, `but not much longer (${waited.toFixed(0)} ms)`);
});

test("a request still waiting for the shared slot past its deadline is not sent, and its unit is refunded", {
  timeout: 20_000,
}, async () => {
  const used = async () =>
    (
      await db.query<{ requests: number }>(
        "select requests from source_request_day where source_id = 'fault-source' and day = (now() at time zone 'utc')::date",
      )
    ).rows[0]?.requests ?? 0;
  await db.query(
    `update source_send_slot set holder = 'other process', held_until = clock_timestamp() + interval '10 seconds'
      where source_id = 'fault-source' and slot = 0`,
  );
  const events: TransportEvent[] = [];
  const t = processTransport(true, events);
  const before = { used: await used(), arrivals: server.arrivals.length };
  try {
    await assert.rejects(
      t.get(url(), { deadline: performance.now() + 300 }),
      (e: unknown) => e instanceof ConnectorError && /ran out before it could be sent/.test(e.message),
    );
  } finally {
    t.close();
  }
  assert.equal(server.arrivals.length, before.arrivals, "nothing reached the source");
  assert.equal(events.filter((e) => e.type === "request").length, 0);
  assert.equal(await used(), before.used, "the reserved unit was given back");
  await db.query(
    "update source_send_slot set holder = null, held_until = null where source_id = 'fault-source'",
  );

  // The same when the slot is free but the next start is past the deadline.
  await db.query(
    "update source_send_pace set next_start = clock_timestamp() + interval '5 seconds' where source_id = 'fault-source'",
  );
  const t2 = processTransport(true);
  try {
    await assert.rejects(
      t2.get(url(), { deadline: performance.now() + 300 }),
      /ran out before it could be sent/,
    );
  } finally {
    t2.close();
  }
  assert.equal(server.arrivals.length, before.arrivals);
  assert.equal(await used(), before.used);
  await db.query(
    "update source_send_pace set next_start = clock_timestamp() where source_id = 'fault-source'",
  );
});

test("registry transports in two processes hold the slot for the whole request (re-audit S2a)", {
  timeout: 20_000,
}, async () => {
  // Each transport has its own in-process limiter, as in two processes; responses take 400 ms, longer
  // than the 200 ms interval, so a slot whose lease ended before the response would let the other
  // process send while the first request is still in progress.
  await db.query(
    "update source_send_pace set next_start = clock_timestamp() where source_id = 'fault-source'",
  );
  const before = server.arrivals.length;
  const make = () =>
    testOnlyTransportForSource(
      db,
      "fault-source",
      { userAgent: UA, maxRetries: 0, timeoutMs: 5000 },
      { ...LOCAL, limiter: new RateLimiter(RATE, 1) },
    );
  const a = await make();
  const b = await make();
  const slow = `http://fault.test:${server.port}/slower`;
  try {
    await Promise.all([a.get(slow), a.get(slow), b.get(slow), b.get(slow)]);
  } finally {
    a.close();
    b.close();
  }
  const arrivals = server.arrivals.slice(before).sort((x, y) => x.at - y.at);
  assert.equal(arrivals.length, 4);
  let overlaps = 0;
  for (let i = 1; i < arrivals.length; i++)
    if ((arrivals[i]?.at ?? 0) < (arrivals[i - 1]?.closedAt ?? Number.POSITIVE_INFINITY)) overlaps++;
  assert.equal(overlaps, 0, "two requests in progress at once");
});

test("a request waiting for its start is refused once the source is disabled, not sent (re-audit N8)", {
  timeout: 20_000,
}, async () => {
  await db.query(
    "update source_send_pace set next_start = clock_timestamp() + interval '800 milliseconds' where source_id = 'fault-source'",
  );
  const t = processTransport(true);
  const before = server.arrivals.length;
  try {
    const p = t.get(url());
    await sleep(200);
    await disableSource(db, admin, "fault-source", "kill switch during the start wait (test)");
    await assert.rejects(p, /fault-source is disabled; only approved sources may be contacted/);
  } finally {
    t.close();
  }
  await sleep(800);
  assert.equal(server.arrivals.length, before, "nothing was sent");
  await approve();
  await db.query(
    "update source_send_pace set next_start = clock_timestamp() where source_id = 'fault-source'",
  );
});

test("without a shared slot, a request whose deadline passes while it waits for the in-process limiter is not sent (re-audit S4)", {
  timeout: 20_000,
}, async () => {
  const t = new HttpTransport({
    sourceId: "fault-source",
    userAgent: UA,
    allowedHosts: [`fault.test:${server.port}`],
    limiter: new RateLimiter(60, 1), // the next start is 1,000 ms after the first
    maxRetries: 0,
    timeoutMs: 5000,
    ...LOCAL,
  });
  const before = server.arrivals.length;
  try {
    await t.get(url());
    await assert.rejects(
      t.get(url(), { deadline: performance.now() + 200 }),
      /ran out before it could be sent/,
    );
  } finally {
    t.close();
  }
  await sleep(1200);
  assert.equal(server.arrivals.length, before + 1, "only the first request was sent");
});

test("a request waiting for the shared slot is refused once the source is disabled", {
  timeout: 20_000,
}, async () => {
  await db.query(
    `update source_send_slot set holder = 'other process', held_until = clock_timestamp() + interval '10 seconds'
      where source_id = 'fault-source' and slot = 0`,
  );
  const t = processTransport(true);
  const before = server.arrivals.length;
  try {
    const p = t.get(url());
    await sleep(100);
    await disableSource(db, admin, "fault-source", "kill switch while waiting (test)");
    await assert.rejects(p, /fault-source is disabled; only approved sources may be contacted/);
  } finally {
    t.close();
  }
  assert.equal(server.arrivals.length, before, "nothing was sent");
  await db.query(
    "update source_send_slot set holder = null, held_until = null where source_id = 'fault-source'",
  );
  await approve();
});
