// M01-T11 acceptance tests.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, test } from "node:test";
import { claim } from "../../src/compute/jobs.ts";
import {
  approveSource,
  disableSource,
  enqueueSourceJob,
  importRegistry,
  type PolicyReview,
  SourceNotActiveError,
  SourcePolicyError,
  sourceQueue,
} from "../../src/discovery/source-registry.ts";
import { ANONYMOUS, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

const REGISTRY = resolve(import.meta.dirname, "../../../../operations/source-registry.yaml");
// Test-only review values; the real Open Library review is M02-T01 and requires the founder.
const REVIEW: PolicyReview = {
  policyUrls: ["https://example.org/terms"],
  reviewedOn: "2026-11-30",
  reviewer: "test fixture (not a real review)",
  permittedOperations: ["discover", "index_metadata"],
  allowedHosts: ["example.org"],
  rateLimitPerMinute: 60,
};

async function setup() {
  const db = await freshDb();
  const admin = await loadActor(db, await insertPrincipal(db, ["admin"], "admin"));
  const reviewer = await loadActor(db, await insertPrincipal(db, ["reviewer"], "reviewer"));
  return { db, admin, reviewer };
}

describe("source registry (M01-T11)", () => {
  test("imports the repository registry as candidates only; re-import changes nothing", async () => {
    const { db, admin } = await setup();
    const yaml = await readFile(REGISTRY, "utf8");
    const first = await importRegistry(db, admin, yaml);
    assert.equal(first.created.length, 10);
    assert.ok(first.created.includes("open-library"));
    const statuses = await db.query<{ status: string }>("select distinct status from source");
    assert.deepEqual(statuses.rows, [{ status: "candidate" }]);
    const second = await importRegistry(db, admin, yaml);
    assert.deepEqual([second.created.length, second.unchanged.length], [0, 10]);
    await db.close();
  });

  test("unapproved or disabled sources cannot receive jobs (0 jobs created)", async () => {
    const { db, admin } = await setup();
    await importRegistry(db, admin, "sources:\n- name: Example Source\n");
    const job = { kind: "harvest", operation: "discover" as const, payload: {}, idempotencyKey: "ex:1" };
    await assert.rejects(enqueueSourceJob(db, admin, "example-source", job), SourceNotActiveError);
    await approveSource(db, admin, "example-source", REVIEW);
    await assert.rejects(
      enqueueSourceJob(db, admin, "example-source", { ...job, operation: "acquire", idempotencyKey: "ex:2" }),
      /does not permit acquire/,
    );
    const ok = await enqueueSourceJob(db, admin, "example-source", job);
    assert.equal(ok.created, true);
    await disableSource(db, admin, "example-source", "terms changed");
    await assert.rejects(
      enqueueSourceJob(db, admin, "example-source", { ...job, idempotencyKey: "ex:3" }),
      /disabled, not approved/,
    );
    assert.equal(
      await claim(db, { queue: sourceQueue("example-source"), workerId: "w", leaseSeconds: 30 }),
      null,
      "kill switch: queued work for a disabled source is not claimed",
    );
    const jobs = await db.query("select 1 from job");
    assert.equal(jobs.rows.length, 1, "only the permitted, approved enqueue created a job");
    await assert.rejects(enqueueSourceJob(db, admin, "no-such-source", job), /unknown source/);
    await db.close();
  });

  test("disabling keeps every existing record", async () => {
    const { db, admin } = await setup();
    await importRegistry(db, admin, "sources:\n- name: Example Source\n");
    await approveSource(db, admin, "example-source", REVIEW);
    const { rows } = await db.query<{ id: string }>(
      "insert into work(title, title_normalized) values ('w','w') returning id",
    );
    await db.query(
      `insert into source_record(source_id, external_id, record_kind, observed_at, raw_sha256, connector_version, work_id)
       values ('example-source', 'r1', 'work', now(), $1, 't', $2)`,
      ["f".repeat(64), rows[0]?.id],
    );
    await disableSource(db, admin, "example-source", "maintenance");
    const left = await db.query("select 1 from source_record where source_id = 'example-source'");
    assert.equal(left.rows.length, 1);
    await db.close();
  });

  test("only admins register/approve/disable; approval requires a complete policy review", async () => {
    const { db, admin, reviewer } = await setup();
    for (const actor of [ANONYMOUS, reviewer, systemActor("system:harvest")]) {
      await assert.rejects(importRegistry(db, actor, "sources: []"), AuthorizationError);
    }
    await importRegistry(db, admin, "sources:\n- name: Example Source\n");
    for (const actor of [ANONYMOUS, reviewer, systemActor("system:harvest")]) {
      await assert.rejects(approveSource(db, actor, "example-source", REVIEW), AuthorizationError);
      await assert.rejects(disableSource(db, actor, "example-source", "x"), AuthorizationError);
    }
    await assert.rejects(
      approveSource(db, admin, "example-source", { ...REVIEW, policyUrls: [] }),
      SourcePolicyError,
    );
    await assert.rejects(
      approveSource(db, admin, "example-source", { ...REVIEW, allowedHosts: [] }),
      SourcePolicyError,
    );
    await assert.rejects(
      approveSource(db, admin, "example-source", { ...REVIEW, policyUrls: ["http://insecure.example"] }),
      SourcePolicyError,
    );
    // The database refuses an approval that bypasses the service checks.
    await assert.rejects(
      db.query("update source set status = 'approved' where id = 'example-source'"),
      /check constraint/,
    );
    const audit = await db.query("select action from audit_event where object_kind = 'source' order by id");
    assert.deepEqual(
      audit.rows.map((r) => r.action),
      ["source.register"],
    );
    await db.close();
  });
});
