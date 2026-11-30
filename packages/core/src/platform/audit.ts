// M01-T09 append-only audit trail. The table rejects UPDATE/DELETE/TRUNCATE
// at the database level (migration 0001); this module only appends.
import { createHash } from "node:crypto";
import { type Actor, actorPrincipalId, describeActor } from "../identity/authz.ts";
import type { Sql } from "./db.ts";

/** Deterministic JSON (sorted keys) so equal values always hash equally. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256Json(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export interface AuditInput {
  actor: Actor;
  action: string;
  objectKind: string;
  objectId: string;
  before?: unknown;
  after?: unknown;
  correlationId?: string | null;
  details?: Record<string, unknown>;
}

export async function recordAudit(sql: Sql, e: AuditInput): Promise<number> {
  const { rows } = await sql.query<{ id: number }>(
    `insert into audit_event(actor_principal_id, actor_label, action, object_kind, object_id,
       before_sha256, after_sha256, correlation_id, details)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      actorPrincipalId(e.actor),
      describeActor(e.actor),
      e.action,
      e.objectKind,
      e.objectId,
      e.before === undefined ? null : sha256Json(e.before),
      e.after === undefined ? null : sha256Json(e.after),
      e.correlationId ?? null,
      JSON.stringify(e.details ?? {}),
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("audit insert returned no id");
  return id;
}
