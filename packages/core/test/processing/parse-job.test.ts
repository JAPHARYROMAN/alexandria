// M04-T03 acceptance: a parse runs as a durable job through the isolated parser; its result is a
// derivative with the AX-030.02 manifest; a parser crash, timeout or quarantine leaves the original
// intact and the job in an explained error state. Bytes are SYNTHETIC; catalogue rows are made
// through the real APIs; stores are two filesystem stores in temporary directories.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recordRightsDecision } from "../../src/admission/rights.ts";
import { createEdition, createWork } from "../../src/catalogue/works.ts";
import { runOnce } from "../../src/compute/jobs.ts";
import { type Actor, AuthorizationError, loadActor, systemActor } from "../../src/identity/authz.ts";
import { PARSER_NAME, PARSER_VERSION, READER_MEDIA_TYPE } from "../../src/parser/limits.ts";
import type { Database } from "../../src/platform/db.ts";
import {
  PARSE_KIND,
  PARSE_QUEUE,
  parseJobHandler,
  processingState,
  requestParse,
} from "../../src/processing/parse-job.ts";
import type { RunOptions } from "../../src/processing/run-parser.ts";
import { readArtifact, type StoreSet, storeOriginal, verifyArtifacts } from "../../src/storage/artifacts.ts";
import { originalKey, sha256Hex } from "../../src/storage/object-store.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { buildEpub, xhtml } from "../parser/zip-builder.ts";
import { tempFsStore } from "../storage/store-helpers.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const HTML = enc(
  '<html lang="en"><head><title>SYNTHETIC treatise</title></head><body><h1>Book</h1><p onclick="x()">Text.<script>alert(1)</script></p></body></html>',
);
const crashWorker = fileURLToPath(new URL("../parser/fault-workers/crash.ts", import.meta.url));

async function setup(options: { transform?: boolean } = {}) {
  const db = await freshDb();
  const admin = await loadActor(db, await insertPrincipal(db, ["admin", "reviewer"], "founder (test)"));
  const work = await createWork(db, admin, { title: "A public-domain treatise" });
  const edition = await createEdition(db, admin, { workId: work, title: "A public-domain treatise, 1850" });
  const object = { kind: "edition" as const, id: edition };
  await recordRightsDecision(db, admin, {
    object,
    action: "acquire",
    decision: "granted",
    basis: "test: public domain",
  });
  if (options.transform ?? true)
    await recordRightsDecision(db, admin, {
      object,
      action: "transform",
      decision: "granted",
      basis: "test: public domain",
    });
  const stores: StoreSet = [await tempFsStore("primary"), await tempFsStore("replica")];
  return { db, admin, edition, stores };
}

async function store(
  db: Database,
  admin: Actor,
  stores: StoreSet,
  edition: string,
  bytes: Uint8Array,
  mediaType: string,
) {
  return storeOriginal(db, stores, admin, {
    bytes,
    mediaType,
    owner: { kind: "edition", id: edition },
    acquisitionMethod: "import",
  });
}

const work = (db: Database, stores: StoreSet, options: RunOptions = {}) =>
  runOnce(db, {
    queue: PARSE_QUEUE,
    workerId: "test-parser",
    leaseSeconds: 60,
    handlers: { [PARSE_KIND]: parseJobHandler(db, stores, options) },
  });

async function jobRow(db: Database, id: number) {
  return (
    await db.query<{ state: string; last_error_class: string | null; last_error: string | null }>(
      "select state, last_error_class, last_error from job where id = $1",
      [id],
    )
  ).rows[0];
}

/** The original is exactly as stored: same bytes on read, every copy passes the scan. */
async function assertOriginalIntact(db: Database, stores: StoreSet, id: string, bytes: Uint8Array) {
  const read = await readArtifact(db, stores, id);
  assert.equal(read.sha256, sha256Hex(bytes));
  assert.deepEqual(read.bytes, bytes);
  const scan = await verifyArtifacts(db, stores, systemActor("system:test"));
  assert.deepEqual(scan.unavailable, []);
  assert.equal(scan.repaired, 0);
}

