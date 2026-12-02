// M04-T02 acceptance: stored artifacts carry their full record (AX-025.02); a corrupted or missing
// copy is detected on read and never served; restoring from a replica passes checksum and metadata
// verification; a failed processing job leaves the original's checksum unchanged. The bytes are
// SYNTHETIC test bytes (labelled); the catalogue rows are made through the real APIs. Runs with two
// filesystem stores, and with a filesystem primary and an S3 replica when ALEXANDRIA_TEST_S3 is set.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { recordRightsDecision, revokeRightsDecision } from "../../src/admission/rights.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { enqueue, runOnce } from "../../src/compute/jobs.ts";
import { type Actor, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import {
  AcquisitionNotPermittedError,
  ArtifactUnavailableError,
  readArtifact,
  type StoreSet,
  storeOriginal,
  verifyArtifacts,
} from "../../src/storage/artifacts.ts";
import {
  type ObjectStore,
  ObjectStoreError,
  originalKey,
  sha256Hex,
} from "../../src/storage/object-store.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { freshS3Store, S3_URL, tempFsStore } from "./store-helpers.ts";

const SYNTHETIC = (s: string) => new TextEncoder().encode(`SYNTHETIC test artifact: ${s}\n`);

async function setup(stores: () => Promise<StoreSet>) {
  const db = await freshDb();
  const admin = await loadActor(db, await insertPrincipal(db, ["admin", "reviewer"], "founder (test)"));
  const contributor = await loadActor(db, await insertPrincipal(db, ["contributor"], "contributor (test)"));
  const work = await createWork(db, admin, { title: "A public-domain treatise" });
  const edition = await createEdition(db, admin, { workId: work, title: "A public-domain treatise, 1850" });
  return { db, admin, contributor, work, edition, stores: await stores() };
}

async function grantAcquire(db: Database, admin: Actor, edition: string): Promise<string> {
  return recordRightsDecision(db, admin, {
    object: { kind: "edition", id: edition },
    action: "acquire",
    decision: "granted",
    basis: "test: public domain in the United States",
  });
}

/** A store that cannot be reached (every call fails), standing in for a store that is down. */
function unreachable(name: string): ObjectStore {
  const down = async (): Promise<never> => {
    throw new ObjectStoreError(name, "request", "connection refused (test)");
  };
  return { name, put: down, get: down, head: down, list: down, delete: down };
}

function suite(label: string, stores: () => Promise<StoreSet>, options: { skip?: string | false } = {}) {
  describe(label, { skip: options.skip ?? false, timeout: 60_000 }, () => {
    test("storing needs artifact.store and a granted acquire decision; a refusal writes nothing", async () => {
      const { db, admin, contributor, edition, stores: s } = await setup(stores);
      try {
        const input = {
          bytes: SYNTHETIC("refused"),
          mediaType: "text/plain",
          owner: { kind: "edition" as const, id: edition },
          acquisitionMethod: "import" as const,
        };
        await assert.rejects(storeOriginal(db, s, contributor, input), AuthorizationError);
        await assert.rejects(
          storeOriginal(db, s, admin, input),
          AcquisitionNotPermittedError,
          "no decision: default deny",
        );
        await recordRightsDecision(db, admin, {
          object: { kind: "edition", id: edition },
          action: "acquire",
          decision: "denied",
          basis: "test: rights unclear",
        });
        await grantAcquire(db, admin, edition);
        await assert.rejects(
          storeOriginal(db, s, admin, input),
          AcquisitionNotPermittedError,
          "deny wins over grant",
        );
        for (const store of s) assert.deepEqual(await store.list(""), [], `${store.name} is empty`);
        assert.equal((await db.query("select 1 from artifact")).rows.length, 0);
      } finally {
        await db.close();
      }
    });

    test("a stored artifact carries id, media type, size, hash, source, acquisition date, rights record, location and status", async () => {
      const { db, admin, work, edition, stores: s } = await setup(stores);
      try {
        const decision = await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("full record");
        const acquiredAt = new Date("2026-12-02T10:00:00Z");
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
          acquiredAt,
        });
        assert.equal(r.created, true);
        assert.equal(r.sha256, sha256Hex(bytes));
        const a = (
          await db.query<Record<string, unknown>>(
            `select id::text, edition_id::text, representation, media_type, byte_size::int, sha256, storage_locator,
                    acquisition_method, acquired_at, acquisition_rights, lifecycle_status from artifact where id = $1`,
            [r.artifactId],
          )
        ).rows[0] as Record<string, unknown>;
        assert.equal(a.edition_id, edition);
        assert.equal(a.representation, "original");
        assert.equal(a.media_type, "text/plain");
        assert.equal(a.byte_size, bytes.byteLength);
        assert.equal(a.sha256, sha256Hex(bytes));
        assert.equal(a.storage_locator, originalKey(sha256Hex(bytes)));
        assert.equal(a.acquisition_method, "import");
        assert.equal((a.acquired_at as Date).toISOString(), acquiredAt.toISOString());
        assert.deepEqual(a.acquisition_rights, {
          action: "acquire",
          object: { kind: "edition", id: edition },
          allowed: true,
          reason: "granted",
          decisionIds: [decision],
        });
        assert.equal(a.lifecycle_status, "active");
        const copies = await db.query<{ store: string; status: string }>(
          "select store, status from artifact_copy where artifact_id = $1 order by store",
          [r.artifactId],
        );
        assert.deepEqual(
          copies.rows,
          s.map((x) => ({ store: x.name, status: "ok" })).sort((p, q) => (p.store < q.store ? -1 : 1)),
        );
        for (const store of s) assert.deepEqual(await store.get(originalKey(r.sha256)), bytes);
        const checks = await db.query<{ store: string; context: string; outcome: string }>(
          "select store, context, outcome from fixity_event where artifact_id = $1 order by id",
          [r.artifactId],
        );
        assert.deepEqual(
          checks.rows,
          s.map((x) => ({ store: x.name, context: "write", outcome: "ok" })),
        );
        const audit = await db.query(
          "select 1 from audit_event where action = 'artifact.store' and object_id = $1",
          [r.artifactId],
        );
        assert.equal(audit.rows.length, 1);
        const event = await db.query<{ payload: { change: string } }>(
          "select payload from outbox_event where topic = 'work.changed' and aggregate_id = $1 order by seq desc limit 1",
          [work],
        );
        assert.equal(event.rows[0]?.payload.change, "artifact_stored");
        assert.deepEqual(await readArtifact(db, s, r.artifactId), {
          bytes,
          sha256: r.sha256,
          mediaType: "text/plain",
        });
      } finally {
        await db.close();
      }
    });

    test("storing the same bytes again for the same edition returns the existing artifact and writes nothing new", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const input = {
          bytes: SYNTHETIC("twice"),
          mediaType: "text/plain",
          owner: { kind: "edition" as const, id: edition },
          acquisitionMethod: "import" as const,
        };
        const [a, b] = await Promise.all([
          storeOriginal(db, s, admin, input),
          storeOriginal(db, s, admin, input),
        ]);
        const c = await storeOriginal(db, s, admin, input);
        assert.equal(a.artifactId, b.artifactId);
        assert.equal(a.artifactId, c.artifactId);
        assert.equal([a, b, c].filter((x) => x.created).length, 1);
        assert.equal((await db.query("select 1 from artifact")).rows.length, 1);
      } finally {
        await db.close();
      }
    });

    test("a corrupted copy is detected on read, never served, and rewritten from the good copy", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("will be corrupted");
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        const key = originalKey(r.sha256);
        const [primary] = s;
        const damaged = SYNTHETIC("not the original bytes");
        await primary.put(key, damaged, { contentType: "text/plain", sha256: sha256Hex(damaged) });
        const read = await readArtifact(db, s, r.artifactId);
        assert.deepEqual(read.bytes, bytes, "the good bytes, from the replica");
        assert.deepEqual(await primary.get(key), bytes, "the primary copy was rewritten");
        const events = await db.query<{ store: string; context: string; outcome: string }>(
          "select store, context, outcome from fixity_event where artifact_id = $1 and context <> 'write' order by id",
          [r.artifactId],
        );
        assert.deepEqual(events.rows, [
          { store: primary.name, context: "read", outcome: "mismatch" },
          { store: primary.name, context: "restore", outcome: "ok" },
        ]);
        const copy = await db.query<{ status: string }>(
          "select status from artifact_copy where artifact_id = $1 and store = $2",
          [r.artifactId, primary.name],
        );
        assert.equal(copy.rows[0]?.status, "ok");
      } finally {
        await db.close();
      }
    });

    test("a missing copy is restored from the replica; the restored artifact passes checksum and metadata verification", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("will be lost from the primary");
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        const before = await db.query(
          "select id, sha256, byte_size, media_type, storage_locator, acquired_at, acquisition_rights from artifact where id = $1",
          [r.artifactId],
        );
        const [primary] = s;
        for (const k of await primary.list("")) await primary.delete(k); // the primary store lost everything
        const scan = await verifyArtifacts(db, s, admin);
        assert.deepEqual(scan, { artifacts: 1, ok: 0, repaired: 1, unavailable: [] });
        const restored = (await primary.get(originalKey(r.sha256))) as Uint8Array;
        assert.equal(sha256Hex(restored), r.sha256, "checksum");
        const after = await db.query(
          "select id, sha256, byte_size, media_type, storage_locator, acquired_at, acquisition_rights from artifact where id = $1",
          [r.artifactId],
        );
        assert.deepEqual(after.rows, before.rows, "metadata unchanged");
        assert.equal(restored.byteLength, Number((after.rows[0] as { byte_size: number }).byte_size));
        const again = await verifyArtifacts(db, s, admin);
        assert.deepEqual(again, { artifacts: 1, ok: 1, repaired: 0, unavailable: [] });
        const outcomes = await db.query<{ context: string; outcome: string }>(
          "select context, outcome from fixity_event where artifact_id = $1 and store = $2 and context <> 'write' order by id",
          [r.artifactId, primary.name],
        );
        assert.deepEqual(outcomes.rows, [
          { context: "scan", outcome: "missing" },
          { context: "restore", outcome: "ok" },
          { context: "scan", outcome: "ok" },
        ]);
      } finally {
        await db.close();
      }
    });

    test("when no copy is good nothing is served and the artifact is marked damaged; an unreachable store changes no status", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("every copy damaged");
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        const key = originalKey(r.sha256);
        const [primary, replica] = s as unknown as [ObjectStore, ObjectStore];
        // Replica unreachable, primary damaged: no evidence the replica is bad, so no status change.
        const damaged = SYNTHETIC("damaged");
        await primary.put(key, damaged, { contentType: "text/plain", sha256: sha256Hex(damaged) });
        const partial: StoreSet = [primary, unreachable(replica.name)];
        const e1 = await readArtifact(db, partial, r.artifactId).catch((e) => e);
        assert.ok(e1 instanceof ArtifactUnavailableError, String(e1));
        assert.equal(e1.status, "unreachable");
        const status1 = await db.query<{ lifecycle_status: string }>(
          "select lifecycle_status from artifact where id = $1",
          [r.artifactId],
        );
        assert.equal(status1.rows[0]?.lifecycle_status, "active");
        // Both copies damaged: marked damaged, never served.
        await replica.put(key, damaged, { contentType: "text/plain", sha256: sha256Hex(damaged) });
        const e2 = await readArtifact(db, s, r.artifactId).catch((e) => e);
        assert.ok(e2 instanceof ArtifactUnavailableError);
        assert.equal(e2.status, "damaged");
        // Both copies gone after being damaged: still unavailable.
        await primary.delete(key);
        await replica.delete(key);
        const e3 = await readArtifact(db, s, r.artifactId).catch((e) => e);
        assert.ok(e3 instanceof ArtifactUnavailableError);
        assert.equal(e3.status, "missing");
        // The good bytes come back into one store (e.g. copied from an off-line copy): active again.
        await primary.put(key, bytes, { contentType: "text/plain", sha256: r.sha256 });
        assert.deepEqual((await readArtifact(db, s, r.artifactId)).bytes, bytes);
        const status2 = await db.query<{ lifecycle_status: string }>(
          "select lifecycle_status from artifact where id = $1",
          [r.artifactId],
        );
        assert.equal(status2.rows[0]?.lifecycle_status, "active");
        // A read stops at the first good copy; the scan checks and rewrites the rest.
        assert.equal(await replica.get(key), null);
        assert.deepEqual(await verifyArtifacts(db, s, admin), {
          artifacts: 1,
          ok: 0,
          repaired: 1,
          unavailable: [],
        });
        assert.deepEqual(await replica.get(key), bytes, "the replica was rewritten by the scan");
      } finally {
        await db.close();
      }
    });

    test("a processing job that fails leaves the original's checksum unchanged, and its key cannot take other bytes", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("processed, then the job fails");
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        await enqueue(db, admin, {
          queue: "artifact-processing",
          kind: "extract",
          payload: { artifactId: r.artifactId },
          idempotencyKey: `extract:${r.artifactId}`,
          maxAttempts: 1,
        });
        const outcome = await runOnce(db, {
          queue: "artifact-processing",
          workerId: "test-worker",
          leaseSeconds: 30,
          handlers: {
            extract: async (job) => {
              const { bytes: got } = await readArtifact(db, s, job.payload.artifactId as string);
              got.fill(0); // a buggy processor scribbles over what it was given
              throw new Error("extraction failed (test)");
            },
          },
        });
        assert.equal(outcome.status, "failed");
        for (const store of s)
          assert.equal(sha256Hex((await store.get(originalKey(r.sha256))) as Uint8Array), r.sha256);
        const other = SYNTHETIC("an attempt to overwrite the original");
        for (const store of s)
          assert.equal(
            await store.put(originalKey(r.sha256), other, {
              contentType: "text/plain",
              sha256: sha256Hex(other),
              ifAbsent: true,
            }),
            false,
          );
        assert.deepEqual(await verifyArtifacts(db, s, systemActor("system:fixity")), {
          artifacts: 1,
          ok: 1,
          repaired: 0,
          unavailable: [],
        });
      } finally {
        await db.close();
      }
    });

    test("a revoked acquire decision stops new storage, but keeps what was stored (withdrawal is a separate act)", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        const grant = await grantAcquire(db, admin, edition);
        const first = await storeOriginal(db, s, admin, {
          bytes: SYNTHETIC("stored before the revocation"),
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        await revokeRightsDecision(db, admin, grant, "test: basis withdrawn");
        await assert.rejects(
          storeOriginal(db, s, admin, {
            bytes: SYNTHETIC("after the revocation"),
            mediaType: "text/plain",
            owner: { kind: "edition", id: edition },
            acquisitionMethod: "import",
          }),
          AcquisitionNotPermittedError,
        );
        assert.equal((await readArtifact(db, s, first.artifactId)).sha256, first.sha256);
      } finally {
        await db.close();
      }
    });

    test("a store that accepts the bytes but returns other bytes fails the write check: nothing is recorded", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const inner = s[s.length - 1] as ObjectStore;
        // Silent corruption on the way back: put succeeds, every get returns flipped bytes.
        const lying: ObjectStore = {
          name: inner.name,
          put: (k, b, o) => inner.put(k, b, o),
          get: async (k) => {
            const b = await inner.get(k);
            return b ? b.map((x) => x ^ 0xff) : b;
          },
          head: (k) => inner.head(k),
          list: (p) => inner.list(p),
          delete: (k) => inner.delete(k),
        };
        const set = [...s.slice(0, -1), lying] as unknown as StoreSet;
        await assert.rejects(
          storeOriginal(db, set, admin, {
            bytes: SYNTHETIC("read back differs"),
            mediaType: "text/plain",
            owner: { kind: "edition", id: edition },
            acquisitionMethod: "import",
          }),
          /could not store a verified copy/,
        );
        assert.equal((await db.query("select 1 from artifact")).rows.length, 0);
      } finally {
        await db.close();
      }
    });

    test("other bytes already under an original's key are a damaged object: storing replaces them", async () => {
      const { db, admin, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const bytes = SYNTHETIC("the real original");
        const key = originalKey(sha256Hex(bytes));
        const junk = SYNTHETIC("left behind by a crash or a bad disk");
        for (const store of s)
          await store.put(key, junk, { contentType: "text/plain", sha256: sha256Hex(junk) });
        const r = await storeOriginal(db, s, admin, {
          bytes,
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        for (const store of s)
          assert.deepEqual(await store.get(key), bytes, `${store.name} holds the original`);
        const events = await db.query<{ outcome: string; detail: string | null }>(
          "select outcome, detail from fixity_event where artifact_id = $1 and context = 'write'",
          [r.artifactId],
        );
        assert.deepEqual(
          events.rows,
          s.map(() => ({ outcome: "ok", detail: "replaced a damaged object" })),
        );
      } finally {
        await db.close();
      }
    });

    test("a withdrawn artifact is never served, even with good copies; only staff run the scan", async () => {
      const { db, admin, contributor, edition, stores: s } = await setup(stores);
      try {
        await grantAcquire(db, admin, edition);
        const r = await storeOriginal(db, s, admin, {
          bytes: SYNTHETIC("withdrawn later"),
          mediaType: "text/plain",
          owner: { kind: "edition", id: edition },
          acquisitionMethod: "import",
        });
        await assert.rejects(verifyArtifacts(db, s, contributor), AuthorizationError);
        // Withdrawal itself is M04-T07 (takedown); here the status is set directly.
        await db.query("update artifact set lifecycle_status = 'withdrawn' where id = $1", [r.artifactId]);
        const e = await readArtifact(db, s, r.artifactId).catch((x) => x);
        assert.ok(e instanceof ArtifactUnavailableError, String(e));
        assert.equal(e.status, "withdrawn");
        const scan = await verifyArtifacts(db, s, admin);
        assert.equal(scan.artifacts, 0, "the scan leaves withdrawn artifacts alone");
        const status = await db.query<{ lifecycle_status: string }>(
          "select lifecycle_status from artifact where id = $1",
          [r.artifactId],
        );
        assert.equal(status.rows[0]?.lifecycle_status, "withdrawn");
      } finally {
        await db.close();
      }
    });
  });
}

