// Child process for the kill tests: claims one job, reports the claim, then hangs
// until the parent kills it (simulated crash). The target is either a PGlite data
// directory or a postgres:// URL (real PostgreSQL, M01-T12).
import { claim } from "../../../src/compute/jobs.ts";
import { openPglite, openPostgres } from "../../../src/platform/db.ts";

const [target, queue, leaseSeconds] = process.argv.slice(2);
if (!target || !queue || !leaseSeconds)
  throw new Error("usage: claim-and-hang <pgliteDataDir|postgres://url> <queue> <leaseSeconds>");
const db = /^postgres(ql)?:\/\//.test(target)
  ? await openPostgres({ connectionString: target, max: 1 })
  : await openPglite({ dataDir: target });
const job = await claim(db, { queue, workerId: `doomed-${process.pid}`, leaseSeconds: Number(leaseSeconds) });
process.stdout.write(`${JSON.stringify({ claimed: job?.id ?? null, worker: job?.lease_owner ?? null })}\n`);
setInterval(() => {}, 1 << 30);
