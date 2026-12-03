// The artifact stores of a running process, from its environment (M04-T06). Filesystem stores only
// until M05 chooses a provider (ADR-009): ALEXANDRIA_STORE_DIR is the primary; ALEXANDRIA_STORE_REPLICA_DIR,
// if set, holds a full second copy of every artifact.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { StoreSet } from "./artifacts.ts";
import { FsObjectStore } from "./fs-store.ts";

export function storesFromEnv(env: Record<string, string | undefined> = process.env): StoreSet | null {
  const primary = env.ALEXANDRIA_STORE_DIR;
  if (!primary) return null;
  const replica = env.ALEXANDRIA_STORE_REPLICA_DIR;
  if (replica && resolve(replica) === resolve(primary))
    throw new Error("ALEXANDRIA_STORE_REPLICA_DIR must be another directory than ALEXANDRIA_STORE_DIR");
  mkdirSync(primary, { recursive: true });
  const stores: [FsObjectStore, ...FsObjectStore[]] = [new FsObjectStore(primary, "primary")];
  if (replica) {
    mkdirSync(replica, { recursive: true });
    stores.push(new FsObjectStore(replica, "replica"));
  }
  return stores;
}
