// Serves the versioned API on 127.0.0.1 (never another interface without a deliberate change).
//   DATABASE_URL=postgres://... node packages/core/src/api/serve-cli.ts      (real PostgreSQL)
//   ALEXANDRIA_PGLITE_DIR=.data/dev node packages/core/src/api/serve-cli.ts  (local PGlite)
// ALEXANDRIA_API_PORT sets the port (default 8787). The database must already be migrated and its
// search documents built (node tools/m03/search-index.ts rebuild).
// Identifier queries the catalogue does not hold are asked of Open Library (M03-T04) when it is
// approved in the registry and ALEXANDRIA_HTTP_CONTACT names the operator contact; otherwise the
// responses say Open Library is unavailable and mark coverage partial.
import { openFromEnv } from "../platform/db.ts";
import { Federation, OpenLibraryFederation } from "../search/federation.ts";
import { createApiServer } from "./http.ts";

if (!process.env.DATABASE_URL && !process.env.ALEXANDRIA_PGLITE_DIR) {
  console.error("Set DATABASE_URL (PostgreSQL) or ALEXANDRIA_PGLITE_DIR (local PGlite directory).");
  process.exit(2);
}
const port = Number(process.env.ALEXANDRIA_API_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("ALEXANDRIA_API_PORT must be a port number");
  process.exit(2);
}
const db = await openFromEnv();
const federation = new Federation(db, { adapters: [OpenLibraryFederation.fromRegistry(db)] });
const server = createApiServer({ db, federation });
server.listen(port, "127.0.0.1", () =>
  console.log(
    JSON.stringify({ event: "api.listening", driver: db.driver, url: `http://127.0.0.1:${port}/api/v1` }),
  ),
);
const stop = () => server.close(() => void db.close());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
