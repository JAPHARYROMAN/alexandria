// M01-T02 migration runner. Forward-only, versioned SQL files
// (NNNN_name.sql), each applied in its own transaction together with its
// schema_migrations row. Applied files are checksummed; any later edit is
// detected and refuses to run (AX-090.03).
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Sql } from "./db.ts";

export const DEFAULT_MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../db/migrations");

export interface MigrationFile {
  version: string;
  name: string;
  sha256: string;
  sql: string;
}

export class MigrationChecksumError extends Error {
  readonly version: string;
  constructor(version: string, expected: string, actual: string) {
    super(
      `migration ${version} was modified after being applied (applied sha256 ${expected}, file sha256 ${actual})`,
    );
    this.name = "MigrationChecksumError";
    this.version = version;
  }
}

export class MigrationMissingError extends Error {
  constructor(versions: string[]) {
    super(`applied migrations missing from disk: ${versions.join(", ")}`);
    this.name = "MigrationMissingError";
  }
}

const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export async function loadMigrations(dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const entries = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const files: MigrationFile[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const m = FILE_PATTERN.exec(entry);
    if (!m?.[1] || !m[2]) throw new Error(`invalid migration file name: ${entry} (expected NNNN_name.sql)`);
    if (seen.has(m[1])) throw new Error(`duplicate migration version ${m[1]}`);
    seen.add(m[1]);
    // Normalise line endings so checksums are stable across checkouts.
    const sql = (await readFile(join(dir, entry), "utf8")).replace(/\r\n/g, "\n");
    files.push({ version: m[1], name: m[2], sql, sha256: createHash("sha256").update(sql).digest("hex") });
  }
  return files;
}

export interface MigrateResult {
  applied: string[];
  alreadyApplied: number;
}

export async function migrate(db: Sql, dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrateResult> {
  const files = await loadMigrations(dir);
  await db.exec(`create table if not exists schema_migrations (
    version text primary key,
    name text not null,
    sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
    applied_at timestamptz not null default now()
  )`);
  const { rows: applied } = await db.query<{ version: string; sha256: string }>(
    "select version, sha256 from schema_migrations order by version",
  );
  const onDisk = new Map(files.map((f) => [f.version, f]));
  const missing = applied.filter((a) => !onDisk.has(a.version)).map((a) => a.version);
  if (missing.length > 0) throw new MigrationMissingError(missing);
  const appliedByVersion = new Map(applied.map((a) => [a.version, a.sha256]));

  for (const f of files) {
    const prior = appliedByVersion.get(f.version);
    if (prior !== undefined && prior !== f.sha256)
      throw new MigrationChecksumError(f.version, prior, f.sha256);
  }

  const result: MigrateResult = { applied: [], alreadyApplied: appliedByVersion.size };
  for (const f of files) {
    if (appliedByVersion.has(f.version)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(f.sql);
      await tx.query("insert into schema_migrations(version, name, sha256) values ($1, $2, $3)", [
        f.version,
        f.name,
        f.sha256,
      ]);
    });
    result.applied.push(f.version);
  }
  return result;
}
