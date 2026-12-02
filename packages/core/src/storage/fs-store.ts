// Filesystem object store (M04-T02): one file per object under a root directory. Writes go to a
// temporary file that is renamed into place, so a reader never sees a partly written object, and
// `ifAbsent` uses an exclusive link so two writers cannot both create the same key.
import { randomUUID } from "node:crypto";
import { link, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  assertKey,
  checkSize,
  type ObjectHead,
  type ObjectStore,
  ObjectStoreError,
  sha256Hex,
} from "./object-store.ts";

const TMP = ".tmp";

export class FsObjectStore implements ObjectStore {
  readonly name: string;
  readonly #root: string;

  constructor(root: string, name = "fs") {
    this.#root = resolve(root);
    this.name = name;
  }

  #path(key: string): string {
    assertKey(key);
    const p = resolve(this.#root, ...key.split("/"));
    if (!p.startsWith(this.#root + sep))
      throw new ObjectStoreError(this.name, "path", "key escapes the root");
    return p;
  }

  async put(
    key: string,
    bytes: Uint8Array,
    options: { contentType: string; sha256: string; ifAbsent?: boolean },
  ): Promise<boolean> {
    const target = this.#path(key);
    checkSize(this.name, bytes);
    if (sha256Hex(bytes) !== options.sha256)
      throw new ObjectStoreError(this.name, "put", "bytes do not match the stated sha256");
    const tmpDir = join(this.#root, TMP);
    await mkdir(tmpDir, { recursive: true });
    await mkdir(dirname(target), { recursive: true });
    const tmp = join(tmpDir, randomUUID());
    await writeFile(tmp, bytes, { flag: "wx" });
    try {
      if (options.ifAbsent) {
        try {
          await link(tmp, target); // fails with EEXIST when the key exists
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
          throw e;
        }
        return true;
      }
      await rename(tmp, target);
      return true;
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.#path(key)));
    } catch (e) {
      if (isMissing(e)) return null;
      throw e;
    }
  }

  async head(key: string): Promise<ObjectHead | null> {
    try {
      const s = await stat(this.#path(key));
      return s.isFile() ? { size: s.size } : null;
    } catch (e) {
      if (isMissing(e)) return null;
      throw e;
    }
  }

  async list(prefix: string): Promise<string[]> {
    if (prefix !== "") assertKey(prefix.replace(/\/$/, "") || "x");
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (e) {
        if (isMissing(e)) return;
        throw e;
      }
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          if (dir === this.#root && e.name === TMP) continue;
          await walk(p);
        } else if (e.isFile()) {
          const key = relative(this.#root, p).split(sep).join("/");
          if (key.startsWith(prefix)) out.push(key);
        }
      }
    };
    await walk(this.#root);
    return out.sort();
  }

  async delete(key: string): Promise<void> {
    await rm(this.#path(key), { force: true });
  }
}

function isMissing(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}
