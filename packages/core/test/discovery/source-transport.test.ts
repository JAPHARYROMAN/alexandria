// M02-T03: transports are built only for approved sources, from the approved policy.
// M02 review (B-M3, B-L6, A-L6): the daily quota counts every HTTP request, a source needs an
// approved daily budget, and production callers cannot widen the transport policy.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { isPublicAddress } from "../../src/discovery/address-policy.ts";
import { ConnectorError } from "../../src/discovery/connector.ts";
import { buildUserAgent, type TransportEvent } from "../../src/discovery/http-transport.ts";
import { approveSource, disableSource, importRegistry } from "../../src/discovery/source-registry.ts";
import {
  type SourceTransportOptions,
  type TestTransportOverrides,
  testOnlyTransportForSource,
  transportForSource,
} from "../../src/discovery/source-transport.ts";
import { loadActor } from "../../src/identity/authz.ts";
import type { Sql } from "../../src/platform/db.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { type FaultServer, startFaultServer } from "./fixtures/fault-server.ts";

let server: FaultServer;
before(async () => {
  server = await startFaultServer("127.0.0.1", {
    "/always-503": (_q, res) => {
      res.writeHead(503);
      res.end("unavailable");
    },
  });
});
after(async () => {
  await server.close();
});

const UA = buildUserAgent("0.1", "ops@alexandria.example");

async function setup() {
  const db = await freshDb();
  const admin = await loadActor(db, await insertPrincipal(db, ["admin"], "admin"));
  await importRegistry(db, admin, "sources:\n- name: Fault Source\n");
  return { db, admin };
}

async function approve(
  db: Sql,
  admin: Awaited<ReturnType<typeof setup>>["admin"],
  over: { allowedHosts?: string[]; rateLimitPerMinute?: number; dailyRequestBudget?: number | null } = {},
) {
  await approveSource(db, admin, "fault-source", {
    policyUrls: ["https://fault.test/terms"],
    reviewedOn: "2026-12-01",
    reviewer: "test fixture (not a real review)",
    permittedOperations: ["discover"],
    allowedHosts: over.allowedHosts ?? [`fault.test:${server.port}`],
    rateLimitPerMinute: over.rateLimitPerMinute ?? 600,
    maxConcurrency: 1,
    ...(over.dailyRequestBudget === null ? {} : { dailyRequestBudget: over.dailyRequestBudget ?? 1000 }),
  });
}

function testOptions(events: TransportEvent[] = []): SourceTransportOptions {
  return { userAgent: UA, observer: (e: TransportEvent) => events.push(e), backoffBaseMs: 1 };
}

const LOCAL: TestTransportOverrides = {
  schemes: ["http"],
  resolver: async (h: string) => (h === "fault.test" ? ["127.0.0.1"] : Promise.reject(new Error("NXDOMAIN"))),
  addressPolicy: (a: string, p: number) => (a === "127.0.0.1" && p === server.port) || isPublicAddress(a),
};

const local = (db: Sql, id: string, events: TransportEvent[] = []) =>
  testOnlyTransportForSource(db, id, testOptions(events), LOCAL);

async function refused(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  await assert.rejects(
    p,
    (e: unknown) => e instanceof ConnectorError && e.errorClass === "policy" && pattern.test(e.message),
  );
}

const usedToday = async (db: Sql) =>
  (
    await db.query<{ requests: number }>(
      "select requests from source_request_day where source_id = 'fault-source' and day = (now() at time zone 'utc')::date",
    )
  ).rows[0]?.requests ?? 0;

