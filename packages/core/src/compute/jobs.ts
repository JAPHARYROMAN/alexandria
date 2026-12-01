// M01-T07 durable job queue in PostgreSQL (Doc X control plane; AX-041, AX-044.03, AX-092).
// States: queued → leased → running → succeeded | failed | dead_letter; paused via queue_control.
// Guarantees:
//   - a job is held by at most one live lease (row lock + FOR UPDATE SKIP LOCKED);
//   - an expired lease is reclaimable; exhausted attempts go to dead_letter, never silently dropped;
//   - every claim gets a fresh lease token (fencing token); heartbeat, complete and fail must present
//     it, so a stale execution can never act on a later lease, even with the same worker id;
//   - completion commits the job's effects and its success in ONE transaction, only while the lease
//     is held and unexpired, so a worker that lost its lease cannot also commit results;
//   - source jobs pass the source policy gate (AX-039) again at claim time, so narrowing or disabling a
//     source's policy also stops work that was queued before the change.
// Limitation: proven on single-connection PGlite only; multi-connection contention needs B-01.

import { randomUUID } from "node:crypto";
import { type Actor, authorize } from "../identity/authz.ts";
import { recordAudit, sha256Json } from "../platform/audit.ts";
import type { Sql } from "../platform/db.ts";

export type JobState = "queued" | "leased" | "running" | "succeeded" | "failed" | "paused" | "dead_letter";

export interface Job {
  id: number;
  queue: string;
  kind: string;
  payload: Record<string, unknown>;
  idempotency_key: string;
  source_id: string | null;
  state: JobState;
  attempts: number;
  max_attempts: number;
  /** Fencing token for this claim: pass it to heartbeat/complete/fail. */
  lease_owner: string | null;
  correlation_id: string;
}

const JOB_COLUMNS = `id::int as id, queue, kind, payload, idempotency_key, source_id, state, attempts, max_attempts,
  lease_owner, correlation_id`;

export interface EnqueueInput {
  queue: string;
  kind: string;
  payload?: Record<string, unknown>;
  /** Derived from source identity, record version and operation (AX-041.02). */
  idempotencyKey: string;
  sourceId?: string;
  priority?: number;
  maxAttempts?: number;
  delaySeconds?: number;
}

/** Queue names reserved for source jobs; only enqueueSourceJob (policy-checked) may target them. */
export const SOURCE_QUEUE_PREFIX = "source:";

export async function enqueue(
  sql: Sql,
  actor: Actor,
  input: EnqueueInput,
): Promise<{ id: number; created: boolean }> {
  authorize(actor, "job.enqueue");
  if (input.queue.startsWith(SOURCE_QUEUE_PREFIX) || input.sourceId !== undefined) {
    throw new Error("source jobs must be enqueued through enqueueSourceJob (policy gate)");
  }
  return insertJob(sql, input);
}

/**
 * Inserts a job without authorization or policy checks. Internal to the platform: callers must have
 * performed both (enqueueSourceJob does). Even so, claim() re-checks source policy for source jobs.
 */
export async function insertJob(sql: Sql, input: EnqueueInput): Promise<{ id: number; created: boolean }> {
  const { rows } = await sql.query<{ id: number }>(
    `insert into job(queue, kind, payload, idempotency_key, source_id, priority, max_attempts, run_after)
     values ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))
     on conflict (idempotency_key) do nothing returning id::int as id`,
    [
      input.queue,
      input.kind,
      JSON.stringify(input.payload ?? {}),
      input.idempotencyKey,
      input.sourceId ?? null,
      input.priority ?? 0,
      input.maxAttempts ?? 5,
      input.delaySeconds ?? 0,
    ],
  );
  if (rows[0]) return { id: rows[0].id, created: true };
  const existing = await sql.query<{ id: number }>(
    "select id::int as id from job where idempotency_key = $1",
    [input.idempotencyKey],
  );
  const id = existing.rows[0]?.id;
  if (id === undefined) throw new Error("idempotent enqueue found neither a new nor an existing job");
  return { id, created: false };
}

export interface ClaimOptions {
  queue: string;
  workerId: string;
  leaseSeconds: number;
}

/**
 * Claims the next runnable job, or returns null. Expired, exhausted leases are dead-lettered first;
 * source jobs whose source is no longer approved for the job's operation are failed with
 * `policy_denied` instead of being handed to a worker.
 */
