// Signed session tokens (HMAC-SHA256). How a user first authenticates (password,
// OAuth, e-mail link) is an open decision deferred to the first milestone that
// needs accounts (M04 contribution) — see ADR-005 §Auth. This module only
// guarantees that a presented token was issued by us, is unexpired, and that
// the service fails closed without a strong secret (no fallback secret).
import { createHmac, timingSafeEqual } from "node:crypto";

export class ConfigurationError extends Error {}
export class InvalidSessionError extends Error {}

export const SESSION_SECRET_ENV = "ALEXANDRIA_SESSION_SECRET";
const MIN_SECRET_BYTES = 32;
/** 32 random bytes have ~30 distinct values; fewer than 16 means a typed or repeated "secret". */
const MIN_DISTINCT_BYTES = 16;

export function loadSessionSecret(env: Record<string, string | undefined> = process.env): Buffer {
  const raw = env[SESSION_SECRET_ENV];
  if (raw === undefined || raw.length === 0) {
    throw new ConfigurationError(
      `${SESSION_SECRET_ENV} is not set; refusing to start without a session secret`,
    );
  }
  const secret = Buffer.from(raw, "base64url");
  if (secret.length < MIN_SECRET_BYTES) {
    throw new ConfigurationError(
      `${SESSION_SECRET_ENV} must be base64url of at least ${MIN_SECRET_BYTES} random bytes`,
    );
  }
  if (new Set(secret).size < MIN_DISTINCT_BYTES) {
    throw new ConfigurationError(
      `${SESSION_SECRET_ENV} has too little variety to be random; generate one with crypto.randomBytes(32)`,
    );
  }
  return secret;
}

function sign(secret: Buffer, body: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function issueSessionToken(
  secret: Buffer,
  principalId: string,
  ttlSeconds: number,
  now = new Date(),
): string {
  if (!(ttlSeconds > 0 && ttlSeconds <= 60 * 60 * 24 * 30))
    throw new Error("ttl must be within (0, 30 days]");
  return signClaims(secret, { sub: principalId, exp: Math.floor(now.getTime() / 1000) + ttlSeconds, v: 1 });
}

/** `body.signature`, body = base64url(JSON claims). */
export function signClaims(secret: Buffer, claims: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${sign(secret, body)}`;
}

/** The claims of a token this secret signed; malformed or forged tokens are refused. */
export function readSignedClaims(secret: Buffer, token: string): Record<string, unknown> {
  if (token.length > 4096) throw new InvalidSessionError("malformed token");
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) throw new InvalidSessionError("malformed token");
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new InvalidSessionError("bad signature");
  }
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new InvalidSessionError("malformed claims");
  }
  if (typeof claims !== "object" || claims === null || Array.isArray(claims))
    throw new InvalidSessionError("malformed claims");
  return claims as Record<string, unknown>;
}

export function verifySessionToken(secret: Buffer, token: string, now = new Date()): string {
  const claims = readSignedClaims(secret, token);
  if (claims.v !== 1 || typeof claims.sub !== "string" || typeof claims.exp !== "number") {
    throw new InvalidSessionError("malformed claims");
  }
  if (claims.exp <= Math.floor(now.getTime() / 1000)) throw new InvalidSessionError("expired");
  return claims.sub;
}
