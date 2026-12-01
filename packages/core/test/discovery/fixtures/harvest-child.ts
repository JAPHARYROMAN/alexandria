// Worker process for the M02-T05 process-kill test. Runs one cohort against a real
// PostgreSQL database with the RECORDED Open Library fixtures and kills itself with
// SIGKILL either inside its first transaction (before commit) or right after its
// first commit. Prints "completed" when there was nothing left to do.
//   node harvest-child.ts <database-url> <cohort-id> kill-in-transaction|kill-after-commit
import { runHarvest } from "../../../src/discovery/harvest.ts";
import { openPostgres } from "../../../src/platform/db.ts";
import { openLibrarySource, recordedTransport } from "./harvest-fixtures.ts";

const [url, cohortId, mode] = process.argv.slice(2);
if (!url || !cohortId || (mode !== "kill-in-transaction" && mode !== "kill-after-commit"))
  throw new Error("usage: harvest-child.ts <database-url> <cohort-id> <mode>");

const kill = () => {
  process.stdout.write(`killed ${mode}\n`);
  process.kill(process.pid, "SIGKILL");
};
const db = await openPostgres({ connectionString: url, max: 1 });
const run = await runHarvest(db, {
  source: openLibrarySource(recordedTransport(db)),
  cohortId,
  ...(mode === "kill-in-transaction" ? { beforeCommit: kill } : { afterCommit: kill }),
});
await db.close();
process.stdout.write(`${run.status}\n`);
