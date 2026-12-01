import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { type Database, openPglite, openPostgres } from "../src/platform/db.ts";
import { migrate } from "../src/platform/migrations.ts";

/** Set DATABASE_URL to run the suite against real PostgreSQL (M01-T12); otherwise PGlite. */
export const PG_URL = process.env.DATABASE_URL;
export const TEST_DRIVER: Database["driver"] = PG_URL ? "postgres" : "pglite";

async function adminQuery(text: string): Promise<void> {
  const client = new pg.Client({ connectionString: PG_URL });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

/** URL of `name` on the DATABASE_URL server. */
export function pgDatabaseUrl(name: string): string {
  const url = new URL(PG_URL as string);
  url.pathname = `/${name}`;
  return url.toString();
}

/**
 * A fresh, fully migrated database. PGlite: in memory. PostgreSQL: a new database
 * created for this test and dropped by close(), so tests never share state.
 */
export async function freshDb(options: { max?: number } = {}): Promise<Database> {
  if (!PG_URL) {
    const db = await openPglite();
    await migrate(db);
    return db;
  }
  return (await freshPostgres(options)).db;
}

/** A fresh, migrated PostgreSQL database and its URL (for child processes); needs DATABASE_URL. */
export async function freshPostgres(options: { max?: number } = {}): Promise<{ db: Database; url: string }> {
  if (!PG_URL) throw new Error("freshPostgres needs DATABASE_URL");
  const name = `alx_test_${randomUUID().replaceAll("-", "")}`;
  await adminQuery(`create database ${name}`);
  const url = pgDatabaseUrl(name);
  const db = await openPostgres({ connectionString: url, max: options.max ?? 4 });
  await migrate(db);
  return {
    url,
    db: {
      ...db,
      close: async () => {
        await db.close();
        await adminQuery(`drop database ${name} with (force)`);
      },
    },
  };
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
