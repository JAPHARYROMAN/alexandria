// Staff tokens (M04-T06, ADR-011). Founder decision (M04 start): named staff, tokens issued from the
// command line (staff-cli.ts), no public sign-up, no passwords or e-mail collected.
//
// A staff token is an HMAC-signed claim {v: 2, sub, jti, exp} (session.ts). It is accepted only while
// its staff_token row (id = jti) exists for the same principal, is not revoked and has not expired,
// and the principal is not disabled; roles are loaded from the database at every request, never taken
// from the token. The token itself is never stored or logged.
import { randomUUID } from "node:crypto";
import { recordAudit } from "../platform/audit.ts";
import { maybeOne, type Sql } from "../platform/db.ts";
import { type Actor, loadActor, systemActor, UnknownPrincipalError } from "./authz.ts";
import { InvalidSessionError, readSignedClaims, signClaims } from "./session.ts";

export const STAFF_TOKEN_VERSION = 2;
export const MAX_STAFF_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export interface IssuedStaffToken {
  token: string;
  tokenId: string;
  principalId: string;
  expiresAt: Date;
}

/** Why a presented token was refused. The message never contains the token. */
export class StaffAuthenticationError extends Error {
  readonly reason: "malformed" | "bad_signature" | "expired" | "revoked" | "unknown" | "disabled";
  constructor(reason: StaffAuthenticationError["reason"], message: string) {
    super(message);
    this.name = "StaffAuthenticationError";
    this.reason = reason;
  }
}

const CLI = systemActor("system:staff-cli");

/** Issues a token for an existing, active principal and records it (not the token) with an audit event. */
export async function issueStaffToken(
  db: Sql,
  secret: Buffer,
  input: { principalId: string; ttlSeconds: number; issuedBy: string; note?: string },
  now = new Date(),
): Promise<IssuedStaffToken> {
  if (
    !(
      Number.isInteger(input.ttlSeconds) &&
      input.ttlSeconds > 0 &&
      input.ttlSeconds <= MAX_STAFF_TOKEN_SECONDS
    )
  )
    throw new Error("the token lifetime must be a whole number of seconds within (0, 30 days]");
  if (input.issuedBy.trim().length === 0) throw new Error("say who issues the token (--by)");
  await loadActor(db, input.principalId); // unknown or disabled principals get no token
  const tokenId = randomUUID();
  const issuedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const expiresAt = new Date(issuedAt.getTime() + input.ttlSeconds * 1000);
  return db.transaction(async (tx) => {
    await tx.query(
      `insert into staff_token(id, principal_id, issued_at, expires_at, issued_by, note)
       values ($1, $2, $3, $4, $5, $6)`,
      [tokenId, input.principalId, issuedAt, expiresAt, input.issuedBy.trim(), input.note ?? null],
    );
    await recordAudit(tx, {
      actor: CLI,
      action: "staff.token.issue",
      objectKind: "principal",
      objectId: input.principalId,
      details: { tokenId, expiresAt: expiresAt.toISOString(), issuedBy: input.issuedBy.trim() },
    });
    const token = signClaims(secret, {
      v: STAFF_TOKEN_VERSION,
      sub: input.principalId,
      jti: tokenId,
      exp: Math.floor(expiresAt.getTime() / 1000),
    });
    return { token, tokenId, principalId: input.principalId, expiresAt };
  });
}

