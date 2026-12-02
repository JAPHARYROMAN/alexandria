// M04-T02: the object store contract on the filesystem adapter (always) and on the S3 adapter
// against a local S3-compatible server (Versity S3 Gateway, docker-compose.test.yml) when
// ALEXANDRIA_TEST_S3 is set. Adapter-specific cases follow the contract.
import assert from "node:assert/strict";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { FsObjectStore } from "../../src/storage/fs-store.ts";
import { ObjectStoreError, sha256Hex } from "../../src/storage/object-store.ts";
import { S3ObjectStore } from "../../src/storage/s3-store.ts";
import { objectStoreContract } from "./object-store-contract.ts";
import { freshS3Store, S3_TEST_CREDENTIALS, S3_URL, tempFsStore } from "./store-helpers.ts";

objectStoreContract("filesystem", () => tempFsStore());

describe("S3-compatible server", {
  skip: S3_URL ? false : "needs ALEXANDRIA_TEST_S3 (docker compose up -d s3)",
}, () => {
  objectStoreContract("S3", () => freshS3Store());

  test("wrong credentials are refused by the server, and the error names no secret", async () => {
    const s = new S3ObjectStore({
      endpoint: S3_URL as string,
      bucket: "never-created",
      region: "us-east-1",
      accessKeyId: "alexandria-test",
      secretAccessKey: "a-wrong-secret-value",
    });
    const bytes = new TextEncoder().encode("x");
    const e = await s
      .put("k", bytes, { contentType: "text/plain", sha256: sha256Hex(bytes) })
      .catch((x) => x);
    assert.ok(e instanceof ObjectStoreError, String(e));
    assert.match(e.message, /HTTP 403/);
    assert.doesNotMatch(e.message, /a-wrong-secret-value|alexandria-test-secret/);
  });
});

test("an S3 store is configured only with a bare http(s) endpoint, a valid bucket and credentials", () => {
  const ok = { endpoint: "http://127.0.0.1:1", bucket: "abc", region: "us-east-1", ...S3_TEST_CREDENTIALS };
  assert.doesNotThrow(() => new S3ObjectStore(ok));
  for (const endpoint of ["ftp://h", "http://h/path", "http://u:p@h", "http://h/?x=1", "not a url"])
    assert.throws(() => new S3ObjectStore({ ...ok, endpoint }), `endpoint ${endpoint}`);
  for (const bucket of ["AB", "a", "a_b", "-ab"]) assert.throws(() => new S3ObjectStore({ ...ok, bucket }));
  assert.throws(() => new S3ObjectStore({ ...ok, secretAccessKey: "" }));
});

test("an unreachable S3 endpoint is an ObjectStoreError, not a hang", async () => {
  const s = new S3ObjectStore({
    endpoint: "http://127.0.0.1:9",
    bucket: "abc",
    region: "us-east-1",
    timeoutMs: 2000,
    ...S3_TEST_CREDENTIALS,
  });
  await assert.rejects(s.get("k"), ObjectStoreError);
});

test("filesystem: writes go through a temporary file that is never listed or left behind", async () => {
  const dir = await mkdtemp(join(tmpdir(), "alexandria-store-"));
  const s = new FsObjectStore(dir);
  const bytes = new TextEncoder().encode("whole");
  await s.put("w/k", bytes, { contentType: "text/plain", sha256: sha256Hex(bytes) });
  await s.put("w/j", bytes, { contentType: "text/plain", sha256: sha256Hex(bytes), ifAbsent: true });
  assert.deepEqual(await s.list(""), ["w/j", "w/k"]);
  assert.deepEqual(await readdir(join(dir, ".tmp")), [], "no temporary file left");
});

test("filesystem: a file placed under the root by something else is read as it is (the artifact layer checks hashes)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "alexandria-store-"));
  const s = new FsObjectStore(dir);
  await writeFile(join(dir, "loose"), "not written through the store");
  assert.equal(
    new TextDecoder().decode((await s.get("loose")) as Uint8Array),
    "not written through the store",
  );
  assert.deepEqual(await readdir(dir), ["loose"]);
});
