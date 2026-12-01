// M02-T05 bounded harvest (AX-041, AX-038.02, AX-033).
//
// A cohort is a named, bounded harvest of one approved source: works from listed
// subjects and/or named works, up to maxWorks, each with up to maxEditionsPerWork
// editions and the agents its works name, within a request budget.
//
// The harvest is a sequence of steps. Each step makes at most one source request
// (outside any transaction), then commits exactly one state transition in one
// transaction, together with its audit event:
//   page      list one page of a stream; admit its records; advance the durable cursor;
//   observe   fetch one record; insert source_record (candidate, or quarantined if malformed);
//   accept    evaluate rights for index_metadata (recorded) and map: candidate → metadata_accepted
//             (or restricted / quarantined);
//   resolve   identity: link to or create the canonical work / edition / agent:
//             metadata_accepted → identity_resolved | identity_unresolved (or deferred);
//   finalize  evaluate rights for acquire (recorded): → external_only | acquisition_authorized;
//   admit     (works) the work's creators are admitted to this cohort before it is resolved, when
//             another cohort accepted the shared record;
//   settle    (works) once a work is finalized, by this cohort or another, its creators are in
//             this cohort and its editions stream is open (once per cohort and work);
//   complete  nothing left: the cohort is completed.
// All state is in the database, so a worker killed at any point resumes where the
// last commit left it. Every write is guarded under row locks (the cohort row, and the
// source_record a step moves), so a replayed step, or a concurrent step of this or another
// cohort sharing the record, is a no-op rather than a duplicate. Source records are shared
// between cohorts of a source; what a cohort owes each of its works (creators, editions) is
// applied per cohort, whichever cohort moved the record. Re-running a completed cohort writes
// nothing.
//
// Requests: each connector call first reserves one unit of the cohort's maxRequests (kept even
// if the step rolls back); every HTTP request the call makes (retries and redirect hops
// included) takes one unit of the source's daily quota in the transport (request-quota.ts).
// The source's status is re-checked in every step's transaction: a disabled source (kill
// switch) stops both requests and catalogue writes.
import { evaluateRights, type RightsAction } from "../admission/rights.ts";
import { proposeMergeCandidate, resolveWork } from "../catalogue/identity-resolution.ts";
import { attachIdentifier, createAgent, createEdition, createWork } from "../catalogue/works.ts";
import { type JobHandler, PermanentJobError } from "../compute/jobs.ts";
import { type Actor, authorize, systemActor } from "../identity/authz.ts";
import { recordAudit, sha256Json } from "../platform/audit.ts";
import { maybeOne, one, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";
import {
  type AgentDraft,
  type CanonicalDraft,
  type Connector,
  ConnectorError,
  type EditionDraft,
  type MapResult,
  parseCheckpoint,
  type RecordKind,
  type RecordRef,
  type SourcePayload,
  serializeCheckpoint,
  type WorkDraft,
} from "./connector.ts";
import { dailyQuotaExhausted } from "./request-quota.ts";
import { enqueueSourceJob } from "./source-registry.ts";

/** Record states that withhold a record from indexing (as evaluateRights reads them). */
const WITHHELD: ReadonlySet<string> = new Set(["withdrawn", "restricted", "quarantined"]);

export interface CohortDefinition {
  /** Listing streams of works (source subjects), harvested in order. */
  subjects: string[];
  /** Named works (directed harvest), admitted before any subject listing. */
  works: string[];
  /** Upper bound on works admitted to the cohort. */
  maxWorks: number;
  /** Upper bound on editions admitted per work (0: no editions). */
  maxEditionsPerWork: number;
  /**
   * Upper bound on connector calls for the whole cohort, reserved before each call (a call whose
   * step rolls back still counts); reaching it pauses the cohort. Each call makes at most
   * (maxRetries + 1) × (maxRedirects + 1) HTTP requests, all counted by the source's daily quota.
   */
  maxRequests: number;
}

/** How a source's listings are addressed. */
export interface HarvestSource<Scope> {
  connector: Connector<Scope>;
  workListing(subject: string): Scope;
  editionListing(workExternalId: string): Scope;
  /** The source's ref (with its record page URL) for a record id. */
  ref(kind: RecordKind, externalId: string): RecordRef;
}

export type StepKind =
  | "page"
  | "observe"
  | "accept"
  | "admit"
  | "resolve"
  | "finalize"
  | "settle"
  | "complete"
  | "pause";

export interface Transition {
  step: StepKind;
  /** Stream name or record external id. */
  subject: string;
  from: string | null;
  to: string;
}

export interface HarvestRun {
  cohortId: string;
  status: "completed" | "paused" | "stopped";
  transitions: number;
  requests: number;
}

export interface HarvestOptions<Scope> {
  source: HarvestSource<Scope>;
  cohortId: string;
  actor?: Actor;
  /**
   * Test hook: runs after a step is planned (and its request, if any, made) and before its transaction
   * opens; lets a test commit another worker's step in between, so this one commits on a stale plan.
   */
  beforeTransaction?: (t: Transition) => void | Promise<void>;
  /** Test hook: runs inside each step's transaction just before commit; throwing rolls the step back. */
  beforeCommit?: (t: Transition) => void | Promise<void>;
  /** Test hook: runs after each step commits; throwing simulates a crash after the commit. */
  afterCommit?: (t: Transition) => void | Promise<void>;
  /** Stop after this many committed transitions (the cohort stays resumable). */
  maxTransitions?: number;
  /** Checked before every step; true stops the run (e.g. the job's lease was lost). */
  shouldStop?: () => boolean;
}

export class HarvestError extends Error {}

export const HARVEST_ACTOR = "system:harvest";
const TERMINAL_STATES = new Set([
  "external_only",
  "acquisition_authorized",
  "quarantined",
  "restricted",
  "deferred",
]);
const KIND_ORDER = "case i.record_kind when 'agent' then 0 when 'work' then 1 else 2 end";
/** States in which a work is finalized: the cohort then settles it (creators, editions stream). */
const SETTLED_STATES = new Set(["external_only", "acquisition_authorized"]);

function validateDefinition(d: CohortDefinition): void {
  const count = (n: number, name: string, min: number) => {
    if (!Number.isSafeInteger(n) || n < min) throw new HarvestError(`${name} must be an integer >= ${min}`);
  };
  count(d.maxWorks, "maxWorks", 1);
  count(d.maxEditionsPerWork, "maxEditionsPerWork", 0);
  count(d.maxRequests, "maxRequests", 1);
  if (d.subjects.length + d.works.length === 0) throw new HarvestError("a cohort needs subjects or works");
  if (new Set(d.subjects).size !== d.subjects.length || new Set(d.works).size !== d.works.length)
    throw new HarvestError("duplicate subjects or works in the definition");
}

/**
 * Creates a cohort, or returns the existing one when the same id was created with the same
 * definition (idempotent). Only an approved source whose connector retains raw payloads can be
 * harvested: resuming after a crash maps from the stored payload, never from a refetch.
 */
export async function createCohort<Scope>(
  db: Sql,
  actor: Actor,
  sourceId: string,
  cohortId: string,
  definition: CohortDefinition,
  source: HarvestSource<Scope>,
): Promise<{ created: boolean }> {
  authorize(actor, "job.enqueue");
  validateDefinition(definition);
  const caps = source.connector.capabilities;
  if (caps.sourceId !== sourceId)
    throw new HarvestError(`connector serves ${caps.sourceId}, not ${sourceId}`);
  if (caps.rawPayload !== "retain")
    throw new HarvestError("harvest needs a connector that retains raw payloads (resume maps from them)");
  const sha = sha256Json(definition);
  return db.transaction(async (tx) => {
    const s = await maybeOne<{ status: string }>(tx, "select status from source where id = $1", [sourceId]);
    if (s?.status !== "approved") throw new HarvestError(`source ${sourceId} is not approved`);
    const existing = await maybeOne<{ definition_sha256: string; source_id: string }>(
      tx,
      "select definition_sha256, source_id from harvest_cohort where id = $1",
      [cohortId],
    );
    if (existing) {
      if (existing.definition_sha256 !== sha || existing.source_id !== sourceId)
        throw new HarvestError(`cohort ${cohortId} exists with a different definition`);
      return { created: false };
    }
    await tx.query(
      `insert into harvest_cohort(id, source_id, definition, definition_sha256, connector_version)
       values ($1, $2, $3, $4, $5)`,
      [cohortId, sourceId, JSON.stringify(definition), sha, caps.connectorVersion],
    );
    for (const [i, work] of definition.works.slice(0, definition.maxWorks).entries())
      await tx.query(
        `insert into harvest_item(cohort_id, record_kind, external_id, seq, discovered_from)
         values ($1, 'work', $2, $3, 'definition')`,
        [cohortId, work, i + 1],
      );
    for (const [i, subject] of definition.subjects.entries())
      await tx.query(
        "insert into harvest_cursor(cohort_id, stream, ordinal, scope) values ($1, $2, $3, $4)",
        [cohortId, `subject:${subject}`, i + 1, JSON.stringify(source.workListing(subject))],
      );
    await recordAudit(tx, {
      actor,
      action: "harvest.cohort_create",
      objectKind: "harvest_cohort",
      objectId: cohortId,
      after: definition,
      details: { sourceId, definitionSha256: sha, connectorVersion: caps.connectorVersion },
    });
    return { created: true };
  });
}

/**
 * Sets a paused cohort running again (e.g. on the next UTC day after its source's daily quota was
 * reached) as a new run. The pause reason is not re-checked here: if it still holds, the next step
 * pauses the cohort again before making any request. To run it through the job queue, enqueue it
 * again afterwards (enqueueHarvest): the new run number gives the new job its own idempotency key.
 */
export async function resumeCohort(
  db: Sql,
  actor: Actor,
  cohortId: string,
): Promise<{ resumed: boolean; run: number }> {
  authorize(actor, "job.enqueue");
  return db.transaction(async (tx) => {
    const c = await maybeOne<{
      status: string;
      paused_reason: string | null;
      correlation_id: string;
      run: number;
    }>(
      tx,
      "select status, paused_reason, correlation_id::text, run from harvest_cohort where id = $1 for update",
      [cohortId],
    );
    if (!c) throw new HarvestError(`unknown cohort ${cohortId}`);
    if (c.status !== "paused") return { resumed: false, run: c.run };
    await tx.query(
      `update harvest_cohort set status = 'running', paused_reason = null, run = run + 1, updated_at = now()
        where id = $1`,
      [cohortId],
    );
    await recordAudit(tx, {
      actor,
      action: "harvest.resume",
      objectKind: "harvest_cohort",
      objectId: cohortId,
      correlationId: c.correlation_id,
      details: { cohortId, from: "paused", to: "running", pausedReason: c.paused_reason, run: c.run + 1 },
    });
    return { resumed: true, run: c.run + 1 };
  });
}

/** Pauses a running cohort with a reason (an operator, or a harvest job that has run out of attempts). */
export async function pauseCohort(
  db: Sql,
  actor: Actor,
  cohortId: string,
  reason: string,
): Promise<{ paused: boolean }> {
  authorize(actor, "job.enqueue");
  if (reason.trim().length === 0) throw new HarvestError("a pause needs a reason");
  return db.transaction(async (tx) => {
    const c = await maybeOne<{ status: string; correlation_id: string }>(
      tx,
      "select status, correlation_id::text from harvest_cohort where id = $1 for update",
      [cohortId],
    );
    if (!c) throw new HarvestError(`unknown cohort ${cohortId}`);
    if (c.status !== "running") return { paused: false };
    await tx.query(
      "update harvest_cohort set status = 'paused', paused_reason = $2, updated_at = now() where id = $1",
      [cohortId, reason],
    );
    await recordAudit(tx, {
      actor,
      action: "harvest.pause",
      objectKind: "harvest_cohort",
      objectId: cohortId,
      correlationId: c.correlation_id,
      details: { cohortId, subject: cohortId, from: "running", to: "paused", reason },
    });
    return { paused: true };
  });
}

interface CohortRow {
  id: string;
  source_id: string;
  definition: CohortDefinition;
  connector_version: string;
  status: "running" | "paused" | "completed";
  requests_used: number;
  correlation_id: string;
}

interface ItemRow {
  record_kind: RecordKind;
  external_id: string;
  status: "pending" | "observed" | "gone";
  source_record_id: string | null;
  state: string | null;
  url: string | null;
}

interface CursorRow {
  stream: string;
  scope: unknown;
  checkpoint: string | null;
  admitted: number;
  pages_committed: number;
}

/**
 * Runs the cohort until it completes, pauses, maxTransitions is reached or shouldStop says so.
 * The actor (default: the harvest's system actor) must be allowed to enqueue jobs, and the
 * connector must serve the cohort's source.
 */
export async function runHarvest<Scope>(db: Sql, o: HarvestOptions<Scope>): Promise<HarvestRun> {
  authorize(o.actor ?? systemActor(HARVEST_ACTOR), "job.enqueue");
  const owner = await maybeOne<{ source_id: string }>(
    db,
    "select source_id from harvest_cohort where id = $1",
    [o.cohortId],
  );
  if (!owner) throw new HarvestError(`unknown cohort ${o.cohortId}`);
  if (o.source.connector.capabilities.sourceId !== owner.source_id)
    throw new HarvestError(
      `connector serves ${o.source.connector.capabilities.sourceId}, not ${owner.source_id} (cohort ${o.cohortId})`,
    );
  const h = new Harvest(db, o);
  let transitions = 0;
  let idle = 0;
  for (;;) {
    if ((o.maxTransitions !== undefined && transitions >= o.maxTransitions) || (o.shouldStop?.() ?? false))
      return { cohortId: o.cohortId, status: "stopped", transitions, requests: h.requests };
    const r = await h.step();
    if (r === "completed" || r === "paused")
      return { cohortId: o.cohortId, status: r, transitions, requests: h.requests };
    if (r !== "noop") {
      transitions++;
      idle = 0;
    } else if (++idle > 3) {
      // A no-op means another worker changed the state first; re-planning must then make progress.
      throw new HarvestError(`cohort ${o.cohortId} made no progress in ${idle} consecutive steps`);
    }
  }
}

type StepResult = Transition | "completed" | "paused" | "noop";

class Harvest<Scope> {
  readonly #db: Sql;
  readonly #o: HarvestOptions<Scope>;
  readonly #actor: Actor;
  readonly #c: Connector<Scope>;
  /** Source requests issued by this run (committed or not). */
  requests = 0;

  constructor(db: Sql, o: HarvestOptions<Scope>) {
    this.#db = db;
    this.#o = o;
    this.#actor = o.actor ?? systemActor(HARVEST_ACTOR);
    this.#c = o.source.connector;
  }

  async #cohort(sql: Sql, lock = false): Promise<CohortRow> {
    const c = await maybeOne<CohortRow>(
      sql,
      `select id, source_id, definition, connector_version, status, requests_used, correlation_id::text
         from harvest_cohort where id = $1 ${lock ? "for update" : ""}`,
      [this.#o.cohortId],
    );
    if (!c) throw new HarvestError(`unknown cohort ${this.#o.cohortId}`);
    return c;
  }

  /**
   * Commits one transition. `guard` re-checks, under the cohort row lock (and any row lock it takes
   * itself), that the precondition the step was planned on still holds; if not (a replay or a
   * concurrent worker got there first) nothing is written. Unless `anySourceStatus`, nothing is
   * written either while the source is not approved for index_metadata (kill switch): the next
   * step pauses the cohort.
   */
  async #commit(
    t: Transition,
    guard: (tx: Sql) => Promise<boolean>,
    write: (tx: Sql, c: CohortRow) => Promise<void>,
    anySourceStatus = false,
  ): Promise<StepResult> {
    await this.#o.beforeTransaction?.(t);
    const applied = await this.#db.transaction(async (tx) => {
      const c = await this.#cohort(tx, true);
      if (c.status !== "running") return false;
      if (!anySourceStatus && (await this.#stopReason(tx, c)) !== null) return false;
      if (!(await guard(tx))) return false;
      await write(tx, c);
      await this.#o.beforeCommit?.(t);
      return true;
    });
    if (!applied) return "noop";
    await this.#o.afterCommit?.(t);
    return t;
  }

  async #audit(
    tx: Sql,
    c: CohortRow,
    t: Transition,
    objectKind: string,
    objectId: string,
    details: Record<string, unknown> = {},
  ) {
    await recordAudit(tx, {
      actor: this.#actor,
      action: `harvest.${t.step}`,
      objectKind,
      objectId,
      correlationId: c.correlation_id,
      details: { cohortId: c.id, subject: t.subject, from: t.from, to: t.to, ...details },
    });
  }

  /**
   * Why the cohort may not write now: its source is no longer approved, or no longer permits
   * index_metadata (the harvest's own operation). Read under a share lock in a step's transaction,
   * so a concurrent disableSource waits for the step or the step sees it.
   */
  async #stopReason(sql: Sql, c: CohortRow): Promise<string | null> {
    const s = await one<{ status: string; permitted_operations: string[] }>(
      sql,
      "select status, permitted_operations from source where id = $1 for share",
      [c.source_id],
    );
    if (s.status !== "approved") return `source ${c.source_id} is ${s.status}`;
    if (!s.permitted_operations.includes("index_metadata"))
      return `source ${c.source_id} policy does not permit index_metadata`;
    return null;
  }

  async step(): Promise<StepResult> {
    const c = await this.#cohort(this.#db);
    if (c.status === "completed") return "completed";
    if (c.status === "paused") return "paused";
    const stop = await this.#stopReason(this.#db, c);
    if (stop) return this.#pause(c, stop);
    const item = await maybeOne<ItemRow>(
      this.#db,
      `select i.record_kind, i.external_id, i.status, i.source_record_id::text, sr.state, sr.url
         from harvest_item i left join source_record sr on sr.id = i.source_record_id
        where i.cohort_id = $1
          and (i.status = 'pending'
               or (i.status = 'observed' and sr.state in ('candidate', 'metadata_accepted', 'identity_resolved', 'identity_unresolved')))
        order by ${KIND_ORDER}, i.seq limit 1`,
      [c.id],
    );
    if (item) {
      if (item.status === "pending") return this.#observe(c, item);
      if (item.state === "candidate") return this.#accept(c, item);
      if (item.state === "metadata_accepted") return this.#resolve(c, item);
      return this.#finalize(c, item);
    }
    // A finalized work this cohort has not settled (another cohort finalized the shared record).
    const unsettled = await maybeOne<{ external_id: string; source_record_id: string; state: string }>(
      this.#db,
      `select i.external_id, i.source_record_id::text, sr.state
         from harvest_item i join source_record sr on sr.id = i.source_record_id
        where i.cohort_id = $1 and i.record_kind = 'work' and not i.settled
          and sr.state in ('external_only', 'acquisition_authorized')
        order by i.seq limit 1`,
      [c.id],
    );
    if (unsettled) return this.#settle(c, unsettled.external_id, unsettled.source_record_id, unsettled.state);
    const cursor = await maybeOne<CursorRow>(
      this.#db,
      `select stream, scope, checkpoint, admitted, pages_committed from harvest_cursor
        where cohort_id = $1 and not done order by ordinal limit 1`,
      [c.id],
    );
    if (cursor) return this.#page(c, cursor);
    return this.#complete(c);
  }

  // ───────────── Gates ─────────────

  /**
   * Checked before every connector call: the call's permitted operation, the source's daily quota
   * (read only: the transport reserves one unit per HTTP request it sends), then one unit of the
   * cohort's maxRequests, reserved atomically in its own statement so it holds even if the step
   * later rolls back and is exact under concurrent workers. Returns a pause step when any of them
   * stops the cohort. The kill switch (source status) is not re-read here: step() checks it before
   * planning, every step's transaction checks it again, and the transport refuses each HTTP request
   * for a source that is not approved (request-quota.ts), pausing the cohort with that policy error.
   */
  async #gate(c: CohortRow, operation: RightsAction): Promise<StepResult | null> {
    const s = await one<{ permitted_operations: string[] }>(
      this.#db,
      "select permitted_operations from source where id = $1",
      [c.source_id],
    );
    let reason: string | null = null;
    if (!s.permitted_operations.includes(operation))
      reason = `source ${c.source_id} policy does not permit ${operation}`;
    else reason = await dailyQuotaExhausted(this.#db, c.source_id);
    if (reason === null) {
      const reserved = await maybeOne<{ requests_used: number }>(
        this.#db,
        `update harvest_cohort set requests_used = requests_used + 1, updated_at = now()
          where id = $1 and status = 'running' and requests_used < (definition->>'maxRequests')::int
          returning requests_used`,
        [c.id],
      );
      if (reserved) {
        this.requests++;
        return null;
      }
      const now = await this.#cohort(this.#db);
      if (now.status !== "running") return "noop";
      reason = `request budget reached (${now.requests_used} of ${c.definition.maxRequests})`;
    }
    return this.#pause(c, reason);
  }

  async #pause(c: CohortRow, reason: string): Promise<StepResult> {
    const t: Transition = { step: "pause", subject: c.id, from: "running", to: "paused" };
    const r = await this.#commit(
      t,
      async () => true,
      async (tx) => {
        await tx.query(
          "update harvest_cohort set status = 'paused', paused_reason = $2, updated_at = now() where id = $1",
          [c.id, reason],
        );
        await this.#audit(tx, c, t, "harvest_cohort", c.id, { reason });
      },
      true,
    );
    return r === "noop" ? "noop" : "paused";
  }

  /** Permanent connector failures pause the cohort for a human; retryable ones fail the job (retried). */
  async #onConnectorError(c: CohortRow, e: unknown, what: string): Promise<StepResult> {
    if (e instanceof ConnectorError && !e.retryable)
      return this.#pause(c, `${what}: ${e.errorClass}: ${e.message}`);
    throw e;
  }

  // ───────────── Steps ─────────────

  async #page(c: CohortRow, cursor: CursorRow): Promise<StepResult> {
    const isWorks = cursor.stream.startsWith("subject:");
    const t: Transition = { step: "page", subject: cursor.stream, from: cursor.checkpoint, to: "" };
    const same = (tx: Sql) =>
      maybeOne(
        tx,
        "select 1 from harvest_cursor where cohort_id = $1 and stream = $2 and not done and checkpoint is not distinct from $3",
        [c.id, cursor.stream, cursor.checkpoint],
      ).then((r) => r !== undefined);
    const remainingIn = async (sql: Sql) =>
      isWorks
        ? c.definition.maxWorks -
          (
            await one<{ n: number }>(
              sql,
              "select count(*)::int as n from harvest_item where cohort_id = $1 and record_kind = 'work'",
              [c.id],
            )
          ).n
        : c.definition.maxEditionsPerWork - cursor.admitted;
    if ((await remainingIn(this.#db)) <= 0) {
      t.to = "done (bound reached)";
      return this.#commit(t, same, async (tx) => {
        await tx.query(
          "update harvest_cursor set done = true, updated_at = now() where cohort_id = $1 and stream = $2",
          [c.id, cursor.stream],
        );
        await this.#audit(tx, c, t, "harvest_cursor", `${c.id}/${cursor.stream}`, {
          reason: "cohort bound reached before listing",
        });
      });
    }
    const gate = await this.#gate(c, this.#c.capabilities.operations.list);
    if (gate) return gate;
    let page: Awaited<ReturnType<Connector<Scope>["list"]>>;
    try {
      const from =
        cursor.checkpoint === null ? null : parseCheckpoint(cursor.checkpoint, c.connector_version);
      page = await this.#c.list(cursor.scope as Scope, from);
    } catch (e) {
      return this.#onConnectorError(c, e, `listing ${cursor.stream}`);
    }
    // The outcome (how many admitted, whether the stream is done) is decided inside the transaction.
    return this.#commit(t, same, async (tx) => {
      const remaining = await remainingIn(tx);
      let admitted = 0;
      let observed = 0;
      // Refs already in the cohort do not count against the bound: the stream stays open until
      // `remaining` records were admitted or the listing ends.
      for (const [i, ref] of page.refs.entries()) {
        if (admitted >= remaining) break;
        const seq = await this.#admit(tx, c, ref, cursor.stream);
        if (seq === null) continue;
        admitted++;
        const payload = page.payloads?.[i];
        if (payload) {
          await this.#insertObservation(tx, c, ref, payload, "candidate");
          observed++;
        }
      }
      const done = page.next === null || admitted >= remaining;
      const next = done || page.next === null ? null : serializeCheckpoint(page.next);
      t.to = done ? "done" : "more";
      await tx.query(
        `update harvest_cursor set checkpoint = $3, done = $4, pages_committed = pages_committed + 1,
                  admitted = admitted + $5, updated_at = now()
            where cohort_id = $1 and stream = $2`,
        [c.id, cursor.stream, next, done, admitted],
      );
      await this.#audit(tx, c, t, "harvest_cursor", `${c.id}/${cursor.stream}`, {
        listed: page.refs.length,
        admitted,
        observedInline: observed,
        containerSha256: page.payloads?.find((p) => p)?.container?.sha256 ?? null,
        page: cursor.pages_committed + 1,
      });
    });
  }

  /** Admits a ref to the cohort unless already there; returns its seq, or null when it was already admitted. */
  async #admit(
    tx: Sql,
    c: CohortRow,
    ref: RecordRef | { kind: RecordKind; externalId: string },
    from: string,
  ): Promise<number | null> {
    const { rows } = await tx.query<{ seq: number }>(
      `insert into harvest_item(cohort_id, record_kind, external_id, seq, discovered_from)
       select $1, $2, $3, coalesce(max(seq), 0) + 1, $4 from harvest_item where cohort_id = $1
       on conflict (cohort_id, external_id) do nothing returning seq`,
      [c.id, ref.kind, ref.externalId, from],
    );
    return rows[0]?.seq ?? null;
  }

  /**
   * Records one observation. A record another cohort (or an earlier run) already observed keeps its
   * source_record: the cohort's item points at it and no row is added (unique source_id, external_id).
   */
  async #insertObservation(
    tx: Sql,
    c: CohortRow,
    ref: RecordRef,
    p: SourcePayload | null,
    state: "candidate" | "quarantined",
    sha?: string,
    detail?: string,
  ): Promise<void> {
    const { rows } = await tx.query<{ id: string }>(
      `insert into source_record(source_id, external_id, record_kind, url, observed_at, raw_sha256, raw_payload, connector_version, state)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (source_id, external_id) do nothing returning id::text`,
      [
        c.source_id,
        ref.externalId,
        ref.kind,
        ref.url,
        p?.observedAt ?? new Date(),
        p?.rawSha256 ?? sha,
        p ? JSON.stringify(p.body) : null,
        c.connector_version,
        state,
      ],
    );
    let id = rows[0]?.id;
    const created = id !== undefined;
    if (!id)
      id = (
        await one<{ id: string }>(
          tx,
          "select id::text from source_record where source_id = $1 and external_id = $2",
          [c.source_id, ref.externalId],
        )
      ).id;
    await tx.query(
      "update harvest_item set status = 'observed', source_record_id = $3 where cohort_id = $1 and external_id = $2",
      [c.id, ref.externalId, id],
    );
    if (created)
      await this.#audit(
        tx,
        c,
        { step: "observe", subject: ref.externalId, from: null, to: state },
        "source_record",
        id,
        {
          rawSha256: p?.rawSha256 ?? sha,
          fetchedFrom: p?.fetchedFrom ?? null,
          container: p?.container ?? null,
          ...(detail ? { detail } : {}),
        },
      );
  }

  async #observe(c: CohortRow, item: ItemRow): Promise<StepResult> {
    const ref = this.#ref(item.record_kind, item.external_id);
    const t: Transition = { step: "observe", subject: item.external_id, from: null, to: "" };
    const pending = (tx: Sql) =>
      maybeOne(
        tx,
        "select 1 from harvest_item where cohort_id = $1 and external_id = $2 and status = 'pending'",
        [c.id, item.external_id],
      ).then((r) => r !== undefined);
    // Seen before (another cohort, or another path in this one): reuse, no request.
    const known = await maybeOne<{ id: string; state: string }>(
      this.#db,
      "select id::text, state from source_record where source_id = $1 and external_id = $2",
      [c.source_id, item.external_id],
    );
    if (known) {
      // The shared record is used as it is, in whatever state; what this cohort owes a work
      // (creators admitted, editions listed) is applied by the admit/settle steps, or here at once
      // when the work is already finalized.
      t.to = `reused (${known.state})`;
      return this.#commit(t, pending, async (tx) => {
        await tx.query(
          "update harvest_item set status = 'observed', source_record_id = $3 where cohort_id = $1 and external_id = $2",
          [c.id, item.external_id, known.id],
        );
        await this.#audit(tx, c, t, "source_record", known.id, { reused: true });
        const state = (
          await one<{ state: string }>(tx, "select state from source_record where id = $1", [known.id])
        ).state;
        if (item.record_kind === "work" && SETTLED_STATES.has(state))
          await this.#applySettle(tx, c, item.external_id, known.id);
      });
    }
    const gate = await this.#gate(c, this.#c.capabilities.operations.fetch);
    if (gate) return gate;
    let r: Awaited<ReturnType<Connector<Scope>["fetch"]>>;
    try {
      r = await this.#c.fetch(ref);
    } catch (e) {
      return this.#onConnectorError(c, e, `fetching ${item.external_id}`);
    }
    if (r.status === "ok") {
      t.to = "candidate";
      return this.#commit(t, pending, (tx) => this.#insertObservation(tx, c, ref, r.payload, "candidate"));
    }
    if (r.status === "malformed") {
      t.to = "quarantined";
      return this.#commit(t, pending, (tx) =>
        this.#insertObservation(tx, c, ref, null, "quarantined", r.rawSha256, r.detail),
      );
    }
    t.to = "gone";
    return this.#commit(t, pending, async (tx) => {
      const detail = r.redirectTo ? `${r.reason}; now ${r.redirectTo.externalId}` : r.reason;
      await tx.query(
        "update harvest_item set status = 'gone', detail = $3 where cohort_id = $1 and external_id = $2",
        [c.id, item.external_id, detail],
      );
      // A moved record is followed: the target takes the place of the one that moved.
      if (r.redirectTo && r.redirectTo.kind === item.record_kind)
        await this.#admit(tx, c, r.redirectTo, `redirect:${item.external_id}`);
      await this.#audit(tx, c, t, "harvest_item", `${c.id}/${item.external_id}`, {
        reason: r.reason,
        redirectTo: r.redirectTo?.externalId ?? null,
        rawSha256: r.rawSha256,
      });
    });
  }

  #ref(kind: RecordKind, externalId: string, url?: string | null): RecordRef {
    const ref = this.#o.source.ref(kind, externalId);
    return url ? { ...ref, url } : ref;
  }

  async #payload(
    sourceRecordId: string,
    sql: Sql = this.#db,
  ): Promise<{ ref: RecordRef; mapped: MapResult }> {
    const sr = await one<{
      record_kind: RecordKind;
      external_id: string;
      url: string | null;
      observed_at: Date;
      raw_sha256: string;
      raw_payload: unknown;
    }>(
      sql,
      "select record_kind, external_id, url, observed_at, raw_sha256, raw_payload from source_record where id = $1",
      [sourceRecordId],
    );
    const ref = this.#ref(sr.record_kind, sr.external_id, sr.url);
    const payload: SourcePayload = {
      ref,
      fetchedFrom: sr.url ?? ref.url,
      observedAt: new Date(sr.observed_at),
      rawSha256: sr.raw_sha256,
      byteLength: 0,
      body: sr.raw_payload,
    };
    return { ref, mapped: this.#c.map(payload) };
  }

  /**
   * Guard: the observation is still in `state`, and this transaction holds its row lock until it
   * commits. Source records are shared by every cohort of the source, so the cohort row lock alone
   * does not serialize two cohorts' steps on one record: a second step blocks here until the first
   * commits, then sees the new state and writes nothing. The lock is FOR NO KEY UPDATE (what the
   * state UPDATE itself takes), not FOR UPDATE: it does not block another cohort's foreign-key
   * checks against the record (FOR KEY SHARE), which need no serialization.
   */
  #inState(id: string, state: string) {
    return (tx: Sql) =>
      maybeOne(tx, "select 1 from source_record where id = $1 and state = $2 for no key update", [
        id,
        state,
      ]).then((r) => r !== undefined);
  }

  async #transition(
    tx: Sql,
    c: CohortRow,
    t: Transition,
    id: string,
    details: Record<string, unknown> = {},
    links: Partial<Record<"work_id" | "edition_id" | "agent_id", string>> = {},
  ) {
    const [col, value] = Object.entries(links)[0] ?? [null, null];
    // Conditional on the state the step started from: never moves a record from a state it was not in.
    // Defence in depth: every step reaches here through #commit with #inState(id, t.from), which has
    // already checked that state and holds the row lock, so this condition cannot fail today. It
    // protects a future step written without that guard (not mutation-testable while every step has it).
    const { rows } = await tx.query(
      `update source_record set state = $2, state_changed_at = now()${col ? `, ${col} = $4` : ""}
        where id = $1 and state = $3 returning id`,
      col ? [id, t.to, t.from, value] : [id, t.to, t.from],
    );
    if (rows.length !== 1)
      throw new HarvestError(`${t.subject}: source record ${id} is no longer in state ${t.from}`);
    await this.#audit(tx, c, t, "source_record", id, details);
    // Search documents (M03-T01) are derived from the catalogue: a record newly linked to a work or
    // edition, or moved into or out of a state that withholds it from indexing, changes its work's
    // document, so the work is announced in the same transaction.
    if (col === "work_id" || col === "edition_id" || WITHHELD.has(t.from ?? "") !== WITHHELD.has(t.to)) {
      const w = await maybeOne<{ id: string | null }>(
        tx,
        `select coalesce(sr.work_id, e.work_id)::text as id
           from source_record sr left join edition e on e.id = sr.edition_id where sr.id = $1`,
        [id],
      );
      if (w?.id)
        await publish(
          tx,
          "work.changed",
          "work",
          w.id,
          { change: "observed", sourceRecordId: id },
          c.correlation_id,
        );
    }
  }

  /** Admits a mapped work's creators to the cohort; returns how many were not there yet. */
  async #admitCreators(tx: Sql, c: CohortRow, workExternalId: string, mapped: MapResult): Promise<string[]> {
    if (mapped.status !== "mapped" || mapped.draft.kind !== "work") return [];
    const added: string[] = [];
    for (const cr of mapped.draft.creators)
      if (
        (await this.#admit(
          tx,
          c,
          { kind: cr.ref.kind, externalId: cr.ref.externalId },
          `creator-of:${workExternalId}`,
        )) !== null
      )
        added.push(cr.ref.externalId);
    return added;
  }

  /** What the cohort owes one of its finalized works: its creators admitted, its editions stream open. */
  async #applySettle(tx: Sql, c: CohortRow, workExternalId: string, sourceRecordId: string): Promise<void> {
    await this.#admitCreators(tx, c, workExternalId, (await this.#payload(sourceRecordId, tx)).mapped);
    await this.#openEditions(tx, c, workExternalId);
    await tx.query("update harvest_item set settled = true where cohort_id = $1 and external_id = $2", [
      c.id,
      workExternalId,
    ]);
  }

  /** Settles a work another cohort finalized (step `settle`). */
  async #settle(
    c: CohortRow,
    externalId: string,
    sourceRecordId: string,
    state: string,
  ): Promise<StepResult> {
    const t: Transition = { step: "settle", subject: externalId, from: state, to: "settled" };
    return this.#commit(
      t,
      (tx) =>
        maybeOne(tx, "select 1 from harvest_item where cohort_id = $1 and external_id = $2 and not settled", [
          c.id,
          externalId,
        ]).then((r) => r !== undefined),
      async (tx) => {
        await this.#applySettle(tx, c, externalId, sourceRecordId);
        await this.#audit(tx, c, t, "harvest_item", `${c.id}/${externalId}`, { sourceRecordId });
      },
    );
  }

  async #recordRights(tx: Sql, c: CohortRow, id: string, action: RightsAction) {
    const ev = await evaluateRights(tx, { kind: "source_record", id }, action);
    await tx.query(
      `insert into observation_rights(source_record_id, action, allowed, reason, decision_ids, cohort_id)
       values ($1, $2, $3, $4, $5, $6) on conflict (source_record_id, action) do nothing`,
      [id, action, ev.allowed, ev.reason, ev.decisionIds, c.id],
    );
    return ev;
  }

  async #accept(c: CohortRow, item: ItemRow): Promise<StepResult> {
    const id = item.source_record_id as string;
    const { mapped } = await this.#payload(id);
    const t: Transition = { step: "accept", subject: item.external_id, from: "candidate", to: "" };
    // The outcome depends on rights evaluated inside the transaction; the label is set there.
    return this.#commit(t, this.#inState(id, "candidate"), async (tx) => {
      const rights = await this.#recordRights(tx, c, id, this.#c.capabilities.operations.fetch);
      if (!rights.allowed) {
        t.to = "restricted";
        await this.#transition(tx, c, t, id, { rights: rights.reason });
        return;
      }
      if (mapped.status === "rejected") {
        t.to = "quarantined";
        await this.#transition(tx, c, t, id, {
          rights: rights.reason,
          rejected: mapped.reason,
          issues: mapped.issues,
        });
        return;
      }
      t.to = "metadata_accepted";
      await this.#admitCreators(tx, c, item.external_id, mapped);
      await this.#transition(tx, c, t, id, {
        rights: rights.reason,
        issues: mapped.issues.map((i) => `${i.code}:${i.field}`),
        unmappedFields: Object.keys(mapped.unmapped).sort(),
      });
    });
  }

  async #resolve(c: CohortRow, item: ItemRow): Promise<StepResult> {
    const id = item.source_record_id as string;
    const { mapped } = await this.#payload(id);
    if (mapped.status !== "mapped")
      throw new HarvestError(`${item.external_id} was accepted but no longer maps`);
    // A work is resolved only after its creators: when another cohort accepted the shared record,
    // this cohort admits them first (step `admit`), so they are observed and resolved before it
    // (agents come first in step order) and the work's creator links are made.
    if (mapped.draft.kind === "work") {
      const missing = await this.#creatorsNotAdmitted(c, mapped.draft);
      if (missing.length > 0) return this.#admitStep(c, item, mapped, "metadata_accepted");
    }
    const t: Transition = { step: "resolve", subject: item.external_id, from: "metadata_accepted", to: "" };
    return this.#commit(t, this.#inState(id, "metadata_accepted"), async (tx) => {
      const draft: CanonicalDraft = mapped.draft;
      if (draft.kind === "work") await this.#resolveWork(tx, c, t, id, draft);
      else if (draft.kind === "edition") await this.#resolveEdition(tx, c, t, id, draft);
      else await this.#resolveAgent(tx, c, t, id, draft);
    });
  }

  async #creatorsNotAdmitted(c: CohortRow, d: WorkDraft): Promise<string[]> {
    if (d.creators.length === 0) return [];
    const { rows } = await this.#db.query<{ external_id: string }>(
      "select external_id from harvest_item where cohort_id = $1 and external_id = any($2::text[])",
      [c.id, d.creators.map((x) => x.ref.externalId)],
    );
    const have = new Set(rows.map((r) => r.external_id));
    return d.creators.map((x) => x.ref.externalId).filter((x) => !have.has(x));
  }

  /** Step `admit`: admits the creators of a work this cohort did not accept itself. */
  async #admitStep(c: CohortRow, item: ItemRow, mapped: MapResult, state: string): Promise<StepResult> {
    const id = item.source_record_id as string;
    const t: Transition = { step: "admit", subject: item.external_id, from: state, to: "creators admitted" };
    return this.#commit(t, this.#inState(id, state), async (tx) => {
      const added = await this.#admitCreators(tx, c, item.external_id, mapped);
      await this.#audit(tx, c, t, "harvest_item", `${c.id}/${item.external_id}`, { admitted: added });
    });
  }

  async #resolveWork(tx: Sql, c: CohortRow, t: Transition, id: string, d: WorkDraft) {
    const creators: Array<{ id: string; name: string; role: WorkDraft["creators"][number]["role"] }> = [];
    const missing: string[] = [];
    for (const cr of d.creators) {
      const a = await maybeOne<{ agent_id: string; display_name: string }>(
        tx,
        `select sr.agent_id::text, a.display_name from source_record sr join agent a on a.id = sr.agent_id
          where sr.source_id = $1 and sr.external_id = $2`,
        [c.source_id, cr.ref.externalId],
      );
      if (a) creators.push({ id: a.agent_id, name: a.display_name, role: cr.role });
      else missing.push(cr.ref.externalId);
    }
    const year = d.created?.earliest != null ? Math.floor(d.created.earliest / 10000) : null;
    const res = await resolveWork(tx, {
      title: d.title,
      creators: creators.map((x) => x.name),
      year,
      identifiers: d.identifiers,
    });
    let workId: string;
    let candidates: Array<{ workId: string; score: number; evidence: Record<string, unknown> }> = [];
    if (res.outcome === "matched") {
      workId = res.workId;
      for (const ident of d.identifiers) await attachIdentifier(tx, { work_id: workId }, ident);
      for (const [i, cr] of creators.entries())
        await tx.query(
          "insert into work_agent(work_id, agent_id, role, ordinal) values ($1, $2, $3, $4) on conflict do nothing",
          [workId, cr.id, cr.role, i],
        );
    } else {
      workId = await createWork(
        tx,
        this.#actor,
        {
          title: d.title,
          created: d.created,
          creators: creators.map((x) => ({ id: x.id, role: x.role })),
          identifiers: d.identifiers,
        },
        c.correlation_id,
      );
      candidates =
        res.outcome === "conflict"
          ? res.workIds.map((w) => ({ workId: w, score: 1, evidence: { conflict: res.via } }))
          : res.candidates.map((x) => ({ workId: x.workId, score: x.score, evidence: x.evidence }));
      for (const x of candidates)
        await proposeMergeCandidate(tx, this.#actor, workId, x.workId, x.score, x.evidence);
    }
    t.to = candidates.length > 0 ? "identity_unresolved" : "identity_resolved";
    await this.#transition(
      tx,
      c,
      t,
      id,
      {
        outcome: res.outcome,
        workId,
        via: res.outcome === "unmatched" ? [] : res.via,
        candidates: candidates.map((x) => x.workId),
        creatorsNotResolved: missing,
      },
      { work_id: workId },
    );
  }

  async #resolveEdition(tx: Sql, c: CohortRow, t: Transition, id: string, d: EditionDraft) {
    let workId: string | null = null;
    for (const w of d.works) {
      const r = await maybeOne<{ work_id: string }>(
        tx,
        "select work_id::text from source_record where source_id = $1 and external_id = $2 and work_id is not null",
        [c.source_id, w.externalId],
      );
      if (r) {
        workId = r.work_id;
        break;
      }
    }
    if (workId === null) {
      t.to = "deferred";
      await this.#transition(tx, c, t, id, {
        reason: "none of the edition's works is in the catalogue",
        works: d.works.map((w) => w.externalId),
      });
      return;
    }
    const olid = d.identifiers.find((i) => i.type === "olid_edition");
    const same = olid
      ? await maybeOne<{ edition_id: string }>(
          tx,
          "select edition_id::text from identifier where type = 'olid_edition' and value = $1 and edition_id is not null",
          [olid.value],
        )
      : null;
    if (same) {
      t.to = "identity_resolved";
      await this.#transition(
        tx,
        c,
        t,
        id,
        { outcome: "matched", editionId: same.edition_id },
        { edition_id: same.edition_id },
      );
      return;
    }
    // An ISBN already on another edition is not proof of identity (records share ISBNs in error):
    // the edition is created, and the overlap left for review.
    const isbns = d.identifiers.filter((i) => i.type === "isbn10" || i.type === "isbn13");
    const { rows: shared } = await tx.query<{ edition_id: string; type: string; value: string }>(
      `select edition_id::text, type, value from identifier where edition_id is not null and (type, value) in (select * from unnest($1::text[], $2::text[]))`,
      [isbns.map((i) => i.type), isbns.map((i) => i.value)],
    );
    const editionId = await createEdition(
      tx,
      this.#actor,
      {
        workId,
        title: d.title,
        ...(d.editionStatement ? { editionStatement: d.editionStatement } : {}),
        // Single-valued columns take a value only when the source states exactly one.
        ...(d.languages.length === 1 ? { language: d.languages[0] as string } : {}),
        ...(d.publishers.length > 0 ? { publisher: d.publishers.join("; ") } : {}),
        relationToOriginal: d.translatedFrom.length > 0 ? "translation" : "unknown",
        ...(d.translatedFrom.length === 1 ? { translatedFromLanguage: d.translatedFrom[0] as string } : {}),
        published: d.published,
        contributors: d.contributors
          .filter((x) => x.name !== null)
          .map((x) => ({ name: x.name as string, role: x.role })),
        identifiers: d.identifiers,
      },
      c.correlation_id,
    );
    t.to = shared.length > 0 ? "identity_unresolved" : "identity_resolved";
    await this.#transition(
      tx,
      c,
      t,
      id,
      { outcome: "created", editionId, sharedIsbns: shared },
      { edition_id: editionId },
    );
  }

  async #resolveAgent(tx: Sql, c: CohortRow, t: Transition, id: string, d: AgentDraft) {
    let matches: string[] = [];
    for (const type of ["olid_author", "wikidata"] as const) {
      const ident = d.identifiers.find((i) => i.type === type);
      if (!ident) continue;
      const { rows } = await tx.query<{ agent_id: string }>(
        "select distinct agent_id::text from identifier where type = $1 and value = $2 and agent_id is not null",
        [type, ident.value],
      );
      if (rows.length > 0) {
        matches = rows.map((r) => r.agent_id);
        break;
      }
    }
    if (matches.length === 1) {
      const agentId = matches[0] as string;
      for (const ident of d.identifiers) await attachIdentifier(tx, { agent_id: agentId }, ident);
      t.to = "identity_resolved";
      await this.#transition(tx, c, t, id, { outcome: "matched", agentId }, { agent_id: agentId });
      return;
    }
    // No match, or an identifier shared by several agents: a new agent; the ambiguity is left for review.
    const agentId = await createAgent(tx, { name: d.name, kind: d.agentKind, identifiers: d.identifiers });
    await recordAudit(tx, {
      actor: this.#actor,
      action: "agent.create",
      objectKind: "agent",
      objectId: agentId,
      after: { name: d.name, kind: d.agentKind, identifiers: d.identifiers },
      correlationId: c.correlation_id,
    });
    t.to = matches.length > 1 ? "identity_unresolved" : "identity_resolved";
    await this.#transition(
      tx,
      c,
      t,
      id,
      { outcome: "created", agentId, ambiguousWith: matches },
      { agent_id: agentId },
    );
  }

  async #finalize(c: CohortRow, item: ItemRow): Promise<StepResult> {
    const id = item.source_record_id as string;
    const from = item.state as string;
    const t: Transition = { step: "finalize", subject: item.external_id, from, to: "" };
    return this.#commit(t, this.#inState(id, from), async (tx) => {
      const acquire = await this.#recordRights(tx, c, id, "acquire");
      t.to = acquire.allowed ? "acquisition_authorized" : "external_only";
      await this.#transition(tx, c, t, id, { acquire: acquire.reason });
      // This cohort's own work: settled in the same transaction. Other cohorts sharing the record
      // settle it in their own `settle` step.
      if (item.record_kind === "work") await this.#applySettle(tx, c, item.external_id, id);
    });
  }

  /** Opens a finalized work's editions stream (once per cohort). */
  async #openEditions(tx: Sql, c: CohortRow, workExternalId: string): Promise<void> {
    if (c.definition.maxEditionsPerWork === 0) return;
    await tx.query(
      `insert into harvest_cursor(cohort_id, stream, ordinal, scope)
       select $1, $2, coalesce(max(ordinal), 0) + 1, $3 from harvest_cursor where cohort_id = $1
       on conflict (cohort_id, stream) do nothing`,
      [c.id, `editions:${workExternalId}`, JSON.stringify(this.#o.source.editionListing(workExternalId))],
    );
  }

  async #complete(c: CohortRow): Promise<StepResult> {
    const t: Transition = { step: "complete", subject: c.id, from: "running", to: "completed" };
    const r = await this.#commit(
      t,
      async (tx) => {
        const open = await maybeOne(
          tx,
          `select 1 from harvest_item i left join source_record sr on sr.id = i.source_record_id
            where i.cohort_id = $1 and (i.status = 'pending' or (i.status = 'observed' and not (sr.state = any($2)))
                  or (i.record_kind = 'work' and not i.settled and sr.state in ('external_only', 'acquisition_authorized')))
           union all select 1 from harvest_cursor where cohort_id = $1 and not done limit 1`,
          [c.id, [...TERMINAL_STATES]],
        );
        return open === undefined;
      },
      async (tx) => {
        const counts = await one<Record<string, number>>(
          tx,
          `select count(*) filter (where i.record_kind = 'work')::int as works,
                  count(*) filter (where i.record_kind = 'edition')::int as editions,
                  count(*) filter (where i.record_kind = 'agent')::int as agents,
                  count(*) filter (where i.status = 'gone')::int as gone
             from harvest_item i where i.cohort_id = $1`,
          [c.id],
        );
        await tx.query(
          "update harvest_cohort set status = 'completed', completed_at = now(), updated_at = now() where id = $1",
          [c.id],
        );
        await this.#audit(tx, c, t, "harvest_cohort", c.id, { ...counts, requestsUsed: c.requests_used });
      },
    );
    return r === "noop" ? "noop" : "completed";
  }
}