test("a parse job stores a derivative with its manifest: process version, input hash, output hash, creation time, rights basis", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    const req = await requestParse(db, admin, original.artifactId);
    assert.equal(req.status, "pending");
    assert.equal((await processingState(db, original.artifactId))?.status, "pending");
    assert.deepEqual(await work(db, stores), { status: "succeeded", jobId: req.jobId });

    const state = await processingState(db, original.artifactId);
    assert.equal(state?.status, "succeeded");
    const d = (
      await db.query<Record<string, unknown>>(
        `select representation, derived_from::text, processor, processor_version, input_sha256, sha256, media_type,
                byte_size::int, rights_basis, created_at, edition_id::text from artifact where id = $1`,
        [state?.derivativeId],
      )
    ).rows[0] as Record<string, unknown>;
    assert.equal(d.representation, "derivative");
    assert.equal(d.derived_from, original.artifactId);
    assert.equal(d.processor, PARSER_NAME);
    assert.equal(d.processor_version, PARSER_VERSION);
    assert.equal(d.input_sha256, original.sha256);
    assert.equal(d.media_type, READER_MEDIA_TYPE);
    assert.equal(d.edition_id, edition);
    assert.ok(d.created_at instanceof Date);
    const basis = JSON.parse(d.rights_basis as string);
    assert.equal(basis.action, "transform");
    assert.equal(basis.allowed, true);

    // The stored bytes are the reader document, checked on read like any artifact.
    const read = await readArtifact(db, stores, state?.derivativeId as string);
    assert.equal(read.sha256, d.sha256);
    assert.equal(read.bytes.byteLength, d.byte_size);
    const doc = JSON.parse(new TextDecoder().decode(read.bytes));
    assert.equal(doc.input.sha256, original.sha256);
    assert.equal(doc.title, "SYNTHETIC treatise");
    assert.doesNotMatch(doc.sections[0].xhtml, /script|onclick/);
    for (const s of stores) assert.deepEqual(await s.get(originalKey(d.sha256 as string)), read.bytes);

    const audit = await db.query(
      "select 1 from audit_event where action = 'artifact.derive' and object_id = $1",
      [state?.derivativeId],
    );
    assert.equal(audit.rows.length, 1);
    const events = await db.query<{ payload: { change: string } }>(
      "select payload from outbox_event where topic = 'work.changed' order by seq",
    );
    assert.ok(events.rows.some((e) => e.payload.change === "derivative_stored"));
    await assertOriginalIntact(db, stores, original.artifactId, HTML);

    // Asking again returns the request as it stands: no second job, no second derivative.
    const again = await requestParse(db, admin, original.artifactId);
    assert.deepEqual(again, { jobId: req.jobId, created: false, status: "succeeded" });
    assert.deepEqual(await work(db, stores), { status: "idle" });
    const count = await db.query("select 1 from artifact where derived_from = $1", [original.artifactId]);
    assert.equal(count.rows.length, 1);
  } finally {
    await db.close();
  }
});

test("only staff with artifact.process may request a parse; only stored originals can be parsed", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const contributor = await loadActor(db, await insertPrincipal(db, ["contributor"], "contributor (test)"));
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    await assert.rejects(requestParse(db, contributor, original.artifactId), AuthorizationError);
    await assert.rejects(
      requestParse(db, admin, "00000000-0000-0000-0000-000000000000"),
      /not a stored original/,
    );
  } finally {
    await db.close();
  }
});

