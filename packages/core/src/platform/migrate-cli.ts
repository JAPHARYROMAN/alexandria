// Usage: ALEXANDRIA_PGLITE_DIR=.data/dev npm run migrate
// Real PostgreSQL (DATABASE_URL) support arrives with M01-T12; until then the
// CLI refuses rather than pretending to migrate it.
import { openPglite } from "./db.ts";
import { migrate } from "./migrations.ts";

if (process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL is set, but the PostgreSQL adapter is not implemented yet (M01-T12, blocker B-01).",
  );
  process.exit(2);
}
const dataDir = process.env.ALEXANDRIA_PGLITE_DIR;
if (!dataDir) {
  console.error("Set ALEXANDRIA_PGLITE_DIR to a directory for the local PGlite database.");
  process.exit(2);
}
const db = await openPglite({ dataDir });
try {
  const r = await migrate(db);
  console.log(
    JSON.stringify({ event: "migrate.done", applied: r.applied, alreadyApplied: r.alreadyApplied }),
  );
} finally {
  await db.close();
}
