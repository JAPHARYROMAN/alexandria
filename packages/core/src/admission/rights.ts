// M01-T06 rights decisions and policy evaluation (Doc XI admission table; AX-100).
// Rules, in order:
//   1. Decisions apply to exactly the object they name: rights never inherit from
//      a work to its editions or artifacts (a modern translation of an ancient
//      text is not public domain because the original is — AX-024 scenario).
//   2. An active denial overrides any grant.
//   3. An active (unrevoked, unexpired, jurisdiction-matching) grant permits.
//      "Active" is judged at the evaluation instant: a decision revoked after
//      `at` still counts when evaluating `at`.
//   4. Jurisdiction: with a jurisdiction, global and that country's decisions
//      apply. Without one, EVERY country's denial applies (deny wins under
//      uncertainty) and only global grants count.
//   5. Otherwise rights are unknown: acquire/preserve/redistribute/transform are
//      denied; discover/index_metadata are permitted only through a source
//      record that (a) came from a source whose policy, as approved, lists that
//      operation — the source may since have been disabled: disabling stops new
//      requests but keeps already-catalogued records searchable (M01-T11) —
//      (b) is not withdrawn, restricted or quarantined, and (c) carries no
//      active denial of that action itself.
import { type Actor, actorPrincipalId, authorize } from "../identity/authz.ts";
import { recordAudit } from "../platform/audit.ts";
import { maybeOne, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";

export const RIGHTS_ACTIONS = [
  "discover",
  "index_metadata",
  "acquire",
  "preserve",
  "redistribute",
  "transform",
] as const;
export type RightsAction = (typeof RIGHTS_ACTIONS)[number];
const METADATA_ACTIONS: ReadonlySet<RightsAction> = new Set(["discover", "index_metadata"]);

export type RightsObject =
  | { kind: "work"; id: string }
  | { kind: "edition"; id: string }
  | { kind: "artifact"; id: string }
  | { kind: "source_record"; id: string };

const COLUMN: Record<RightsObject["kind"], string> = {
  work: "work_id",
  edition: "edition_id",
  artifact: "artifact_id",
  source_record: "source_record_id",
};

export interface RightsDecisionInput {
  object: RightsObject;
  action: RightsAction;
  decision: "granted" | "denied";
  basis: string;
  basisEvidence?: string;
  license?: string;
  attribution?: string;
  jurisdiction?: string;
  expiresAt?: Date;
  correlationId?: string;
}

export async function recordRightsDecision(
  db: Sql,
  actor: Actor,
  input: RightsDecisionInput,
): Promise<string> {
  authorize(actor, "rights.decide");
  const reviewer = actorPrincipalId(actor);
  if (!reviewer) throw new Error("rights decisions require a named principal reviewer");
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `insert into rights_decision(${COLUMN[input.object.kind]}, action, decision, basis, basis_evidence, license,
         attribution, jurisdiction, reviewer_id, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [
        input.object.id,
        input.action,
        input.decision,
        input.basis,
        input.basisEvidence ?? null,
        input.license ?? null,
        input.attribution ?? null,
        input.jurisdiction ?? "global",
        reviewer,
        input.expiresAt ?? null,
      ],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("rights insert returned no id");
    await recordAudit(tx, {
      actor,
      action: "rights.decide",
      objectKind: input.object.kind,
      objectId: input.object.id,
      after: { ...input, id },
      correlationId: input.correlationId ?? null,
      details: { decisionId: id, rightsAction: input.action, decision: input.decision },
    });
    await publish(tx, "rights.decided", input.object.kind, input.object.id, {
      decisionId: id,
      action: input.action,
      decision: input.decision,
    });
    return id;
  });
}

export class RightsDecisionNotActive extends Error {}

/** Revokes a decision; invalidation propagates via the `rights.revoked` outbox event (AX-100.03). */
export async function revokeRightsDecision(
  db: Sql,
  actor: Actor,
  decisionId: string,
  reason: string,
): Promise<void> {
  authorize(actor, "rights.revoke");
  const by = actorPrincipalId(actor);
  if (!by) throw new Error("revocation requires a named principal");
  if (reason.trim().length === 0) throw new Error("revocation reason is required");
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<Record<string, unknown>>(
      `update rights_decision set revoked_at = now(), revoked_by = $2, revocation_reason = $3
        where id = $1 and revoked_at is null
        returning id, action, decision, work_id, edition_id, artifact_id, source_record_id`,
      [decisionId, by, reason],
    );
    const row = rows[0];
    if (!row) throw new RightsDecisionNotActive(`rights decision ${decisionId} is not active`);
    const [kind, objectId] = objectOf(row);
    await recordAudit(tx, {
      actor,
      action: "rights.revoke",
      objectKind: kind,
      objectId,
      details: { decisionId, reason },
    });
    await publish(tx, "rights.revoked", kind, objectId, { decisionId, action: row.action, reason });
  });
}

function objectOf(row: Record<string, unknown>): [RightsObject["kind"], string] {
  for (const [kind, col] of Object.entries(COLUMN) as Array<[RightsObject["kind"], string]>) {
    const v = row[col];
    if (typeof v === "string") return [kind, v];
  }
  throw new Error("rights decision row has no object");
}

/** SQL predicate: rights_decision row `d` is active at $3 (or now, when $3 is null). */
function activeAt3(d: string): string {
  return `(${d}.revoked_at is null or ${d}.revoked_at > coalesce($3::timestamptz, now()))
        and (${d}.expires_at is null or ${d}.expires_at > coalesce($3::timestamptz, now()))
        and ${d}.decided_at <= coalesce($3::timestamptz, now())`;
}

export type RightsReason = "granted" | "denied" | "source_policy" | "unknown_rights";

export interface RightsEvaluation {
  allowed: boolean;
  reason: RightsReason;
  decisionIds: string[];
}

export interface EvaluateOptions {
  jurisdiction?: string;
  /** A Date, or a timestamptz text (keeps the database's microseconds). */
  at?: Date | string;
}

export async function evaluateRights(
  sql: Sql,
  object: RightsObject,
  action: RightsAction,
  options: EvaluateOptions = {},
): Promise<RightsEvaluation> {
  const jurisdiction = options.jurisdiction ?? null;
  if (jurisdiction !== null && !/^[A-Z]{2}$/.test(jurisdiction)) {
    throw new Error(`jurisdiction must be an ISO 3166-1 alpha-2 code, got ${jurisdiction}`);
  }
  const at = options.at ?? null;
  const { rows } = await sql.query<{ id: string; decision: "granted" | "denied" }>(
    `select d.id, d.decision from rights_decision d
      where d.${COLUMN[object.kind]} = $1 and d.action = $2
        and ${activeAt3("d")}
        and (d.jurisdiction = 'global' or d.jurisdiction = $4
             or ($4::text is null and d.decision = 'denied'))`,
    [object.id, action, at, jurisdiction],
  );
  const denials = rows.filter((r) => r.decision === "denied");
  if (denials.length > 0) return { allowed: false, reason: "denied", decisionIds: denials.map((r) => r.id) };
  const grants = rows.filter((r) => r.decision === "granted");
  if (grants.length > 0) return { allowed: true, reason: "granted", decisionIds: grants.map((r) => r.id) };

  if (METADATA_ACTIONS.has(action) && object.kind !== "artifact") {
    const permitted = await maybeOne<{ ok: boolean }>(
      sql,
      `select true as ok from source_record sr join source s on s.id = sr.source_id
        where (s.status = 'approved' or (s.status = 'disabled' and s.approved_at is not null))
          and $2 = any(s.permitted_operations)
          and sr.state not in ('withdrawn', 'restricted', 'quarantined')
          and ${object.kind === "source_record" ? "sr.id" : `sr.${COLUMN[object.kind]}`} = $1
          and not exists (
            select 1 from rights_decision d
             where d.source_record_id = sr.id and d.action = $2 and d.decision = 'denied' and ${activeAt3("d")})
        limit 1`,
      [object.id, action, at],
    );
    if (permitted) return { allowed: true, reason: "source_policy", decisionIds: [] };
  }
  return { allowed: false, reason: "unknown_rights", decisionIds: [] };
}