/** The staff member a presented token stands for, with roles from the database. */
export async function authenticateStaff(
  db: Sql,
  secret: Buffer,
  token: string,
  now = new Date(),
): Promise<{ actor: Extract<Actor, { kind: "principal" }>; tokenId: string; expiresAt: Date }> {
  let claims: Record<string, unknown>;
  try {
    claims = readSignedClaims(secret, token);
  } catch (e) {
    if (e instanceof InvalidSessionError && e.message === "bad signature")
      throw new StaffAuthenticationError("bad_signature", "the token was not issued by this library");
    throw new StaffAuthenticationError("malformed", "the token is malformed");
  }
  const { v, sub, jti, exp } = claims;
  if (
    v !== STAFF_TOKEN_VERSION ||
    typeof sub !== "string" ||
    typeof jti !== "string" ||
    typeof exp !== "number"
  )
    throw new StaffAuthenticationError("malformed", "the token is not a staff token");
  if (exp <= Math.floor(now.getTime() / 1000))
    throw new StaffAuthenticationError("expired", "the token has expired");
  if (!/^[0-9a-f-]{36}$/.test(jti) || !/^[0-9a-f-]{36}$/.test(sub))
    throw new StaffAuthenticationError("malformed", "the token is malformed");
  const row = await maybeOne<{
    principal_id: string;
    expires_at: Date | string;
    revoked_at: Date | string | null;
  }>(db, "select principal_id::text, expires_at, revoked_at from staff_token where id = $1", [jti]);
  if (!row || row.principal_id !== sub)
    throw new StaffAuthenticationError("unknown", "the token is not on record");
  if (row.revoked_at !== null) throw new StaffAuthenticationError("revoked", "the token was revoked");
  const expiresAt = new Date(row.expires_at);
  if (expiresAt.getTime() !== exp * 1000)
    throw new StaffAuthenticationError("unknown", "the token is not on record");
  if (expiresAt.getTime() <= now.getTime())
    throw new StaffAuthenticationError("expired", "the token has expired");
  let actor: Actor;
  try {
    actor = await loadActor(db, sub);
  } catch (e) {
    if (e instanceof UnknownPrincipalError)
      throw new StaffAuthenticationError("disabled", "the staff member is not active");
    throw e;
  }
  if (actor.kind !== "principal") throw new StaffAuthenticationError("unknown", "the token is not on record");
  return { actor, tokenId: jti, expiresAt };
}

/** Revokes a token; it is refused from the next request on. Revoking twice changes nothing. */
export async function revokeStaffToken(
  db: Sql,
  tokenId: string,
  revokedBy: string,
): Promise<{ revoked: boolean }> {
  if (revokedBy.trim().length === 0) throw new Error("say who revokes the token (--by)");
  return db.transaction(async (tx) => {
    const row = await maybeOne<{ principal_id: string }>(
      tx,
      `update staff_token set revoked_at = clock_timestamp(), revoked_by = $2
        where id = $1 and revoked_at is null returning principal_id::text`,
      [tokenId, revokedBy.trim()],
    );
    if (!row) {
      const known = await maybeOne(tx, "select 1 from staff_token where id = $1", [tokenId]);
      if (!known) throw new Error(`no staff token ${tokenId}`);
      return { revoked: false };
    }
    await recordAudit(tx, {
      actor: CLI,
      action: "staff.token.revoke",
      objectKind: "principal",
      objectId: row.principal_id,
      details: { tokenId, revokedBy: revokedBy.trim() },
    });
    return { revoked: true };
  });
}

/** A named staff member: a principal with the given roles (reviewer and/or admin). */
export async function addStaffMember(
  db: Sql,
  input: { name: string; roles: Array<"reviewer" | "admin">; addedBy: string },
): Promise<string> {
  if (input.name.trim().length === 0 || input.name.length > 200)
    throw new Error("give a display name (1-200 characters)");
  if (input.roles.length === 0) throw new Error("give at least one role: reviewer or admin");
  if (input.addedBy.trim().length === 0) throw new Error("say who adds the staff member (--by)");
  return db.transaction(async (tx) => {
    const { id } = (await maybeOne<{ id: string }>(
      tx,
      "insert into principal(kind, display_name) values ('user', $1) returning id::text",
      [input.name.trim()],
    )) as { id: string };
    for (const role of new Set(input.roles))
      await tx.query("insert into principal_role(principal_id, role) values ($1, $2)", [id, role]);
    await recordAudit(tx, {
      actor: CLI,
      action: "staff.add",
      objectKind: "principal",
      objectId: id,
      details: { roles: [...new Set(input.roles)].sort(), addedBy: input.addedBy.trim() },
    });
    return id;
  });
}

/** Disables a staff member: every token of theirs is refused from the next request on. */
export async function disableStaffMember(db: Sql, principalId: string, disabledBy: string): Promise<void> {
  if (disabledBy.trim().length === 0) throw new Error("say who disables the staff member (--by)");
  await db.transaction(async (tx) => {
    const row = await maybeOne(
      tx,
      "update principal set disabled_at = clock_timestamp() where id = $1 and disabled_at is null returning id",
      [principalId],
    );
    if (!row) throw new Error(`no active principal ${principalId}`);
    await recordAudit(tx, {
      actor: CLI,
      action: "staff.disable",
      objectKind: "principal",
      objectId: principalId,
      details: { disabledBy: disabledBy.trim() },
    });
  });
}
