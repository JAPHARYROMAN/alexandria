// M03-end review A-M4: a source's approved rate and concurrency, held in the database every process
// shares. The in-process RateLimiter spaces the requests of one process; the API's federation and a
// harvest run in different processes, and together they must still stay within the envelope (for
// Open Library: 60 a minute, one at a time). So every request a transport built from the registry
// sends first takes, in the database:
//   1. a send slot: one row per permitted concurrent request (source.max_concurrency), held by this
//      request under a lease until its response is read. A process that dies holding a slot blocks
//      the source only until the lease ends.
//   2. its start, from the source's pace row: it waits until next_start, then takes the start in one
//      conditional update (only while next_start has passed, on the database's clock) that moves
//      next_start one interval (60 s / rate_limit_per_minute) plus a margin past that moment. Two
//      requests can never both take the same start, and the start is stamped when the request is
//      about to be sent, not when it was planned, so a late local timer cannot bring two sends closer.
// Both are read from the source row each time, so a changed approval applies from the next request,
// and a start is taken only while the source is approved: a request still waiting when the source is
// disabled is refused, never sent (M03-end re-audit N8).
//
// What this guarantees exactly: starts taken in the database are at least one interval plus the
// margin apart, and never more than max_concurrency slots are held at once. A start is the moment a
// request may go out, not the moment its first byte reaches the source: after it come one database
// answer, the process's own scheduling and, when the process has no open connection to the source,
// connection setup (DNS, TCP and TLS: hundreds of milliseconds). So two requests can reach the source
// closer than one interval when the first was delayed after its start longer than the second, by more
// than the margin: a stalled process, or a first request that had to open a connection while the
// next one reused an open one (measured in the re-audit: 301 ms apart at a 500 ms interval with a
// 250 ms connection delay). The number of starts in any period, and so the rate over any minute,
// still keeps the approved envelope, and one request at a time still holds. The in-process
// RateLimiter has the same limit (D-08).
import { randomUUID } from "node:crypto";
import type { Sql } from "../platform/db.ts";
import { ConnectorError } from "./connector.ts";

export interface SharedSendSlot {
  /** When the send may happen (performance.now()), after the database's wait. */
  readonly startedAt: number;
  /** The start as the database took it (its clock, ms since the epoch): what the pace spaces. */
  readonly takenAt: number;
  /** Frees the slot; never throws (the lease ends it anyway). */
  release(): Promise<void>;
}

export interface SharedSendSlotOptions {
  /** How long a slot is held at most; longer than any request (timeout plus body). */
  leaseMs: number;
  /** How often a request waiting for a slot asks again. */
  pollMs?: number;
}

/** Added to every interval: absorbs the difference in database round trips between processes. */
export function paceMarginMs(intervalMs: number): number {
  return Math.min(50, intervalMs * 0.1);
}

/**
 * Returns the acquire function a transport calls once its in-process slot is taken. It resolves to
 * the shared slot, or to null when `deadline` (performance.now()) would pass before the request
 * could start: then nothing is held and nothing may be sent.
 */
export function sharedSendSlot(
  db: Sql,
  sourceId: string,
  options: SharedSendSlotOptions,
): (deadline?: number) => Promise<SharedSendSlot | null> {
  const holder = `${process.pid}:${randomUUID()}`;
  const pollMs = options.pollMs ?? 25;
  return async (deadline) => {
    const slot = await claim(db, sourceId, holder, options.leaseMs, pollMs, deadline);
    if (slot === null) return null;
    const free = async () => {
      await db
        .query(
          "update source_send_slot set holder = null, held_until = null where source_id = $1 and slot = $2 and holder = $3",
          [sourceId, slot, holder],
        )
        .catch(() => {});
    };
    let started: { at: number; takenAt: number } | null;
    try {
      started = await start(db, sourceId, deadline);
    } catch (e) {
      await free();
      throw e;
    }
    if (started === null) {
      await free();
      return null;
    }
    let released = false;
    return {
      startedAt: started.at,
      takenAt: started.takenAt,
      release: async () => {
        if (released) return;
        released = true;
        await free();
      },
    };
  };
}