suite("two filesystem stores", async () => [await tempFsStore("primary"), await tempFsStore("replica")]);
suite(
  "a filesystem primary and an S3 replica",
  async () => [await tempFsStore("primary"), await freshS3Store("s3-replica")],
  { skip: S3_URL ? false : "needs ALEXANDRIA_TEST_S3 (docker compose up -d s3)" },
);

test("the fixity log cannot be edited or deleted", async () => {
  const db = await freshDb();
  try {
    const admin = await loadActor(db, await insertPrincipal(db, ["admin", "reviewer"], "founder (test)"));
    const work = await createWork(db, admin, { title: "Fixity log" });
    const edition = await createEdition(db, admin, { workId: work, title: "Fixity log, ed." });
    await grantAcquire(db, admin, edition);
    const s: StoreSet = [await tempFsStore("primary")];
    await storeOriginal(db, s, admin, {
      bytes: SYNTHETIC("log"),
      mediaType: "text/plain",
      owner: { kind: "edition", id: edition },
      acquisitionMethod: "import",
    });
    await assert.rejects(db.query("update fixity_event set outcome = 'ok'"), /append-only/);
    await assert.rejects(db.query("delete from fixity_event"), /append-only/);
  } finally {
    await db.close();
  }
});

test("the database refuses stored bytes without their acquisition record (AX-025.02)", async () => {
  const db = await freshDb();
  try {
    const admin = await loadActor(db, await insertPrincipal(db, ["admin", "reviewer"], "founder (test)"));
    const work = await createWork(db, admin, { title: "Incomplete record" });
    const sha = sha256Hex(SYNTHETIC("incomplete"));
    const insert = (columns: string, values: string) =>
      db.query(
        `insert into artifact(work_id, representation, media_type, sha256, byte_size, storage_locator${columns})
         values ($1, 'original', 'text/plain', $2, 10, $3${values})`,
        [work, sha, originalKey(sha)],
      );
    await assert.rejects(insert("", ""), /artifact_stored_record_check/);
    await assert.rejects(
      insert(", acquisition_method, acquired_at", ", 'import', now()"),
      /artifact_stored_record_check/,
      "no rights record",
    );
    await assert.rejects(
      insert(", acquisition_method, acquisition_rights", ", 'import', '{}'"),
      /artifact_stored_record_check/,
      "no acquisition date",
    );
    await insert(", acquisition_method, acquired_at, acquisition_rights", ", 'import', now(), '{}'");
  } finally {
    await db.close();
  }
});
