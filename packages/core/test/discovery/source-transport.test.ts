// M02-T03: transports are built only for approved sources, from the approved policy.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { isPublicAddress } from "../../src/discovery/address-policy.ts";
import { ConnectorError } from "../../src/discovery/connector.ts";
import { buildUserAgent, type TransportEvent } from "../../src/discovery/http-transport.ts";
import { approveSource, disableSource, importRegistry } from "../../src/discovery/source-registry.ts";
import { transportForSource } from "../../src/discovery/source-transport.ts";
import { loadActor } from "../../src/identity/authz.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { type FaultServer, startFaultServer } from "./fixtures/fault-server.ts";

let server: FaultServer;
before(async () => {
  server = await startFaultServer("127.0.0.1");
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

function testOptions(events: TransportEvent[] = []) {
  return {
    userAgent: UA,
    schemes: ["http"] as const,
    resolver: async (h: string) =>
      h === "fault.test" ? ["127.0.0.1"] : Promise.reject(new Error("NXDOMAIN")),
    addressPolicy: (a: string, p: number) => (a === "127.0.0.1" && p === server.port) || isPublicAddress(a),
    observer: (e: TransportEvent) => events.push(e),
  };
}

async function refused(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  await assert.rejects(
    p,
    (e: unknown) => e instanceof ConnectorError && e.errorClass === "policy" && pattern.test(e.message),
  );
}

describe("transportForSource (M02-T03)", () => {
  test("unknown, candidate and disabled sources get no transport", async () => {
    const { db, admin } = await setup();
    await refused(transportForSource(db, "nope", testOptions()), /unknown source/);
    await refused(transportForSource(db, "fault-source", testOptions()), /is candidate/);
    await approveSource(db, admin, "fault-source", {
      policyUrls: ["https://fault.test/terms"],
      reviewedOn: "2026-12-01",
      reviewer: "test fixture (not a real review)",
      permittedOperations: ["discover"],
      allowedHosts: [`fault.test:${server.port}`],
      rateLimitPerMinute: 600,
      maxConcurrency: 1,
    });
    await disableSource(db, admin, "fault-source", "test");
    await refused(transportForSource(db, "fault-source", testOptions()), /is disabled/);
    await db.close();
  });

  test("an approved source gets exactly its approved allowlist and rate", async () => {
    const { db, admin } = await setup();
    await approveSource(db, admin, "fault-source", {
      policyUrls: ["https://fault.test/terms"],
      reviewedOn: "2026-12-01",
      reviewer: "test fixture (not a real review)",
      permittedOperations: ["discover"],
      allowedHosts: [`fault.test:${server.port}`],
      rateLimitPerMinute: 600,
      maxConcurrency: 1,
    });
    const events: TransportEvent[] = [];
    const t = await transportForSource(db, "fault-source", testOptions(events));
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
    await approveSource(db, admin, "fault-source", {
      policyUrls: ["https://fault.test/terms"],
      reviewedOn: "2026-12-01",
      reviewer: "test fixture (not a real review)",
      permittedOperations: ["discover"],
      allowedHosts: ["fault.test"],
      rateLimitPerMinute: 60,
    });
    const saved = process.env.ALEXANDRIA_HTTP_CONTACT;
    delete process.env.ALEXANDRIA_HTTP_CONTACT;
    try {
      await refused(transportForSource(db, "fault-source"), /ALEXANDRIA_HTTP_CONTACT/);
    } finally {
      if (saved !== undefined) process.env.ALEXANDRIA_HTTP_CONTACT = saved;
    }
    await db.close();
  });
});
