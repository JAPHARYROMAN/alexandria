// Object stores hold artifact bytes (M04-T02, ADR-009). An ObjectStore is deliberately small: it
// puts, gets, heads, lists and deletes whole objects by key. Integrity, copies and restoration are
// the artifact layer's job (artifacts.ts), so every adapter is checked by one contract suite
// (test/storage/object-store-contract.ts) and nothing above it depends on which adapter is used.
import { createHash } from "node:crypto";

/** Largest object an adapter accepts in one put (G1 texts and EPUBs are far smaller). */
export const MAX_OBJECT_BYTES = 64 * 1024 * 1024;

/** Keys: lowercase, slash-separated, no "..", no leading slash (safe as a path and as an S3 key). */
const KEY = /^[a-z0-9][a-z0-9/._-]*$/;

export class InvalidKeyError extends Error {
  constructor(key: string) {
    super(`invalid object key: ${JSON.stringify(key).slice(0, 80)}`);
    this.name = "InvalidKeyError";
  }
}

/** The store refused or failed an operation (network, permissions, server error). */
export class ObjectStoreError extends Error {
  constructor(store: string, operation: string, detail: string) {
    super(`${store}: ${operation} failed: ${detail}`);
    this.name = "ObjectStoreError";
  }
}

export function assertKey(key: string): void {
  if (key.length > 512 || !KEY.test(key) || key.includes("..") || key.includes("//") || key.endsWith("/"))
    throw new InvalidKeyError(key);
}

export interface ObjectHead {
  size: number;
}

export interface ObjectStore {
  /** Short stable name recorded with each copy ("fs", "s3", "replica-1"…). */
  readonly name: string;
  /**
   * Writes `bytes` under `key`. With `ifAbsent`, an existing object is left untouched and the call
   * returns false; otherwise it returns true. `sha256` (hex) lets the adapter or server check the
   * bytes on the way in where it can.
   */
  put(
    key: string,
    bytes: Uint8Array,
    options: { contentType: string; sha256: string; ifAbsent?: boolean },
  ): Promise<boolean>;
  /** The object's bytes, or null when there is no such object. */
  get(key: string): Promise<Uint8Array | null>;
  head(key: string): Promise<ObjectHead | null>;
  /** Keys under `prefix`, in ascending order. */
  list(prefix: string): Promise<string[]>;
  /** Removes the object; removing a missing object is not an error. */
  delete(key: string): Promise<void>;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Content-addressed key of an original: never reused for other bytes. */
export function originalKey(sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("sha256 must be 64 lowercase hex characters");
  return `sha256/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`;
}

export function checkSize(store: string, bytes: Uint8Array): void {
  if (bytes.byteLength === 0) throw new ObjectStoreError(store, "put", "empty object");
  if (bytes.byteLength > MAX_OBJECT_BYTES)
    throw new ObjectStoreError(
      store,
      "put",
      `object of ${bytes.byteLength} bytes exceeds ${MAX_OBJECT_BYTES}`,
    );
}
