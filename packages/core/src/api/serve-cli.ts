// Serves the versioned API on 127.0.0.1 (never another interface without a deliberate change).
//   DATABASE_URL=postgres://... node packages/core/src/api/serve-cli.ts      (real PostgreSQL)
//   ALEXANDRIA_PGLITE_DIR=.data/dev node packages/core/src/api/serve-cli.ts  (local PGlite)
// ALEXANDRIA_API_PORT sets the port (default 8787). The database must already be migrated and its
// search documents built (node tools/m03/search-index.ts rebuild).
// Identifier queries the catalogue does not hold are asked of Open Library (M03-T04) when it is
// approved in the registry and ALEXANDRIA_HTTP_CONTACT names the operator contact; otherwise the
// responses say Open Library is unavailable and mark coverage partial.
// The search-document consumer runs every ALEXANDRIA_SEARCH_CYCLE_MS (default 5000) in this process,
// so harvests and source changes reach search without a cycle run by hand; rights changes are also
// applied before each search and work page is answered (M03-end review A-H1). Federation answers
// past their expiry are deleted when the process starts and every 10 minutes (A-M3).
// Staff routes (M04-T06) are served when ALEXANDRIA_SESSION_SECRET is set; they also need
// ALEXANDRIA_STORE_DIR (and optionally ALEXANDRIA_STORE_REPLICA_DIR) for contributed files, and parse
// uploads in this process. A secret that is set but weak stops the server (fail closed).
import { loadSessionSecret } from "../identity/session.ts";
import { openFromEnv } from "../platform/db.ts";
import { startParseWorker } from "../processing/parse-worker.ts";
import { startSearchConsumerLoop } from "../search/documents.ts";
import { Federation, OpenLibraryFederation, purgeExpiredFederationCache } from "../search/federation.ts";
import { storesFromEnv } from "../storage/stores-from-env.ts";
import { createApiServer } from "./http.ts";
import type { StaffOptions } from "./staff-routes.ts";

if (!process.env.DATABASE_URL && !process.env.ALEXANDRIA_PGLITE_DIR) {
  console.error("Set DATABASE_URL (PostgreSQL) or ALEXANDRIA_PGLITE_DIR (local PGlite directory).");
  process.exit(2);
}
const port = Number(process.env.ALEXANDRIA_API_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("ALEXANDRIA_API_PORT must be a port number");
  process.exit(2);
}
const cycleMs = Number(process.env.ALEXANDRIA_SEARCH_CYCLE_MS ?? 5000);
if (!Number.isInteger(cycleMs) || cycleMs < 100) {
  console.error("ALEXANDRIA_SEARCH_CYCLE_MS must be a whole number of milliseconds, at least 100");
  process.exit(2);
}
let staff: StaffOptions | null = null;
if (process.env.ALEXANDRIA_SESSION_SECRET !== undefined) {
  try {
    const secret = loadSessionSecret();
    const stores = storesFromEnv();
    if (!stores) throw new Error("staff sign-in needs ALEXANDRIA_STORE_DIR for contributed files");
    staff = { secret, stores };
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
}
const db = await openFromEnv();
const federation = new Federation(db, { adapters: [OpenLibraryFederation.fromRegistry(db)] });
const server = createApiServer({ db, federation, staff });
const parser = staff
  ? startParseWorker(db, staff.stores, {
      onError: (e) => console.error(JSON.stringify({ event: "parse.worker_failed", error: String(e) })),
    })
  : null;
if (!staff)
  console.log(
    JSON.stringify({ event: "api.staff_disabled", reason: "ALEXANDRIA_SESSION_SECRET is not set" }),
  );
const consumer = startSearchConsumerLoop(db, {
  intervalMs: cycleMs,
  onError: (e) => console.error(JSON.stringify({ event: "search.cycle_failed", error: String(e) })),
});
const PURGE_EVERY_MS = 10 * 60 * 1000;
const purge = () =>
  purgeExpiredFederationCache(db).catch((e) =>
    console.error(JSON.stringify({ event: "federation.purge_failed", error: String(e) })),
  );
void purge();
const purger = setInterval(purge, PURGE_EVERY_MS);
purger.unref();
server.listen(port, "127.0.0.1", () =>
  console.log(
    JSON.stringify({ event: "api.listening", driver: db.driver, url: `http://127.0.0.1:${port}/api/v1` }),
  ),
);
const stop = () => {
  clearInterval(purger);
  server.close(() => void Promise.all([consumer.stop(), parser?.stop()]).then(() => db.close()));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
