// Runs parse jobs (M04-T03) in a long-lived process such as the API server (M04-T06): uploads are
// parsed without anyone running a worker by hand. Each cycle processes jobs until the queue is idle,
// then waits. One job at a time; each parse runs in its own isolated child process (run-parser.ts).
import { randomUUID } from "node:crypto";
import { runOnce } from "../compute/jobs.ts";
import type { Database } from "../platform/db.ts";
import type { StoreSet } from "../storage/artifacts.ts";
import { PARSE_KIND, PARSE_QUEUE, parseJobHandler } from "./parse-job.ts";
import type { RunOptions } from "./run-parser.ts";

export interface ParseWorker {
  /** Runs one cycle now (tests); resolves when the queue is idle. */
  drain(): Promise<number>;
  stop(): Promise<void>;
}

export function startParseWorker(
  db: Database,
  stores: StoreSet,
  options: {
    intervalMs?: number;
    parser?: RunOptions;
    onError?: (e: unknown) => void;
    autostart?: boolean;
  } = {},
): ParseWorker {
  const workerId = `parse-worker:${randomUUID()}`;
  const handlers = { [PARSE_KIND]: parseJobHandler(db, stores, options.parser ?? {}) };
  let stopped = false;
  let running: Promise<number> = Promise.resolve(0);
  let timer: NodeJS.Timeout | undefined;
  const cycle = async (): Promise<number> => {
    let done = 0;
    while (!stopped) {
      const outcome = await runOnce(db, { queue: PARSE_QUEUE, workerId, leaseSeconds: 300, handlers });
      if (outcome.status === "idle") break;
      done++;
    }
    return done;
  };
  const drain = () => {
    running = running.then(cycle, cycle).catch((e) => {
      options.onError?.(e);
      return 0;
    });
    return running;
  };
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => void drain().then(schedule), options.intervalMs ?? 2000);
  };
  if (options.autostart ?? true) schedule();
  return {
    drain,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}