// ───────────── Job queue ─────────────

export const HARVEST_JOB_KIND = "harvest.cohort";

/**
 * Enqueues a cohort run on its source's queue through the policy gate. The idempotency key is the
 * source, cohort, definition and run, so enqueueing the same run again returns the existing job,
 * while a cohort resumed after a pause (a new run, resumeCohort) gets a new job.
 */
export async function enqueueHarvest(
  db: Sql,
  actor: Actor,
  cohortId: string,
): Promise<{ id: number; created: boolean }> {
  const c = await maybeOne<{ source_id: string; definition_sha256: string; run: number }>(
    db,
    "select source_id, definition_sha256, run from harvest_cohort where id = $1",
    [cohortId],
  );
  if (!c) throw new HarvestError(`unknown cohort ${cohortId}`);
  return enqueueSourceJob(db, actor, c.source_id, {
    kind: HARVEST_JOB_KIND,
    operation: "index_metadata",
    payload: { cohortId },
    // Run 1 keeps the key used before runs existed, so jobs enqueued earlier are still recognised.
    idempotencyKey: `harvest:${c.source_id}:${cohortId}:${c.definition_sha256}${c.run > 1 ? `:run${c.run}` : ""}`,
  });
}

/**
 * Job handler: runs the cohort to completion or pause. A killed worker's lease expires and the next
 * claim resumes it; a worker that loses its lease stops before its next step. When the job's last
 * attempt fails, the cohort is paused with the error, so it can be resumed (and re-enqueued) by
 * an operator instead of being left running with no job.
 */
export function harvestJobHandler<Scope>(
  db: Sql,
  sourceFor: (sourceId: string) => HarvestSource<Scope>,
): JobHandler {
  return async (job, context) => {
    const cohortId = job.payload.cohortId;
    if (typeof cohortId !== "string" || job.source_id === null)
      throw new PermanentJobError("harvest job needs a cohortId and a source");
    try {
      const run = await runHarvest(db, {
        source: sourceFor(job.source_id),
        cohortId,
        shouldStop: () => context?.signal.aborted ?? false,
      });
      return {
        result: { cohortId, status: run.status, transitions: run.transitions, requests: run.requests },
      };
    } catch (e) {
      const last = e instanceof PermanentJobError || job.attempts >= job.max_attempts;
      if (last && !(context?.signal.aborted ?? false))
        await pauseCohort(
          db,
          systemActor(HARVEST_ACTOR),
          cohortId,
          `harvest job ${job.id} failed on its last attempt: ${(e as Error).message}`,
        ).catch(() => {});
      throw e;
    }
  };
}
