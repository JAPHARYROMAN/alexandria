// M01-T02 acceptance tests.
import assert from "node:assert/strict";
import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { openPglite } from "../../src/platform/db.ts";
import {
  DEFAULT_MIGRATIONS_DIR,
  loadMigrations,
  MigrationChecksumError,
  MigrationMissingError,
  migrate,
} from "../../src/platform/migrations.ts";
import { tempDir } from "../helpers.ts";

describe("migration runner (M01-T02)", () => {
  let dir: { path: string; cleanup: () => Promise<void> };
  before(async () => {
    dir = await tempDir("migrations");
  });
  after(async () => {
    await dir.cleanup();
  });

  test("empty database migrates to head; re-run applies 0 migrations", async () => {
    const db = await openPglite();
    const files = await loadMigrations();
    assert.ok(files.length >= 1);
    const first = await migrate(db);
    assert.deepEqual(
      first.applied,
      files.map((f) => f.version),
    );
    const second = await migrate(db);
    assert.deepEqual(second.applied, []);
    assert.equal(second.alreadyApplied, files.length);
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from schema_migrations");
    assert.equal(rows[0]?.n, files.length);
    await db.close();
  });

  test("editing an applied migration is detected and refused", async () => {
    const work = join(dir.path, "edited");
    await cp(DEFAULT_MIGRATIONS_DIR, work, { recursive: true });
    const db = await openPglite();
    await migrate(db, work);
    const [firstFile] = await loadMigrations(work);
    assert.ok(firstFile);
    await writeFile(
      join(work, `${firstFile.version}_${firstFile.name}.sql`),
      `${firstFile.sql}\n-- tampered\n`,
    );
    await assert.rejects(migrate(db, work), MigrationChecksumError);
    await db.close();
  });

  test("a failing migration leaves the schema unchanged and is not recorded", async () => {
    const work = join(dir.path, "failing");
    await cp(DEFAULT_MIGRATIONS_DIR, work, { recursive: true });
    await writeFile(
      join(work, "9998_partial_then_error.sql"),
      "create table should_not_exist (id int);\nselect * from table_that_does_not_exist;\n",
    );
    const db = await openPglite();
    await assert.rejects(migrate(db, work), /table_that_does_not_exist/);
    const { rows: tables } = await db.query(
      "select 1 from information_schema.tables where table_name = 'should_not_exist'",
    );
    assert.equal(tables.length, 0, "partial DDL must be rolled back");
    const { rows: recorded } = await db.query("select 1 from schema_migrations where version = '9998'");
    assert.equal(recorded.length, 0);
    await db.close();
  });

  test("an applied migration missing from disk is reported", async () => {
    const work = join(dir.path, "missing");
    await cp(DEFAULT_MIGRATIONS_DIR, work, { recursive: true });
    const db = await openPglite();
    await migrate(db, work);
    await db.query("insert into schema_migrations(version, name, sha256) values ('9999', 'ghost', $1)", [
      "0".repeat(64),
    ]);
    await assert.rejects(migrate(db, work), MigrationMissingError);
    await db.close();
  });

  test("invalid migration file names are rejected", async () => {
    const work = join(dir.path, "badname");
    await cp(DEFAULT_MIGRATIONS_DIR, work, { recursive: true });
    await writeFile(join(work, "12_bad.sql"), "select 1;");
    await assert.rejects(loadMigrations(work), /invalid migration file name/);
  });
});