async function claim(
  db: Sql,
  sourceId: string,
  holder: string,
  leaseMs: number,
  pollMs: number,
  deadline: number | undefined,
): Promise<number | null> {
  // One row per permitted concurrent request; rows above a lowered cap are simply never claimed.
  await db.query(
    `insert into source_send_slot (source_id, slot)
     select s.id, g from source s, generate_series(0, coalesce(s.max_concurrency, 1) - 1) g where s.id = $1
     on conflict do nothing`,
    [sourceId],
  );
  for (;;) {
    const { rows } = await db.query<{ slot: number }>(
      `update source_send_slot t
          set holder = $2, held_until = clock_timestamp() + make_interval(secs => $3::double precision / 1000)
        where (t.source_id, t.slot) = (
          select c.source_id, c.slot from source_send_slot c join source s on s.id = c.source_id
           where c.source_id = $1 and s.status = 'approved' and c.slot < coalesce(s.max_concurrency, 1)
             and (c.holder is null or c.held_until < clock_timestamp())
           order by c.slot limit 1 for update of c skip locked)
        returning t.slot`,
      [sourceId, holder, leaseMs],
    );
    const got = rows[0];
    if (got) return got.slot;
    const status = (await db.query<{ status: string }>("select status from source where id = $1", [sourceId]))
      .rows[0]?.status;
    if (status !== "approved")
      throw new ConnectorError(
        "policy",
        `source ${sourceId} is ${status ?? "unknown"}; only approved sources may be contacted`,
      );
    if (deadline !== undefined && performance.now() + pollMs >= deadline) return null;
    await sleep(pollMs);
  }
}

/**
 * Waits for the source's next start and takes it; returns when it was taken (performance.now(), and
 * the database's own time of the start), or null when the deadline would pass first (then nothing is
 * taken).
 */
async function start(
  db: Sql,
  sourceId: string,
  deadline: number | undefined,
): Promise<{ at: number; takenAt: number } | null> {
  await db.query(
    "insert into source_send_pace (source_id, next_start) values ($1, '1970-01-01T00:00:00Z') on conflict do nothing",
    [sourceId],
  );
  for (;;) {
    const r = (
      await db.query<{ wait_ms: number; interval_ms: number | null; status: string }>(
        `select greatest(0, extract(epoch from (p.next_start - clock_timestamp())) * 1000)::double precision as wait_ms,
                (60000.0 / s.rate_limit_per_minute)::double precision as interval_ms, s.status
           from source_send_pace p join source s on s.id = p.source_id
          where p.source_id = $1`,
        [sourceId],
      )
    ).rows[0];
    if (r && r.status !== "approved")
      throw new ConnectorError(
        "policy",
        `source ${sourceId} is ${r.status}; only approved sources may be contacted`,
      );
    const interval = Number(r?.interval_ms);
    if (!r || !(interval > 0))
      throw new ConnectorError("policy", `source ${sourceId} has no approved rate limit`);
    const wait = Number(r.wait_ms);
    if (deadline !== undefined && performance.now() + wait >= deadline) return null;
    if (wait > 0) await sleep(Math.ceil(wait));
    // Taken only if next_start has passed and the source is still approved: a request that lost the
    // race (or whose timer fired a little early, or whose source was disabled meanwhile) reads again.
    const step = interval + paceMarginMs(interval);
    const taken = await db.query<{ taken_ms: number }>(
      `update source_send_pace
          set next_start = clock_timestamp() + make_interval(secs => $2::double precision / 1000)
        where source_id = $1 and next_start <= clock_timestamp()
          and exists (select 1 from source s where s.id = $1 and s.status = 'approved')
        returning (extract(epoch from next_start) * 1000 - $2::double precision)::double precision as taken_ms`,
      [sourceId, step],
    );
    const row = taken.rows[0];
    if (row) return { at: performance.now(), takenAt: Number(row.taken_ms) };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
