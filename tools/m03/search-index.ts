// M03 search index operations on a database named by DATABASE_URL (PostgreSQL) or
// ALEXANDRIA_PGLITE_DIR. Prints one JSON line per step.
//   node tools/m03/search-index.ts rebuild   migrate, then drop and rebuild every document (timed)
//   node tools/m03/search-index.ts cycle     run one incremental consumer cycle (timed)
//   node tools/m03/search-index.ts hash      print the document set hash
import { systemActor } from "../../packages/core/src/identity/authz.ts";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import { migrate } from "../../packages/core/src/platform/migrations.ts";
import {
  rebuildSearchDocuments,
  runSearchConsumerCycle,
  searchDocumentSetHash,
} from "../../packages/core/src/search/documents.ts";

const command = process.argv[2];
if (!["rebuild", "cycle", "hash"].includes(command ?? "")) {
  console.error("usage: node tools/m03/search-index.ts rebuild|cycle|hash");
  process.exit(2);
}
const db = await openFromEnv();
const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, driver: db.driver, ...fields }));
const timed = async <T>(f: () => Promise<T>): Promise<[T, number]> => {
  const t0 = performance.now();
  const r = await f();
  return [r, Math.round(performance.now() - t0)];
};
try {
  if (command === "rebuild") {
    const m = await migrate(db);
    log("migrate.done", { applied: m.applied });
    const counts = (
      await db.query<{ works: number; editions: number; source_records: number }>(
        `select (select count(*) from work where lifecycle = 'active')::int as works,
                (select count(*) from edition)::int as editions,
                (select count(*) from source_record)::int as source_records`,
      )
    ).rows[0];
    const [set, ms] = await timed(() => rebuildSearchDocuments(db, systemActor("system:search")));
    log("search.rebuild", { ...counts, ...set, ms });
  } else if (command === "cycle") {
    const [r, ms] = await timed(() => runSearchConsumerCycle(db));
    log("search.cycle", { ...r, ...(await searchDocumentSetHash(db)), ms });
  } else {
    log("search.hash", await searchDocumentSetHash(db));
  }
} finally {
  await db.close();
}
