// Stored artifacts: originals kept in every configured object store, checked on every write and
// read, and repaired from a good copy (M04-T02, AX-025.02, AX-030.02, AX-031.01; ADR-009).
//
// - storeOriginal: needs `artifact.store` and a granted `acquire` decision for the edition or work.
//   The bytes go to every store under their SHA-256 key (never replacing different bytes), each
//   copy is read back and checked, and one transaction records the artifact, its copies, the
//   fixity checks, an audit event and a work.changed event (the search document's access status).
//   The same bytes stored again for the same edition or work return the existing artifact.
// - readArtifact: returns bytes only when their SHA-256 matches the record. A copy that is missing
//   or differs is recorded (fixity_event), marked, and rewritten from a good copy; when no copy is
//   good the artifact is marked damaged or missing and nothing is returned.
// - verifyArtifacts: the periodic scan (`artifact.verify`): checks every copy, records each check,
//   and repairs what it can.
// Bytes are written before the database transaction: if that transaction fails, the stored object
// is unreferenced (content-addressed, so harmless, and found by listing the store).
import { type EvaluateOptions, evaluateRights, type RightsEvaluation } from "../admission/rights.ts";
import { type Actor, authorize } from "../identity/authz.ts";
import { recordAudit } from "../platform/audit.ts";
import { type Database, maybeOne, one, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";
import { type ObjectStore, ObjectStoreError, originalKey, sha256Hex } from "./object-store.ts";

/** The stores an artifact is kept in. The first is read first; every one holds a full copy. */
export type StoreSet = readonly [ObjectStore, ...ObjectStore[]];

/** A contribution owns its uploaded originals until publication moves them to an edition (M04-T06). */
export type ArtifactOwner =
  | { kind: "edition"; id: string }
  | { kind: "work"; id: string }
  | { kind: "contribution"; id: string };

const OWNER_COLUMN = { edition: "edition_id", work: "work_id", contribution: "contribution_id" } as const;

/** The basis on which a contributed original was transformed: its uploader's recorded consent. */
export interface ConsentBasis {
  allowed: true;
  reason: "contributor_consent";
  contributionId: string;
  consentVersion: string;
}

export interface NewOriginal {
  bytes: Uint8Array;
  mediaType: string;
  owner: ArtifactOwner;
  acquisitionMethod: "harvest" | "contribution" | "import";
  sourceRecordId?: string;
  /** When the bytes were obtained; default now. */
  acquiredAt?: Date;
}

export class AcquisitionNotPermittedError extends Error {
  readonly evaluation: RightsEvaluation;
  constructor(evaluation: RightsEvaluation) {
    super(`acquisition is not permitted (${evaluation.reason})`);
    this.name = "AcquisitionNotPermittedError";
    this.evaluation = evaluation;
  }
}

/** No copy of the artifact has the recorded bytes; nothing is served. */
export class ArtifactUnavailableError extends Error {
  readonly artifactId: string;
  /** unreachable: no good copy could be read, but no copy was shown to be bad or gone. */
  readonly status: "damaged" | "missing" | "withdrawn" | "unreachable";
  constructor(artifactId: string, status: ArtifactUnavailableError["status"]) {
    super(`artifact ${artifactId} is ${status}`);
    this.name = "ArtifactUnavailableError";
    this.artifactId = artifactId;
    this.status = status;
  }
}

export class StoreWriteError extends Error {
  constructor(store: string, detail: string) {
    super(`could not store a verified copy in ${store}: ${detail}`);
    this.name = "StoreWriteError";
  }
}

/** One check of one copy's bytes, recorded in fixity_event. */
export interface Check {
  store: string;
  context: "write" | "read" | "scan" | "restore";
  observed: string | null;
  outcome: "ok" | "mismatch" | "missing" | "error";
  detail?: string;
}

async function recordChecks(tx: Sql, artifactId: string, expected: string, checks: Check[]): Promise<void> {
  for (const c of checks)
    await tx.query(
      `insert into fixity_event(artifact_id, store, context, expected_sha256, observed_sha256, outcome, detail)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [artifactId, c.store, c.context, expected, c.observed, c.outcome, c.detail ?? null],
    );
}

/** Reads one copy and says whether it holds the expected bytes. */
async function checkCopy(
  store: ObjectStore,
  key: string,
  expected: string,
  context: Check["context"],
): Promise<{ check: Check; bytes: Uint8Array | null }> {
  try {
    const bytes = await store.get(key);
    if (bytes === null)
      return { check: { store: store.name, context, observed: null, outcome: "missing" }, bytes: null };
    const observed = sha256Hex(bytes);
    return observed === expected
      ? { check: { store: store.name, context, observed, outcome: "ok" }, bytes }
      : { check: { store: store.name, context, observed, outcome: "mismatch" }, bytes: null };
  } catch (e) {
    return {
      check: {
        store: store.name,
        context,
        observed: null,
        outcome: "error",
        detail: (e as Error).message.slice(0, 300),
      },
      bytes: null,
    };
  }
}

/** Writes `bytes` to `store` (replacing whatever is under the key when `replace`) and reads it back. */
async function writeVerified(
  store: ObjectStore,
  key: string,
  bytes: Uint8Array,
  sha256: string,
  mediaType: string,
  context: "write" | "restore",
): Promise<Check> {
  try {
    const created = await store.put(key, bytes, {
      contentType: mediaType,
      sha256,
      ifAbsent: context === "write",
    });
    let check = (await checkCopy(store, key, sha256, context)).check;
    // Something else already sat under this content-addressed key and it is not these bytes: it is
    // a damaged copy, so it is replaced (the key can only ever hold these bytes).
    if (!created && check.outcome !== "ok") {
      await store.put(key, bytes, { contentType: mediaType, sha256 });
      check = {
        ...(await checkCopy(store, key, sha256, context)).check,
        detail: "replaced a damaged object",
      };
    }
    return check;
  } catch (e) {
    return {
      store: store.name,
      context,
      observed: null,
      outcome: "error",
      detail: (e as Error).message.slice(0, 300),
    };
  }
}

/**
 * Writes `bytes` under their content key to every store and reads each copy back. Throws
 * StoreWriteError when a store cannot hold a verified copy; returns the write checks to record.
 */
export async function writeCopies(
  stores: StoreSet,
  key: string,
  bytes: Uint8Array,
  sha256: string,
  mediaType: string,
): Promise<Check[]> {
  const checks: Check[] = [];
  for (const store of stores) {
    const check = await writeVerified(store, key, bytes, sha256, mediaType, "write");
    checks.push(check);
    if (check.outcome !== "ok") throw new StoreWriteError(store.name, check.detail ?? check.outcome);
  }
  return checks;
}

export interface NewDerivative {
  original: { id: string; sha256: string; owner: ArtifactOwner };
  bytes: Uint8Array;
  sha256: string;
  mediaType: string;
  processor: string;
  processorVersion: string;
  /** The rights evaluation (or, for a contribution, the consent) that allowed the transformation. */
  rights: RightsEvaluation | ConsentBasis;
  /** The checks of the copies writeCopies wrote. */
  checks: Check[];
}

/**
 * Records a derivative whose bytes writeCopies has stored (AX-030.02): its manifest (process and
 * version, input hash, output hash, creation time, rights basis), copies, fixity checks, an audit
 * event and work.changed, in the caller's transaction. A derivative already recorded for the same
 * original, processor and version is returned instead.
 */
export async function insertDerivative(
  tx: Sql,
  stores: StoreSet,
  actor: Actor,
  d: NewDerivative,
  correlationId: string | null = null,
): Promise<{ artifactId: string; created: boolean }> {
  const key = originalKey(d.sha256);
  const ownerColumn = OWNER_COLUMN[d.original.owner.kind];
  const inserted = await maybeOne<{ id: string }>(
    tx,
    `insert into artifact(${ownerColumn}, representation, derived_from, processor, processor_version, input_sha256,
       rights_basis, media_type, sha256, byte_size, storage_locator)
     values ($1, 'derivative', $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (derived_from, processor, processor_version)
       where representation <> 'original' and storage_locator is not null do nothing
     returning id::text`,
    [
      d.original.owner.id,
      d.original.id,
      d.processor,
      d.processorVersion,
      d.original.sha256,
      JSON.stringify({ action: "transform", object: d.original.owner, ...d.rights }),
      d.mediaType,
      d.sha256,
      d.bytes.byteLength,
      key,
    ],
  );
  if (!inserted) {
    const row = await one<{ id: string }>(
      tx,
      `select id::text from artifact where derived_from = $1 and processor = $2 and processor_version = $3
          and representation <> 'original' and storage_locator is not null`,
      [d.original.id, d.processor, d.processorVersion],
    );
    return { artifactId: row.id, created: false };
  }
  const id = inserted.id;
  for (const store of stores)
    await tx.query(
      "insert into artifact_copy(artifact_id, store, object_key, status, verified_at) values ($1, $2, $3, 'ok', clock_timestamp())",
      [id, store.name, key],
    );
  await recordChecks(tx, id, d.sha256, d.checks);
  await recordAudit(tx, {
    actor,
    action: "artifact.derive",
    objectKind: "artifact",
    objectId: id,
    after: {
      derivedFrom: d.original.id,
      inputSha256: d.original.sha256,
      sha256: d.sha256,
      mediaType: d.mediaType,
      processor: d.processor,
      processorVersion: d.processorVersion,
      stores: stores.map((s) => s.name),
    },
    correlationId,
  });
  // A contribution's artifacts belong to no work until publication; nothing is announced for them.
  const workId = await workOf(tx, d.original.owner);
  if (workId)
    await publish(
      tx,
      "work.changed",
      "work",
      workId,
      { change: "derivative_stored", artifactId: id, derivedFrom: d.original.id },
      correlationId,
    );
  return { artifactId: id, created: true };
}

async function workOf(sql: Sql, owner: ArtifactOwner): Promise<string | null> {
  if (owner.kind === "contribution") return null;
  if (owner.kind === "work") return owner.id;
  return (await one<{ work_id: string }>(sql, "select work_id::text from edition where id = $1", [owner.id]))
    .work_id;
}

export async function storeOriginal(
  db: Database,
  stores: StoreSet,
  actor: Actor,
  input: NewOriginal,
  options: { correlationId?: string; rightsAt?: EvaluateOptions["at"] } = {},
): Promise<{ artifactId: string; created: boolean; sha256: string }> {
  authorize(actor, "artifact.store");
  if (input.owner.kind === "contribution")
    throw new Error(
      "a contributed original is stored through its contribution (contribution/contributions.ts)",
    );
  if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(input.mediaType))
    throw new Error(`invalid media type: ${input.mediaType}`);
  const rights = await evaluateRights(
    db,
    input.owner,
    "acquire",
    options.rightsAt ? { at: options.rightsAt } : {},
  );
  if (!rights.allowed) throw new AcquisitionNotPermittedError(rights);
  return insertOriginal(
    db,
    stores,
    actor,
    input,
    { action: "acquire", object: input.owner, ...rights },
    options.correlationId,
  );
}

/**
 * Stores an original whose acquisition the caller has established, and records `acquisitionRights`
 * as its basis: storeOriginal after its rights check, or a contribution with its uploader's claim
 * and consent. Not for any other caller.
 */
export async function insertOriginal(
  db: Database,
  stores: StoreSet,
  actor: Actor,
  input: NewOriginal,
  acquisitionRights: Record<string, unknown>,
  correlationId?: string,
): Promise<{ artifactId: string; created: boolean; sha256: string }> {
  if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(input.mediaType))
    throw new Error(`invalid media type: ${input.mediaType}`);
  const options = { correlationId };
  const sha256 = sha256Hex(input.bytes);
  const key = originalKey(sha256);
  const ownerColumn = OWNER_COLUMN[input.owner.kind];

  const existing = await maybeOne<{ id: string }>(
    db,
    `select id::text from artifact where sha256 = $1 and ${ownerColumn} = $2
        and representation = 'original' and storage_locator is not null`,
    [sha256, input.owner.id],
  );
  if (existing) return { artifactId: existing.id, created: false, sha256 };

  const checks = await writeCopies(stores, key, input.bytes, sha256, input.mediaType);

  try {
    return await db.transaction(async (tx) => {
      const { id } = await one<{ id: string }>(
        tx,
        `insert into artifact(${ownerColumn}, representation, media_type, sha256, byte_size, storage_locator,
           source_record_id, acquisition_method, acquired_at, acquisition_rights)
         values ($1, 'original', $2, $3, $4, $5, $6, $7, $8, $9) returning id::text`,
        [
          input.owner.id,
          input.mediaType,
          sha256,
          input.bytes.byteLength,
          key,
          input.sourceRecordId ?? null,
          input.acquisitionMethod,
          input.acquiredAt ?? new Date(),
          JSON.stringify(acquisitionRights),
        ],
      );
      for (const store of stores)
        await tx.query(
          "insert into artifact_copy(artifact_id, store, object_key, status, verified_at) values ($1, $2, $3, 'ok', clock_timestamp())",
          [id, store.name, key],
        );
      await recordChecks(tx, id, sha256, checks);
      await recordAudit(tx, {
        actor,
        action: "artifact.store",
        objectKind: "artifact",
        objectId: id,
        after: {
          sha256,
          mediaType: input.mediaType,
          byteSize: input.bytes.byteLength,
          owner: input.owner,
          stores: stores.map((s) => s.name),
        },
        correlationId: options.correlationId ?? null,
      });
      const workId = await workOf(tx, input.owner);
      if (workId)
        await publish(
          tx,
          "work.changed",
          "work",
          workId,
          { change: "artifact_stored", artifactId: id },
          options.correlationId ?? null,
        );
      return { artifactId: id, created: true, sha256 };
    });
  } catch (e) {
    // Another writer stored the same bytes for the same owner first.
    if ((e as { code?: string }).code === "23505") {
      const row = await one<{ id: string }>(
        db,
        `select id::text from artifact where sha256 = $1 and ${ownerColumn} = $2
            and representation = 'original' and storage_locator is not null`,
        [sha256, input.owner.id],
      );
      return { artifactId: row.id, created: false, sha256 };
    }
    throw e;
  }
}

interface StoredRow {
  id: string;
  sha256: string;
  storage_locator: string;
  media_type: string;
  lifecycle_status: "active" | "damaged" | "missing" | "withdrawn";
}

/**
 * Checks every recorded copy of an artifact (in store order, stopping at the first good one unless
 * `all`), rewrites bad copies from the good bytes, and records the checks and the copies' status.
 * Returns the good bytes, or null when no copy is good (the artifact is then marked damaged or
 * missing).
 */
async function verifyAndRepair(
  db: Database,
  stores: StoreSet,
  a: StoredRow,
  context: "read" | "scan",
  all: boolean,
): Promise<Uint8Array | null> {
  const copies = (
    await db.query<{ store: string; object_key: string }>(
      "select store, object_key from artifact_copy where artifact_id = $1",
      [a.id],
    )
  ).rows;
  const byName = new Map(stores.map((s) => [s.name, s]));
  const ordered = stores
    .map((s) => copies.find((c) => c.store === s.name))
    .filter((c): c is { store: string; object_key: string } => c !== undefined);
  const unknown = copies.filter((c) => !byName.has(c.store));
  const checks: Check[] = [];
  const bad: Array<{ store: string; key: string; outcome: Check["outcome"] }> = [];
  let good: Uint8Array | null = null;
  for (const c of ordered) {
    if (good && !all) break;
    const r = await checkCopy(byName.get(c.store) as ObjectStore, c.object_key, a.sha256, context);
    // A good read is not logged on the hot path; every failure, and every scan, is.
    if (context === "scan" || r.check.outcome !== "ok") checks.push(r.check);
    if (r.bytes) good ??= r.bytes;
    else bad.push({ store: c.store, key: c.object_key, outcome: r.check.outcome });
  }
  const repaired: Check[] = [];
  if (good)
    for (const b of bad) {
      if (b.outcome === "error") continue; // the store is unreachable: nothing to rewrite now
      repaired.push(
        await writeVerified(
          byName.get(b.store) as ObjectStore,
          b.key,
          good,
          a.sha256,
          a.media_type,
          "restore",
        ),
      );
    }

  await db.transaction(async (tx) => {
    await recordChecks(tx, a.id, a.sha256, [...checks, ...repaired]);
    for (const c of ordered) {
      const failed = bad.find((b) => b.store === c.store);
      const fixed = repaired.find((r) => r.store === c.store && r.outcome === "ok");
      if (!failed && context === "scan")
        await tx.query(
          "update artifact_copy set status = 'ok', verified_at = clock_timestamp() where artifact_id = $1 and store = $2",
          [a.id, c.store],
        );
      else if (failed && fixed)
        await tx.query(
          "update artifact_copy set status = 'ok', verified_at = clock_timestamp() where artifact_id = $1 and store = $2",
          [a.id, c.store],
        );
      else if (failed && failed.outcome !== "error")
        await tx.query(
          "update artifact_copy set status = $3, verified_at = clock_timestamp() where artifact_id = $1 and store = $2",
          [a.id, c.store, failed.outcome === "missing" ? "missing" : "corrupt"],
        );
    }
    if (a.lifecycle_status !== "withdrawn") {
      const status = good ? "active" : bad.some((b) => b.outcome === "mismatch") ? "damaged" : "missing";
      // An unreachable store says nothing about the bytes: the status changes only on evidence.
      const evidence = good || (bad.length > 0 && bad.every((b) => b.outcome !== "error"));
      if (evidence && status !== a.lifecycle_status)
        await tx.query(
          "update artifact set lifecycle_status = $2, lifecycle_changed_at = clock_timestamp() where id = $1",
          [a.id, status],
        );
    }
  });
  if (unknown.length > 0 && !good)
    throw new ObjectStoreError(
      unknown.map((u) => u.store).join(","),
      "read",
      "a copy is in a store that is not configured",
    );
  return good;
}

async function loadStored(sql: Sql, artifactId: string): Promise<StoredRow | undefined> {
  return maybeOne<StoredRow>(
    sql,
    `select id::text, sha256, storage_locator, media_type, lifecycle_status from artifact
      where id = $1 and storage_locator is not null`,
    [artifactId],
  );
}

/**
 * The artifact's bytes, checked against its recorded SHA-256. Rights to read are the caller's
 * check (the reader, M04-T05); this only guarantees that what is returned is what was stored.
 */
export async function readArtifact(
  db: Database,
  stores: StoreSet,
  artifactId: string,
): Promise<{ bytes: Uint8Array; sha256: string; mediaType: string }> {
  const a = await loadStored(db, artifactId);
  if (!a) throw new ArtifactUnavailableError(artifactId, "missing");
  if (a.lifecycle_status === "withdrawn") throw new ArtifactUnavailableError(artifactId, "withdrawn");
  const bytes = await verifyAndRepair(db, stores, a, "read", false);
  if (!bytes) {
    const now = await loadStored(db, artifactId);
    const status = now?.lifecycle_status;
    throw new ArtifactUnavailableError(
      artifactId,
      status === "damaged" || status === "missing" ? status : "unreachable",
    );
  }
  return { bytes, sha256: a.sha256, mediaType: a.media_type };
}

export interface ScanResult {
  artifacts: number;
  ok: number;
  repaired: number;
  unavailable: string[];
}

/** Checks every copy of up to `limit` stored artifacts, oldest-checked first, and repairs them. */
export async function verifyArtifacts(
  db: Database,
  stores: StoreSet,
  actor: Actor,
  options: { limit?: number } = {},
): Promise<ScanResult> {
  authorize(actor, "artifact.verify");
  const { rows } = await db.query<StoredRow>(
    `select a.id::text, a.sha256, a.storage_locator, a.media_type, a.lifecycle_status
       from artifact a
      where a.storage_locator is not null and a.lifecycle_status <> 'withdrawn'
      order by (select min(c.verified_at) from artifact_copy c where c.artifact_id = a.id) nulls first, a.id
      limit $1`,
    [options.limit ?? 1000],
  );
  const result: ScanResult = { artifacts: rows.length, ok: 0, repaired: 0, unavailable: [] };
  for (const a of rows) {
    const before = await db.query<{ n: number }>(
      "select count(*)::int as n from fixity_event where artifact_id = $1 and context = 'restore' and outcome = 'ok'",
      [a.id],
    );
    const bytes = await verifyAndRepair(db, stores, a, "scan", true);
    if (!bytes) {
      result.unavailable.push(a.id);
      continue;
    }
    const after = await db.query<{ n: number }>(
      "select count(*)::int as n from fixity_event where artifact_id = $1 and context = 'restore' and outcome = 'ok'",
      [a.id],
    );
    if ((after.rows[0]?.n ?? 0) > (before.rows[0]?.n ?? 0)) result.repaired++;
    else result.ok++;
  }
  return result;
}
