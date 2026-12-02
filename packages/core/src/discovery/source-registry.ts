// M01-T11 source registry: the control plane for acquisition (AX-034; Doc XI).
// Import creates CANDIDATES only. Activation requires an admin and a recorded
// policy review; disabling preserves every existing record (AX-034.01).
import { parse } from "yaml";
import type { RightsAction } from "../admission/rights.ts";
import { insertJob } from "../compute/jobs.ts";
import { type Actor, actorPrincipalId, authorize } from "../identity/authz.ts";
import { recordAudit } from "../platform/audit.ts";
import { maybeOne, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";

export function sourceSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function sourceQueue(sourceId: string): string {
  return `source:${sourceId}`;
}

export interface ImportResult {
  created: string[];
  unchanged: string[];
}

/** Imports operations/source-registry.yaml entries as candidates. Never approves, never overwrites. */
export async function importRegistry(db: Sql, actor: Actor, yamlText: string): Promise<ImportResult> {
  authorize(actor, "source.register");
  const doc = parse(yamlText) as { sources?: Array<{ name?: unknown }> } | null;
  if (!doc || !Array.isArray(doc.sources)) throw new Error("registry YAML must contain a `sources` list");
  const result: ImportResult = { created: [], unchanged: [] };
  await db.transaction(async (tx) => {
    for (const s of doc.sources ?? []) {
      if (typeof s.name !== "string" || s.name.trim().length === 0)
        throw new Error("every source needs a name");
      const id = sourceSlug(s.name);
      const r = await tx.query(
        "insert into source(id, name, status) values ($1, $2, 'candidate') on conflict (id) do nothing returning id",
        [id, s.name.trim()],
      );
      if (r.rows.length === 1) {
        result.created.push(id);
        await recordAudit(tx, { actor, action: "source.register", objectKind: "source", objectId: id });
      } else {
        result.unchanged.push(id);
      }
    }
  });
  return result;
}

export interface PolicyReview {
  policyUrls: string[];
  reviewedOn: string; // YYYY-MM-DD
  reviewer: string;
  permittedOperations: RightsAction[];
  allowedHosts: string[];
  rateLimitPerMinute: number;
  maxConcurrency?: number;
  dailyRequestBudget?: number;
  /**
   * How many of the day's requests federation lookups may use (M03-end review A-M2); at most
   * dailyRequestBudget. Absent: federation sends nothing to the source.
   */
  federationDailyRequestBudget?: number;
  notes?: string;
  contact?: string;
  homepage?: string;
  protocol?: string;
}

export class SourcePolicyError extends Error {}

export async function approveSource(
  db: Sql,
  actor: Actor,
  sourceId: string,
  review: PolicyReview,
): Promise<void> {
  authorize(actor, "source.approve");
  const by = actorPrincipalId(actor);
  if (!by) throw new Error("source approval requires a named admin");
  if (review.policyUrls.length === 0 || !review.policyUrls.every((u) => /^https:\/\//.test(u))) {
    throw new SourcePolicyError("policy review must cite at least one https policy URL");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(review.reviewedOn))
    throw new SourcePolicyError("reviewedOn must be YYYY-MM-DD");
  if (review.allowedHosts.length === 0) throw new SourcePolicyError("allowedHosts must be explicit");
  if (review.permittedOperations.length === 0)
    throw new SourcePolicyError("no permitted operations recorded");
  const share = review.federationDailyRequestBudget;
  if (
    share !== undefined &&
    (!Number.isSafeInteger(share) ||
      share < 0 ||
      (review.dailyRequestBudget !== undefined && share > review.dailyRequestBudget))
  )
    throw new SourcePolicyError(
      "federationDailyRequestBudget must be a whole number within dailyRequestBudget",
    );
  await db.transaction(async (tx) => {
    const before = await maybeOne(tx, "select * from source where id = $1 for update", [sourceId]);
    if (!before) throw new SourcePolicyError(`unknown source ${sourceId}`);
    await tx.query(
      `update source set status = 'approved', policy_urls = $2, policy_reviewed_on = $3, policy_reviewer = $4,
         permitted_operations = $5, allowed_hosts = $6, rate_limit_per_minute = $7, max_concurrency = $8,
         daily_request_budget = $9, policy_notes = $10, contact = $11, homepage = coalesce($12, homepage),
         protocol = coalesce($13, protocol), approved_by = $14, approved_at = now(), disabled_reason = null,
         federation_daily_request_budget = $15, updated_at = now()
       where id = $1`,
      [
        sourceId,
        review.policyUrls,
        review.reviewedOn,
        review.reviewer,
        review.permittedOperations,
        review.allowedHosts,
        review.rateLimitPerMinute,
        review.maxConcurrency ?? null,
        review.dailyRequestBudget ?? null,
        review.notes ?? null,
        review.contact ?? null,
        review.homepage ?? null,
        review.protocol ?? null,
        by,
        share ?? null,
      ],
    );
    await tx.query(
      "update queue_control set paused = false, paused_reason = null, updated_at = now() where queue = $1",
      [sourceQueue(sourceId)],
    );
    // Federation may keep a source's metadata only while discovery and indexing are permitted: a
    // policy without them withdraws the cache now, in this transaction (M03-end review A-M3).
    if (
      !review.permittedOperations.includes("discover") ||
      !review.permittedOperations.includes("index_metadata")
    )
      await tx.query("delete from federation_cache where source_id = $1", [sourceId]);
    await recordAudit(tx, {
      actor,
      action: "source.approve",
      objectKind: "source",
      objectId: sourceId,
      before,
      after: review,
    });
    await publish(tx, "source.changed", "source", sourceId, { change: "approved" });
  });
}

export async function disableSource(db: Sql, actor: Actor, sourceId: string, reason: string): Promise<void> {
  authorize(actor, "source.disable");
  if (reason.trim().length === 0) throw new Error("disable reason is required");
  await db.transaction(async (tx) => {
    const r = await tx.query(
      "update source set status = 'disabled', disabled_reason = $2, updated_at = now() where id = $1 returning id",
      [sourceId, reason],
    );
    if (r.rows.length !== 1) throw new SourcePolicyError(`unknown source ${sourceId}`);
    // Withdrawal: federation's cached metadata of this source goes with it (M03-end review A-M3).
    await tx.query("delete from federation_cache where source_id = $1", [sourceId]);
    // Kill switch: stop claiming further work for this source. Records are untouched.
    await tx.query(
      `insert into queue_control(queue, paused, paused_reason) values ($1, true, $2)
       on conflict (queue) do update set paused = true, paused_reason = $2, updated_at = now()`,
      [sourceQueue(sourceId), `source disabled: ${reason}`],
    );
    await recordAudit(tx, {
      actor,
      action: "source.disable",
      objectKind: "source",
      objectId: sourceId,
      details: { reason },
    });
    await publish(tx, "source.changed", "source", sourceId, { change: "disabled", reason });
  });
}

export class SourceNotActiveError extends Error {}

export interface SourceJobInput {
  kind: string;
  operation: RightsAction;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}

/** Enqueues work for a source only when it is approved and its policy permits the operation (AX-039: no request without a resolved policy gate). */
export async function enqueueSourceJob(
  db: Sql,
  actor: Actor,
  sourceId: string,
  input: SourceJobInput,
): Promise<{ id: number; created: boolean }> {
  authorize(actor, "job.enqueue");
  return db.transaction(async (tx) => {
    const s = await maybeOne<{ status: string; permitted_operations: string[] }>(
      tx,
      "select status, permitted_operations from source where id = $1 for share",
      [sourceId],
    );
    if (!s) throw new SourceNotActiveError(`unknown source ${sourceId}`);
    if (s.status !== "approved")
      throw new SourceNotActiveError(`source ${sourceId} is ${s.status}, not approved`);
    if (!s.permitted_operations.includes(input.operation)) {
      throw new SourceNotActiveError(`source ${sourceId} policy does not permit ${input.operation}`);
    }
    const job = await insertJob(tx, {
      queue: sourceQueue(sourceId),
      kind: input.kind,
      payload: { ...input.payload, operation: input.operation },
      idempotencyKey: input.idempotencyKey,
      sourceId,
    });
    if (job.created) {
      await recordAudit(tx, {
        actor,
        action: "job.enqueue",
        objectKind: "job",
        objectId: String(job.id),
        details: { sourceId, kind: input.kind, operation: input.operation },
      });
    }
    return job;
  });
}