export async function claim(db: Sql, o: ClaimOptions): Promise<Job | null> {
  if (!(o.leaseSeconds > 0)) throw new Error("leaseSeconds must be positive");
  const token = `${o.workerId}#${randomUUID()}`;
  return db.transaction(async (tx) => {
    await tx.query(
      `update job j set state = 'failed', lease_owner = null, lease_expires_at = null,
              last_error_class = 'policy_denied',
              last_error = 'source not approved for this operation at claim time',
              finished_at = now(), updated_at = now()
        where j.queue = $1
          and not exists (select 1 from queue_control q where q.queue = j.queue and q.paused)
          and ((j.state = 'queued' and j.run_after <= now())
               or (j.state in ('leased', 'running') and j.lease_expires_at < now()))
          and (j.source_id is not null or j.queue like 'source:%')
          and not exists (
            select 1 from source s
             where s.id = coalesce(j.source_id, substr(j.queue, 8))
               and s.status = 'approved'
               and (j.payload ->> 'operation') = any(s.permitted_operations))`,
      [o.queue],
    );
    await tx.query(
      `update job set state = 'dead_letter', lease_owner = null, lease_expires_at = null,
              last_error_class = coalesce(last_error_class, 'lease_expired'),
              last_error = coalesce(last_error, 'lease expired after final attempt'),
              finished_at = now(), updated_at = now()
        where queue = $1 and state in ('leased', 'running') and lease_expires_at < now() and attempts >= max_attempts`,
      [o.queue],
    );
    const { rows } = await tx.query<Job>(
      `update job set state = 'leased', lease_owner = $2,
              lease_expires_at = now() + make_interval(secs => $3), last_heartbeat_at = now(),
              attempts = attempts + 1, updated_at = now()
        where id = (
          select j.id from job j
           where j.queue = $1
             and not exists (select 1 from queue_control q where q.queue = j.queue and q.paused)
             and ((j.state = 'queued' and j.run_after <= now())
                  or (j.state in ('leased', 'running') and j.lease_expires_at < now()))
           order by j.priority desc, j.id
           for update skip locked
           limit 1)
        returning ${JOB_COLUMNS}`,
      [o.queue, token, o.leaseSeconds],
    );
    return rows[0] ?? null;
  });
}

/** Extends the lease; false means the lease was lost and the worker must stop without committing. */
export async function heartbeat(
  db: Sql,
  jobId: number,
  leaseToken: string,
  leaseSeconds: number,
): Promise<boolean> {
  const r = await db.query(
    `update job set state = 'running', lease_expires_at = now() + make_interval(secs => $3),
            last_heartbeat_at = now(), updated_at = now()
      where id = $1 and lease_owner = $2 and state in ('leased', 'running') and lease_expires_at > now()`,
    [jobId, leaseToken, leaseSeconds],
  );
  return r.affectedRows === 1;
}

export class LeaseLostError extends Error {}

/**
 * Commits `effects` and marks the job succeeded atomically, only while `leaseToken` still holds an
 * unexpired lease. Returns false (and commits nothing) if the lease was lost or has expired.
 */
export async function complete(
  db: Sql,
  jobId: number,
  leaseToken: string,
  result: Record<string, unknown>,
  effects?: (tx: Sql) => Promise<void>,
): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const owned = await tx.query(
        `select 1 from job where id = $1 and lease_owner = $2 and state in ('leased', 'running')
           and lease_expires_at > now() for update`,
        [jobId, leaseToken],
      );
      if (owned.rows.length !== 1) throw new LeaseLostError(`job ${jobId}: lease ${leaseToken} is not held`);
      if (effects) await effects(tx);
      await tx.query(
        `update job set state = 'succeeded', result = $3, result_sha256 = $4, lease_owner = null,
                lease_expires_at = null, finished_at = now(), updated_at = now()
          where id = $1 and lease_owner = $2`,
        [jobId, leaseToken, JSON.stringify(result), sha256Json(result)],
      );
      return true;
    });
  } catch (e) {
    if (e instanceof LeaseLostError) return false;
    throw e;
  }
}

export interface FailureInput {
  errorClass: string;
  message: string;
  retryable: boolean;
}

export interface BackoffOptions {
  baseSeconds?: number;
  maxSeconds?: number;
  random?: () => number;
}

/** Exponential backoff with full-range jitter in [0.5, 1.5) × base × 2^(attempt-1), capped. */
export function backoffSeconds(attempt: number, o: BackoffOptions = {}): number {
  const base = o.baseSeconds ?? 2;
  const max = o.maxSeconds ?? 3600;
  const jitter = 0.5 + (o.random ?? Math.random)();
  return Math.min(max, base * 2 ** Math.max(0, attempt - 1) * jitter);
}