test("a parser crash leaves the original intact and the job failed with parse_crash; a retry with a working parser succeeds", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    const req = await requestParse(db, admin, original.artifactId);
    const outcome = await work(db, stores, { workerPath: crashWorker });
    assert.deepEqual(outcome, { status: "failed", jobId: req.jobId, next: "failed" });
    const job = await jobRow(db, req.jobId);
    assert.equal(job?.state, "failed");
    assert.equal(job?.last_error_class, "parse_crash");
    assert.match(
      job?.last_error ?? "",
      /parse_crash: the parser exited with code 1: Error: parser bug \(simulated\)/,
    );
    const state = await processingState(db, original.artifactId);
    assert.equal(state?.status, "failed");
    assert.equal(state?.reason, "parse_crash");
    assert.match(state?.detail ?? "", /parser bug \(simulated\)/);
    assert.equal(state?.derivativeId, null);
    await assertOriginalIntact(db, stores, original.artifactId, HTML);
    assert.equal((await db.query("select 1 from artifact where derived_from is not null")).rows.length, 0);

    const retry = await requestParse(db, admin, original.artifactId, { retry: true });
    assert.equal(retry.created, true);
    assert.notEqual(retry.jobId, req.jobId);
    assert.equal((await work(db, stores)).status, "succeeded");
    assert.equal((await processingState(db, original.artifactId))?.status, "succeeded");
  } finally {
    await db.close();
  }
});

test("a parser that does not finish in time leaves the original intact and the job failed with parse_timeout", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    const req = await requestParse(db, admin, original.artifactId);
    await work(db, stores, { timeoutMs: 1 });
    const job = await jobRow(db, req.jobId);
    assert.equal(job?.state, "failed");
    assert.equal(job?.last_error_class, "parse_timeout");
    assert.equal((await processingState(db, original.artifactId))?.reason, "parse_timeout");
    await assertOriginalIntact(db, stores, original.artifactId, HTML);
  } finally {
    await db.close();
  }
});

test("a hostile input is quarantined with its reason; the original stays intact and is not retried", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const bomb = buildEpub({ chapters: [["c0.xhtml", xhtml(`<p>${"a".repeat(8 * 1024 * 1024)}</p>`)]] });
    const original = await store(db, admin, stores, edition, bomb, "application/epub+zip");
    const req = await requestParse(db, admin, original.artifactId);
    await work(db, stores);
    const job = await jobRow(db, req.jobId);
    assert.equal(job?.state, "failed");
    assert.equal(job?.last_error_class, "quarantined");
    assert.match(job?.last_error ?? "", /^zip_bomb: /);
    const state = await processingState(db, original.artifactId);
    assert.equal(state?.status, "quarantined");
    assert.equal(state?.reason, "zip_bomb");
    await assertOriginalIntact(db, stores, original.artifactId, bomb);
    const retry = await requestParse(db, admin, original.artifactId, { retry: true });
    assert.deepEqual(retry, { jobId: req.jobId, created: false, status: "quarantined" });
  } finally {
    await db.close();
  }
});

test("without a granted transform decision nothing is parsed: transform_not_permitted", async () => {
  const { db, admin, edition, stores } = await setup({ transform: false });
  try {
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    const req = await requestParse(db, admin, original.artifactId);
    await work(db, stores);
    const job = await jobRow(db, req.jobId);
    assert.equal(job?.last_error_class, "transform_not_permitted");
    const state = await processingState(db, original.artifactId);
    assert.equal(state?.status, "failed");
    assert.equal(state?.reason, "transform_not_permitted");
    assert.equal((await db.query("select 1 from artifact where derived_from is not null")).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("an original with no good copy is not parsed: original_unavailable, stated", async () => {
  const { db, admin, edition, stores } = await setup();
  try {
    const original = await store(db, admin, stores, edition, HTML, "text/html");
    const junk = enc("SYNTHETIC corruption");
    for (const s of stores)
      await s.put(originalKey(original.sha256), junk, { contentType: "text/html", sha256: sha256Hex(junk) });
    const req = await requestParse(db, admin, original.artifactId);
    await work(db, stores);
    assert.equal((await jobRow(db, req.jobId))?.last_error_class, "original_unavailable");
    assert.match((await processingState(db, original.artifactId))?.detail ?? "", /the original is damaged/);
  } finally {
    await db.close();
  }
});
