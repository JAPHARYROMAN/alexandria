// Database access boundary. Domain modules depend only on `Sql`, never on a
// driver. ADR-003: PGlite (in-process PostgreSQL) for unit/contract tests and
// local development; real PostgreSQL adapter arrives with M01-T12 (B-01).
import { PGlite } from "@electric-sql/pglite";

export type Row = Record<string, unknown>;

export interface QueryResult<T> {
  rows: T[];
  affectedRows: number;
}

export interface Sql {
  query<T = Row>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>;
  exec(text: string): Promise<void>;
  /** Runs fn atomically. Inside an existing transaction it joins that transaction. */
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
  readonly inTransaction: boolean;
}

export interface Database extends Sql {
  close(): Promise<void>;
  readonly driver: "pglite" | "postgres";
}

interface PgliteLike {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(text: string): Promise<unknown>;
}

function wrapTx(tx: PgliteLike): Sql {
  const sql: Sql = {
    inTransaction: true,
    async query<T>(text: string, params: readonly unknown[] = []) {
      const r = await tx.query<T>(text, [...params]);
      return { rows: r.rows, affectedRows: r.affectedRows ?? 0 };
    },
    async exec(text: string) {
      await tx.exec(text);
    },
    transaction<T>(fn: (inner: Sql) => Promise<T>) {
      return fn(sql);
    },
  };
  return sql;
}

export interface OpenOptions {
  /** Filesystem directory for durable storage; omit for an in-memory database. */
  dataDir?: string;
}

export async function openPglite(options: OpenOptions = {}): Promise<Database> {
  const pg = options.dataDir ? await PGlite.create({ dataDir: options.dataDir }) : await PGlite.create();
  const db: Database = {
    driver: "pglite",
    inTransaction: false,
    async query<T>(text: string, params: readonly unknown[] = []) {
      const r = await pg.query<T>(text, [...params]);
      return { rows: r.rows, affectedRows: r.affectedRows ?? 0 };
    },
    async exec(text: string) {
      await pg.exec(text);
    },
    transaction<T>(fn: (tx: Sql) => Promise<T>) {
      return pg.transaction((tx) => fn(wrapTx(tx)));
    },
    close: () => pg.close(),
  };
  return db;
}

/** Returns exactly one row or throws; avoids silent `undefined` on empty results. */
export async function one<T = Row>(sql: Sql, text: string, params: readonly unknown[] = []): Promise<T> {
  const { rows } = await sql.query<T>(text, params);
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) {
    throw new Error(`expected exactly one row, got ${rows.length}`);
  }
  return row;
}

export async function maybeOne<T = Row>(
  sql: Sql,
  text: string,
  params: readonly unknown[] = [],
): Promise<T | undefined> {
  const { rows } = await sql.query<T>(text, params);
  if (rows.length > 1) throw new Error(`expected at most one row, got ${rows.length}`);
  return rows[0];
}
