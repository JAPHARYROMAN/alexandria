// Usage:
//   DATABASE_URL=postgres://... npm run migrate      (real PostgreSQL)
//   ALEXANDRIA_PGLITE_DIR=.data/dev npm run migrate  (local PGlite)
import { openFromEnv } from "./db.ts";
import { migrate } from "./migrations.ts";

if (!process.env.DATABASE_URL && !process.env.ALEXANDRIA_PGLITE_DIR) {
  console.error("Set DATABASE_URL (PostgreSQL) or ALEXANDRIA_PGLITE_DIR (local PGlite directory).");
  process.exit(2);
}
const db = await openFromEnv();
try {
  const r = await migrate(db);
  console.log(
    JSON.stringify({
      event: "migrate.done",
      driver: db.driver,
      applied: r.applied,
      alreadyApplied: r.alreadyApplied,
    }),
  );
} finally {
  await db.close();
}
