// M01-T10 principals, roles and server-side authorization (AX-101, AX-103).
// Roles are always loaded from the database, never taken from a client claim.
import { maybeOne, type Sql } from "../platform/db.ts";

export type Role = "contributor" | "reviewer" | "admin";

export type Actor =
  | { kind: "anonymous" }
  | { kind: "principal"; id: string; label: string; roles: ReadonlySet<Role> }
  | { kind: "system"; label: string };

export const ANONYMOUS: Actor = { kind: "anonymous" };

/** Internal service identity for workers (e.g. "system:harvest"). Has only SYSTEM_PERMISSIONS. */
export function systemActor(label: string): Actor {
  if (!/^system:[a-z0-9_-]+$/.test(label)) throw new Error(`invalid system actor label ${label}`);
  return { kind: "system", label };
}

/** Permission → roles allowed. Anonymous is never allowed to mutate. */
export const PERMISSIONS = {
  "catalogue.contribute": ["contributor", "reviewer", "admin"],
  "rights.decide": ["reviewer", "admin"],
  "rights.revoke": ["reviewer", "admin"],
  "identity.merge": ["reviewer", "admin"],
  "identity.split": ["reviewer", "admin"],
  "identity.review_candidate": ["reviewer", "admin"],
  "source.register": ["admin"],
  "source.approve": ["admin"],
  "source.disable": ["admin"],
  "job.enqueue": ["admin"],
  "queue.pause": ["admin"],
  "search.rebuild": ["admin"],
  "role.grant": ["admin"],
  "artifact.store": ["admin"],
  "artifact.verify": ["admin"],
  "artifact.process": ["admin"],
  // M04-T06: named staff (founder decision); publication also needs a reviewer who is not the
  // uploader, which the contribution code and the database enforce beyond this role check.
  "contribution.upload": ["reviewer", "admin"],
  "contribution.review": ["reviewer", "admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

/** Permissions granted to internal system actors (workers). Kept deliberately narrow. */
export const SYSTEM_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "catalogue.contribute",
  "job.enqueue",
  "queue.pause",
  "search.rebuild",
  "artifact.store",
  "artifact.verify",
  "artifact.process",
]);

export class AuthorizationError extends Error {
  readonly permission: Permission;
  constructor(permission: Permission, actor: Actor) {
    super(`${describeActor(actor)} is not permitted to ${permission}`);
    this.name = "AuthorizationError";
    this.permission = permission;
  }
}

export function describeActor(actor: Actor): string {
  switch (actor.kind) {
    case "anonymous":
      return "anonymous";
    case "system":
      return actor.label;
    case "principal":
      return `principal:${actor.id}`;
  }
}

export function can(actor: Actor, permission: Permission): boolean {
  switch (actor.kind) {
    case "anonymous":
      return false;
    case "system":
      return SYSTEM_PERMISSIONS.has(permission);
    case "principal": {
      const allowed: readonly Role[] = PERMISSIONS[permission];
      return allowed.some((r) => actor.roles.has(r));
    }
  }
}

export function authorize(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AuthorizationError(permission, actor);
}

export class UnknownPrincipalError extends Error {}

/** Loads a principal and its roles from the database; disabled principals are refused. */
export async function loadActor(sql: Sql, principalId: string): Promise<Actor> {
  const p = await maybeOne<{ id: string; display_name: string; disabled_at: string | null }>(
    sql,
    "select id, display_name, disabled_at from principal where id = $1",
    [principalId],
  );
  if (!p) throw new UnknownPrincipalError(`unknown principal ${principalId}`);
  if (p.disabled_at !== null) throw new UnknownPrincipalError(`principal ${principalId} is disabled`);
  const { rows } = await sql.query<{ role: Role }>(
    "select role from principal_role where principal_id = $1",
    [principalId],
  );
  return { kind: "principal", id: p.id, label: p.display_name, roles: new Set(rows.map((r) => r.role)) };
}

export function actorPrincipalId(actor: Actor): string | null {
  return actor.kind === "principal" ? actor.id : null;
}
