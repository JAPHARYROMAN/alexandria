import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Database, openPglite } from "../src/platform/db.ts";
import { migrate } from "../src/platform/migrations.ts";

/** Fresh in-memory PostgreSQL (PGlite) with all migrations applied. */
export async function freshDb(): Promise<Database> {
  const db = await openPglite();
  await migrate(db);
  return db;
}

export async function tempDir(prefix: string): Promise<{ path: string; cleanup: () => Promise<void> }> {
  const path = await mkdtemp(join(tmpdir(), `alexandria-${prefix}-`));
  return { path, cleanup: () => rm(path, { recursive: true, force: true }) };
}

/** Asserts the promise rejects with a PostgreSQL error naming the given constraint (or message fragment). */
export async function rejectsWithConstraint(p: Promise<unknown>, constraintOrMessage: string): Promise<void> {
  await assert.rejects(p, (e: unknown) => {
    const err = e as { constraint?: string; message?: string };
    const hit = err.constraint === constraintOrMessage || (err.message ?? "").includes(constraintOrMessage);
    if (!hit) {
      throw new Error(
        `expected violation of "${constraintOrMessage}", got constraint=${err.constraint} message=${err.message}`,
      );
    }
    return true;
  });
}

export async function insertPrincipal(
  db: Database,
  roles: string[],
  name = "test principal",
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into principal(kind, display_name) values ('user', $1) returning id",
    [name],
  );
  const id = rows[0]?.id;
  assert.ok(id);
  for (const role of roles) {
    await db.query("insert into principal_role(principal_id, role) values ($1, $2)", [id, role]);
  }
  return id;
}