export async function fail(
  db: Sql,
  jobId: number,
  leaseToken: string,
  f: FailureInput,
  backoff: BackoffOptions = {},
): Promise<JobState | null> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ attempts: number; max_attempts: number }>(
      "select attempts, max_attempts from job where id = $1 and lease_owner = $2 and state in ('leased','running') for update",
      [jobId, leaseToken],
    );
    const j = rows[0];
    if (!j) return null;
    const next: JobState = !f.retryable ? "failed" : j.attempts >= j.max_attempts ? "dead_letter" : "queued";
    await tx.query(
      `update job set state = $3, lease_owner = null, lease_expires_at = null,
              last_error_class = $4, last_error = $5,
              run_after = case when $3 = 'queued' then now() + make_interval(secs => $6) else run_after end,
              finished_at = case when $3 = 'queued' then null else now() end, updated_at = now()
        where id = $1 and lease_owner = $2`,
      [jobId, leaseToken, next, f.errorClass, f.message.slice(0, 2000), backoffSeconds(j.attempts, backoff)],
    );
    return next;
  });
}

export async function pauseQueue(db: Sql, actor: Actor, queue: string, reason: string): Promise<void> {
  authorize(actor, "queue.pause");
  if (reason.trim().length === 0) throw new Error("pause reason is required");
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into queue_control(queue, paused, paused_reason) values ($1, true, $2)
       on conflict (queue) do update set paused = true, paused_reason = $2, updated_at = now()`,
      [queue, reason],
    );
    await recordAudit(tx, {
      actor,
      action: "queue.pause",
      objectKind: "queue",
      objectId: queue,
      details: { reason },
    });
  });
}

export async function resumeQueue(db: Sql, actor: Actor, queue: string): Promise<void> {
  authorize(actor, "queue.pause");
  await db.transaction(async (tx) => {
    await tx.query(
      "update queue_control set paused = false, paused_reason = null, updated_at = now() where queue = $1",
      [queue],
    );
    await recordAudit(tx, { actor, action: "queue.resume", objectKind: "queue", objectId: queue });
  });
}

export interface HandlerOutcome {
  result: Record<string, unknown>;
  effects?: (tx: Sql) => Promise<void>;
}

export interface HandlerContext {
  /** Aborted when a heartbeat finds the lease lost: the handler should stop before its next effect. */
  signal: AbortSignal;
}

export type JobHandler = (job: Job, context?: HandlerContext) => Promise<HandlerOutcome>;

export class PermanentJobError extends Error {}

export interface RunOnceOptions extends ClaimOptions {
  handlers: Record<string, JobHandler>;
  heartbeatEveryMs?: number;
}

export type RunOnceOutcome =
  | { status: "idle" }
  | { status: "succeeded" | "lease_lost"; jobId: number }
  | { status: "failed"; jobId: number; next: JobState | null };

/** Claims and processes at most one job, heartbeating while the handler runs. */
export async function runOnce(db: Sql, o: RunOnceOptions): Promise<RunOnceOutcome> {
  const job = await claim(db, o);
  if (!job) return { status: "idle" };
  const lease = job.lease_owner as string;
  const handler = o.handlers[job.kind];
  if (!handler) {
    const next = await fail(db, job.id, lease, {
      errorClass: "unknown_kind",
      message: `no handler for ${job.kind}`,
      retryable: false,
    });
    return { status: "failed", jobId: job.id, next };
  }
  let lost = false;
  const abort = new AbortController();
  const loseLease = () => {
    lost = true;
    abort.abort();
  };
  const timer = setInterval(
    () => {
      heartbeat(db, job.id, lease, o.leaseSeconds).then(
        (ok) => {
          if (!ok) loseLease();
        },
        () => loseLease(),
      );
    },
    o.heartbeatEveryMs ?? Math.max(50, (o.leaseSeconds * 1000) / 3),
  );
  try {
    const outcome = await handler(job, { signal: abort.signal });
    if (lost) return { status: "lease_lost", jobId: job.id };
    const ok = await complete(db, job.id, lease, outcome.result, outcome.effects);
    return ok ? { status: "succeeded", jobId: job.id } : { status: "lease_lost", jobId: job.id };
  } catch (e) {
    const err = e as Error;
    const next = await fail(db, job.id, lease, {
      errorClass: err.name || "Error",
      message: err.message,
      retryable: !(e instanceof PermanentJobError),
    });
    return { status: "failed", jobId: job.id, next };
  } finally {
    clearInterval(timer);
  }
}
