// Database access boundary. Domain modules depend only on `Sql`, never on a
// driver. ADR-003: PGlite (in-process PostgreSQL) for unit/contract tests and
// local development; real PostgreSQL through node-postgres (M01-T12).
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import pg from "pg";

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
  // pg_trgm is the one contrib extension the schema uses (0007); PostgreSQL ships it in contrib.
  const extensions = { pg_trgm };
  const pg = options.dataDir
    ? await PGlite.create({ dataDir: options.dataDir, extensions })
    : await PGlite.create({ extensions });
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

const INT8_OID = 20;

/**
 * int8 → number, matching PGlite, so domain code sees the same types on both drivers.
 * Refuses values outside the safe-integer range rather than silently rounding them
 * (historical date keys reach ~1e14 for deep time, well inside 2^53).
 */
function parseInt8(text: string): number {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) throw new RangeError(`int8 value ${text} exceeds the safe integer range`);
  return n;
}

const PG_TYPES = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === INT8_OID && format !== "binary") return parseInt8;
    // biome-ignore lint/suspicious/noExplicitAny: pg's overloaded getTypeParser signature
    return (pg.types.getTypeParser as any)(oid, format);
  },
};

interface PgQueryable {
  query(text: string, params?: unknown[]): Promise<pg.QueryResult>;
}

function pgResult<T>(r: pg.QueryResult | pg.QueryResult[]): QueryResult<T> {
  // A multi-statement simple query returns one result per statement; report the last.
  const last = Array.isArray(r) ? r[r.length - 1] : r;
  return { rows: (last?.rows ?? []) as T[], affectedRows: last?.rowCount ?? 0 };
}

function wrapPgClient(client: PgQueryable): Sql {
  const sql: Sql = {
    inTransaction: true,
    async query<T>(text: string, params: readonly unknown[] = []) {
      return pgResult<T>(await client.query(text, [...params]));
    },
    async exec(text: string) {
      await client.query(text);
    },
    transaction<T>(fn: (inner: Sql) => Promise<T>) {
      return fn(sql);
    },
  };
  return sql;
}

export interface PostgresOptions {
  connectionString: string;
  /** Pool size; each concurrent transaction holds one connection. */
  max?: number;
  applicationName?: string;
}

/** Real PostgreSQL through a node-postgres pool. Transactions use one pooled connection each. */
export async function openPostgres(options: PostgresOptions): Promise<Database> {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    application_name: options.applicationName ?? "alexandria",
    types: PG_TYPES,
  });
  // Errors on idle clients (e.g. server restart) must not crash the process; the next query fails instead.
  pool.on("error", () => {});
  // Fail fast on a bad URL or unreachable server.
  const probe = await pool.connect();
  probe.release();
  const db: Database = {
    driver: "postgres",
    inTransaction: false,
    async query<T>(text: string, params: readonly unknown[] = []) {
      return pgResult<T>(await pool.query(text, [...params]));
    },
    async exec(text: string) {
      await pool.query(text);
    },
    async transaction<T>(fn: (tx: Sql) => Promise<T>) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("begin");
        const result = await fn(wrapPgClient(client));
        await client.query("commit");
        return result;
      } catch (e) {
        try {
          await client.query("rollback");
        } catch {
          broken = true; // connection unusable: destroy it instead of returning it to the pool
        }
        throw e;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
  return db;
}

/** Opens PostgreSQL when DATABASE_URL is set, otherwise PGlite (in memory or at ALEXANDRIA_PGLITE_DIR). */
export async function openFromEnv(env: Record<string, string | undefined> = process.env): Promise<Database> {
  if (env.DATABASE_URL) return openPostgres({ connectionString: env.DATABASE_URL });
  return openPglite(env.ALEXANDRIA_PGLITE_DIR ? { dataDir: env.ALEXANDRIA_PGLITE_DIR } : {});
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
