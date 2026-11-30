// M01-T10 acceptance: role × permission matrix, fail-closed secrets, session tokens.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, test } from "node:test";
import {
  type Actor,
  ANONYMOUS,
  AuthorizationError,
  authorize,
  can,
  loadActor,
  PERMISSIONS,
  type Permission,
  type Role,
  SYSTEM_PERMISSIONS,
  systemActor,
  UnknownPrincipalError,
} from "../../src/identity/authz.ts";
import {
  ConfigurationError,
  InvalidSessionError,
  issueSessionToken,
  loadSessionSecret,
  SESSION_SECRET_ENV,
  verifySessionToken,
} from "../../src/identity/session.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";

const principal = (roles: Role[]): Actor => ({
  kind: "principal",
  id: "p",
  label: "p",
  roles: new Set(roles),
});

describe("authorization (M01-T10)", () => {
  test("matrix: each role × each permission; anonymous has zero successes", () => {
    const permissions = Object.keys(PERMISSIONS) as Permission[];
    let anonymousSuccesses = 0;
    for (const p of permissions) {
      if (can(ANONYMOUS, p)) anonymousSuccesses++;
      for (const role of ["contributor", "reviewer", "admin"] as const) {
        assert.equal(
          can(principal([role]), p),
          (PERMISSIONS[p] as readonly Role[]).includes(role),
          `${role} ${p}`,
        );
      }
      assert.equal(can(systemActor("system:test"), p), SYSTEM_PERMISSIONS.has(p), `system ${p}`);
      assert.equal(can(principal([]), p), false, `role-less principal ${p}`);
    }
    assert.equal(anonymousSuccesses, 0);
    assert.throws(() => authorize(ANONYMOUS, "catalogue.contribute"), AuthorizationError);
    assert.ok(!SYSTEM_PERMISSIONS.has("rights.decide"), "workers can never decide rights");
    assert.ok(!SYSTEM_PERMISSIONS.has("source.approve"), "workers can never approve sources");
  });

  test("roles come from the database; disabled and unknown principals are refused", async () => {
    const db = await freshDb();
    const id = await insertPrincipal(db, ["reviewer"]);
    const actor = await loadActor(db, id);
    assert.ok(can(actor, "rights.decide"));
    assert.ok(!can(actor, "source.approve"));
    await db.query("update principal set disabled_at = now() where id = $1", [id]);
    await assert.rejects(loadActor(db, id), UnknownPrincipalError);
    await assert.rejects(loadActor(db, "00000000-0000-0000-0000-000000000000"), UnknownPrincipalError);
    await db.close();
  });

  test("missing or weak session secret fails closed (no fallback secret)", () => {
    assert.throws(() => loadSessionSecret({}), ConfigurationError);
    assert.throws(() => loadSessionSecret({ [SESSION_SECRET_ENV]: "your-secret-key" }), ConfigurationError);
    // Long enough but not random (review L3).
    assert.throws(() => loadSessionSecret({ [SESSION_SECRET_ENV]: "A".repeat(43) }), /variety/);
    assert.throws(
      () =>
        loadSessionSecret({ [SESSION_SECRET_ENV]: Buffer.from("changeme".repeat(6)).toString("base64url") }),
      /variety/,
    );
    const ok = loadSessionSecret({ [SESSION_SECRET_ENV]: randomBytes(32).toString("base64url") });
    assert.equal(ok.length, 32);
  });

  test("session tokens: valid, tampered, expired, wrong secret", () => {
    const secret = randomBytes(32);
    const now = new Date("2026-11-30T12:00:00Z");
    const token = issueSessionToken(secret, "principal-1", 3600, now);
    assert.equal(verifySessionToken(secret, token, now), "principal-1");
    const [body, sig] = token.split(".") as [string, string];
    const forged = Buffer.from(JSON.stringify({ sub: "admin", exp: 9e9, v: 1 })).toString("base64url");
    assert.throws(() => verifySessionToken(secret, `${forged}.${sig}`, now), InvalidSessionError);
    assert.throws(() => verifySessionToken(secret, `${body}.${sig}x`, now), InvalidSessionError);
    assert.throws(() => verifySessionToken(secret, token, new Date(now.getTime() + 3601e3)), /expired/);
    assert.throws(() => verifySessionToken(randomBytes(32), token, now), /bad signature/);
    assert.throws(() => verifySessionToken(secret, "garbage", now), /malformed/);
  });
});