describe("transportForSource (M02-T03)", () => {
  test("unknown, candidate and disabled sources get no transport", async () => {
    const { db, admin } = await setup();
    await refused(local(db, "nope"), /unknown source/);
    await refused(local(db, "fault-source"), /is candidate/);
    await approve(db, admin);
    await disableSource(db, admin, "fault-source", "test");
    await refused(local(db, "fault-source"), /is disabled/);
    await db.close();
  });

  test("an approved source gets exactly its approved allowlist and rate", async () => {
    const { db, admin } = await setup();
    await approve(db, admin);
    const events: TransportEvent[] = [];
    const t = await local(db, "fault-source", events);
    try {
      const res = await t.get(`http://fault.test:${server.port}/echo-headers`);
      assert.equal(res.status, 200);
      assert.equal(JSON.parse(new TextDecoder().decode(res.body))["user-agent"], UA);
      await refused(t.get(`http://other.test:${server.port}/ok`), /not in the source allowlist/);
      // Two more requests are spaced by the approved 600/min (100 ms).
      const before = server.arrivals.length;
      await t.get(`http://fault.test:${server.port}/ok`);
      await t.get(`http://fault.test:${server.port}/ok`);
      const [a, b] = server.arrivals.slice(before);
      assert.ok(a && b && b.at - a.at >= 99, `gap ${(b?.at ?? 0) - (a?.at ?? 0)} ms`);
    } finally {
      t.close();
    }
    await db.close();
  });

  test("without an operator contact no transport is built (B-05)", async () => {
    const { db, admin } = await setup();
    await approve(db, admin, { allowedHosts: ["fault.test"], rateLimitPerMinute: 60 });
    const saved = process.env.ALEXANDRIA_HTTP_CONTACT;
    delete process.env.ALEXANDRIA_HTTP_CONTACT;
    try {
      await refused(transportForSource(db, "fault-source"), /ALEXANDRIA_HTTP_CONTACT/);
    } finally {
      if (saved !== undefined) process.env.ALEXANDRIA_HTTP_CONTACT = saved;
    }
    await db.close();
  });

  test("a source without an approved daily request budget gets no transport (M02 review B-L6)", async () => {
    const { db, admin } = await setup();
    await approve(db, admin, { dailyRequestBudget: null });
    await refused(local(db, "fault-source"), /no approved daily request budget/);
    await db.close();
  });

  test("production options cannot widen scheme, resolver or address policy (M02 review A-L6)", async () => {
    const { db, admin } = await setup();
    await approve(db, admin);
    // Widening keys passed to the production factory are ignored: plain HTTP stays refused.
    const widened = {
      ...testOptions(),
      schemes: ["http"],
      resolver: LOCAL.resolver,
      addressPolicy: LOCAL.addressPolicy,
    } as SourceTransportOptions;
    const t = await transportForSource(db, "fault-source", widened);
    try {
      await refused(t.get(`http://fault.test:${server.port}/ok`), /scheme http: not allowed/);
      assert.equal(await usedToday(db), 0, "a refused request reserves no quota");
    } finally {
      t.close();
    }
    await db.close();
  });
});

describe("daily request quota per HTTP request (M02 review B-M3)", () => {
  test("every attempt of a retried request and every redirect hop takes one unit", async () => {
    const { db, admin } = await setup();
    await approve(db, admin);
    const t = await local(db, "fault-source");
    try {
      const before = server.hits("/always-503");
      const res = await t.get(`http://fault.test:${server.port}/always-503`);
      assert.equal(res.status, 503);
      assert.equal(server.hits("/always-503") - before, 4, "1 attempt + 3 retries reached the server");
      assert.equal(await usedToday(db), 4);
      await t.get(
        `http://fault.test:${server.port}/redirect?to=${encodeURIComponent(`http://fault.test:${server.port}/ok`)}`,
      );
      assert.equal(await usedToday(db), 6, "the redirect and its target: 2 requests, 2 units");
    } finally {
      t.close();
    }
    await db.close();
  });

  test("at the ceiling the next request is refused before anything is sent, mid-retry included", async () => {
    const { db, admin } = await setup();
    await approve(db, admin, { dailyRequestBudget: 2 });
    const t = await local(db, "fault-source");
    try {
      const before = server.hits("/always-503");
      await refused(
        t.get(`http://fault.test:${server.port}/always-503`),
        /^daily request budget reached for source fault-source \(2 of 2 on \d{4}-\d{2}-\d{2} UTC\)$/,
      );
      assert.equal(server.hits("/always-503") - before, 2, "the third attempt was never sent");
      const okBefore = server.hits("/ok");
      await refused(t.get(`http://fault.test:${server.port}/ok`), /daily request budget reached/);
      assert.equal(server.hits("/ok"), okBefore);
      assert.equal(await usedToday(db), 2);
    } finally {
      t.close();
    }
    await db.close();
  });

  test("a transport built while the source was approved sends nothing once it is disabled", async () => {
    const { db, admin } = await setup();
    await approve(db, admin);
    const t = await local(db, "fault-source");
    try {
      await t.get(`http://fault.test:${server.port}/ok`);
      assert.equal(await usedToday(db), 1);
      await disableSource(db, admin, "fault-source", "kill switch (test)");
      const before = server.hits("/ok");
      await refused(
        t.get(`http://fault.test:${server.port}/ok`),
        /^source fault-source is disabled; only approved sources may be contacted$/,
      );
      assert.equal(server.hits("/ok"), before, "nothing was sent");
      assert.equal(await usedToday(db), 1, "no unit was reserved");
    } finally {
      t.close();
    }
    await db.close();
    // The same when the source is disabled before its first request of the day.
    const fresh = await setup();
    await approve(fresh.db, fresh.admin);
    const t2 = await local(fresh.db, "fault-source");
    try {
      await disableSource(fresh.db, fresh.admin, "fault-source", "kill switch (test)");
      const before = server.hits("/ok");
      await refused(t2.get(`http://fault.test:${server.port}/ok`), /^source fault-source is disabled;/);
      assert.equal(server.hits("/ok"), before, "nothing was sent");
      assert.equal(await usedToday(fresh.db), 0, "no unit was reserved");
    } finally {
      t2.close();
    }
    await fresh.db.close();
  });
});
