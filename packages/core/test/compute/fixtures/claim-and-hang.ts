// Child process for the kill test: claims one job on a file-backed database,
// reports the claim, then hangs until the parent kills it (simulated crash).
import { claim } from "../../../src/compute/jobs.ts";
import { openPglite } from "../../../src/platform/db.ts";

const [dataDir, queue, leaseSeconds] = process.argv.slice(2);
if (!dataDir || !queue || !leaseSeconds)
  throw new Error("usage: claim-and-hang <dataDir> <queue> <leaseSeconds>");
const db = await openPglite({ dataDir });
const job = await claim(db, { queue, workerId: `doomed-${process.pid}`, leaseSeconds: Number(leaseSeconds) });
process.stdout.write(`${JSON.stringify({ claimed: job?.id ?? null, worker: job?.lease_owner ?? null })}\n`);
setInterval(() => {}, 1 << 30);
