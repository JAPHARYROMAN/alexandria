// Object stores for tests: a filesystem store in a new temporary directory, and a store in a new
// bucket of the local S3 test server (docker-compose.test.yml) when ALEXANDRIA_TEST_S3 is set.
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FsObjectStore } from "../../src/storage/fs-store.ts";
import { S3ObjectStore } from "../../src/storage/s3-store.ts";

export const S3_URL = process.env.ALEXANDRIA_TEST_S3;
/** Throwaway credentials of the local test container (docker-compose.test.yml); not secrets. */
export const S3_TEST_CREDENTIALS = {
  accessKeyId: "alexandria-test",
  secretAccessKey: "alexandria-test-secret-not-a-credential",
};

export async function tempFsStore(name = "fs"): Promise<FsObjectStore> {
  return new FsObjectStore(await mkdtemp(join(tmpdir(), "alexandria-store-")), name);
}

/** A store in a new bucket of the local S3 test server. */
export async function freshS3Store(name = "s3"): Promise<S3ObjectStore> {
  if (!S3_URL) throw new Error("freshS3Store needs ALEXANDRIA_TEST_S3");
  const s = new S3ObjectStore({
    endpoint: S3_URL,
    bucket: `t-${randomUUID()}`,
    region: "us-east-1",
    name,
    ...S3_TEST_CREDENTIALS,
  });
  await s.ensureBucket();
  return s;
}
