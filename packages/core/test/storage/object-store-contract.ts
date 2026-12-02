// One contract for every object store adapter (M04-T02). Each adapter's test file calls
// objectStoreContract with a factory that returns an empty store; the same cases must pass on all.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InvalidKeyError,
  MAX_OBJECT_BYTES,
  type ObjectStore,
  ObjectStoreError,
  originalKey,
  sha256Hex,
} from "../../src/storage/object-store.ts";

const text = (s: string) => new TextEncoder().encode(s);
const put = (s: ObjectStore, key: string, bytes: Uint8Array, ifAbsent = false) =>
  s.put(key, bytes, { contentType: "application/octet-stream", sha256: sha256Hex(bytes), ifAbsent });

export function objectStoreContract(
  label: string,
  make: () => Promise<ObjectStore>,
  options: { timeout?: number } = {},
) {
  const t = { timeout: options.timeout ?? 60_000 };

  test(`${label}: bytes put under a key come back identical, every byte value included`, t, async () => {
    const s = await make();
    const all = new Uint8Array(512);
    for (let i = 0; i < all.length; i++) all[i] = i % 256;
    assert.equal(await put(s, "a/b/all-bytes.bin", all), true);
    assert.deepEqual(await s.get("a/b/all-bytes.bin"), all);
    assert.deepEqual(await s.head("a/b/all-bytes.bin"), { size: 512 });
  });

  test(`${label}: a missing key reads as null, not an error`, t, async () => {
    const s = await make();
    assert.equal(await s.get("no/such/key"), null);
    assert.equal(await s.head("no/such/key"), null);
    await s.delete("no/such/key");
  });

  test(`${label}: bytes that do not match their stated sha256 are refused`, t, async () => {
    const s = await make();
    const bytes = text("the stated hash is of other bytes");
    await assert.rejects(
      s.put("bad/hash", bytes, { contentType: "text/plain", sha256: sha256Hex(text("other")) }),
      ObjectStoreError,
    );
    assert.equal(await s.get("bad/hash"), null);
  });

  test(`${label}: a conditional write never replaces an existing object`, t, async () => {
    const s = await make();
    const first = text("first bytes");
    const second = text("second bytes, different");
    assert.equal(await put(s, "cond/key", first, true), true);
    assert.equal(await put(s, "cond/key", second, true), false);
    assert.deepEqual(await s.get("cond/key"), first);
    // An unconditional write does replace it.
    assert.equal(await put(s, "cond/key", second), true);
    assert.deepEqual(await s.get("cond/key"), second);
  });

  test(`${label}: two conditional writes of one key at once: exactly one creates it`, t, async () => {
    const s = await make();
    const bytes = Array.from({ length: 6 }, (_, i) => text(`writer ${i}`));
    const results = await Promise.all(bytes.map((b) => put(s, "race/key", b, true)));
    assert.equal(results.filter(Boolean).length, 1, `results ${results}`);
    const winner = bytes[results.indexOf(true)] as Uint8Array;
    assert.deepEqual(await s.get("race/key"), winner);
  });

  test(`${label}: list gives the keys under a prefix in order, and nothing else`, t, async () => {
    const s = await make();
    for (const k of ["p/b", "p/a/2", "p/a/1", "q/a", "pp/x"]) await put(s, k, text(k));
    assert.deepEqual(await s.list("p/"), ["p/a/1", "p/a/2", "p/b"]);
    assert.deepEqual(await s.list("p/a/"), ["p/a/1", "p/a/2"]);
    assert.deepEqual(await s.list("z/"), []);
    assert.deepEqual(await s.list(""), ["p/a/1", "p/a/2", "p/b", "pp/x", "q/a"]);
  });

  test(`${label}: delete removes an object`, t, async () => {
    const s = await make();
    await put(s, "d/x", text("to delete"));
    await s.delete("d/x");
    assert.equal(await s.get("d/x"), null);
    assert.deepEqual(await s.list("d/"), []);
  });

  test(`${label}: unsafe or malformed keys are refused before any request`, t, async () => {
    const s = await make();
    for (const key of ["", "/abs", "a/../b", "..", "A/upper", "a//b", "a/", "a b", "a\\b", "%2e%2e/x", "a/é"])
      await assert.rejects(put(s, key, text("x")), InvalidKeyError, `key ${JSON.stringify(key)}`);
    await assert.rejects(s.get("../escape"), InvalidKeyError);
  });

  test(`${label}: empty and oversized objects are refused`, t, async () => {
    const s = await make();
    await assert.rejects(put(s, "size/empty", new Uint8Array(0)), ObjectStoreError);
    await assert.rejects(put(s, "size/big", new Uint8Array(MAX_OBJECT_BYTES + 1)), ObjectStoreError);
    assert.equal(await s.get("size/big"), null);
  });

  test(`${label}: an original's content-addressed key round-trips`, t, async () => {
    const s = await make();
    const bytes = text("an original");
    const key = originalKey(sha256Hex(bytes));
    assert.match(key, /^sha256\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
    await put(s, key, bytes, true);
    assert.equal(sha256Hex((await s.get(key)) as Uint8Array), sha256Hex(bytes));
  });
}
