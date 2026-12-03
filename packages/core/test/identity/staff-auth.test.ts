// M04-T06: staff tokens. Accepted only while signed by this library's secret, on record for the same
// principal, unrevoked, unexpired, and the principal active; roles always come from the database.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { loadActor } from "../../src/identity/authz.ts";
import { issueSessionToken, signClaims } from "../../src/identity/session.ts";
import {
  addStaffMember,
  authenticateStaff,
  disableStaffMember,
  issueStaffToken,
  MAX_STAFF_TOKEN_SECONDS,
  revokeStaffToken,
  StaffAuthenticationError,
} from "../../src/identity/staff-auth.ts";
import { parseTtl } from "../../src/identity/staff-cli.ts";
import { freshDb } from "../helpers.ts";

const secret = randomBytes(32);

async function refused(p: Promise<unknown>, reason: StaffAuthenticationError["reason"]) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof StaffAuthenticationError, String(e));
    assert.equal(e.reason, reason, e.message);
    return true;
  });
}

test("a token issued to a named staff member stands for them, with roles read from the database", async () => {
  const db = await freshDb();
  try {
    const id = await addStaffMember(db, {
      name: "A. Reviewer (test)",
      roles: ["reviewer"],
      addedBy: "founder (test)",
    });
    const issued = await issueStaffToken(db, secret, {
      principalId: id,
      ttlSeconds: 3600,
      issuedBy: "founder (test)",
      note: "laptop",
    });
    assert.equal(issued.principalId, id);
    const session = await authenticateStaff(db, secret, issued.token);
    assert.equal(session.actor.id, id);
    assert.deepEqual([...session.actor.roles], ["reviewer"]);
    assert.equal(session.tokenId, issued.tokenId);
    assert.equal(session.expiresAt.getTime(), issued.expiresAt.getTime());
    // A role granted later applies at once; the token carries none.
    await db.query("insert into principal_role(principal_id, role) values ($1, 'admin')", [id]);
    assert.deepEqual([...(await authenticateStaff(db, secret, issued.token)).actor.roles].sort(), [
      "admin",
      "reviewer",
    ]);
    // The token itself is stored nowhere: not in its row, not in the audit trail.
    const stored =
      JSON.stringify((await db.query("select * from staff_token")).rows) +
      JSON.stringify((await db.query("select * from audit_event")).rows);
    assert.ok(!stored.includes(issued.token));
    assert.ok(!stored.includes(issued.token.split(".")[1] as string));
    const actions = (
      await db.query<{ action: string }>("select action from audit_event order by id")
    ).rows.map((r) => r.action);
    assert.deepEqual(actions, ["staff.add", "staff.token.issue"]);
  } finally {
    await db.close();
  }
});

test("forged, foreign, malformed, older-format and tampered tokens are refused", async () => {
  const db = await freshDb();
  try {
    const id = await addStaffMember(db, {
      name: "A. Reviewer (test)",
      roles: ["reviewer"],
      addedBy: "founder (test)",
    });
    const issued = await issueStaffToken(db, secret, {
      principalId: id,
      ttlSeconds: 3600,
      issuedBy: "founder (test)",
    });
    const other = randomBytes(32);
    await refused(authenticateStaff(db, other, issued.token), "bad_signature");
    await refused(authenticateStaff(db, secret, "not-a-token"), "malformed");
    await refused(authenticateStaff(db, secret, ""), "malformed");
    await refused(authenticateStaff(db, secret, "a".repeat(5000)), "malformed");
    // A reader session token (v1) is not a staff token.
    await refused(authenticateStaff(db, secret, issueSessionToken(secret, id, 3600)), "malformed");
    const exp = Math.floor(issued.expiresAt.getTime() / 1000);
    // Correctly signed, but not on record: an unknown id, someone else's id, a longer expiry.
    const sign = (claims: Record<string, unknown>) => signClaims(secret, { v: 2, ...claims });
    await refused(
      authenticateStaff(db, secret, sign({ sub: id, jti: "00000000-0000-4000-8000-000000000000", exp })),
      "unknown",
    );
    const other2 = await addStaffMember(db, {
      name: "B. Admin (test)",
      roles: ["admin"],
      addedBy: "founder (test)",
    });
    await refused(authenticateStaff(db, secret, sign({ sub: other2, jti: issued.tokenId, exp })), "unknown");
    await refused(
      authenticateStaff(db, secret, sign({ sub: id, jti: issued.tokenId, exp: exp + 86400 })),
      "unknown",
    );
    await refused(
      authenticateStaff(db, secret, sign({ sub: id, jti: "'; drop table staff_token; --", exp })),
      "malformed",
    );
    await refused(authenticateStaff(db, secret, sign({ sub: id, jti: issued.tokenId })), "malformed");
    // The genuine token still works.
    assert.equal((await authenticateStaff(db, secret, issued.token)).actor.id, id);
  } finally {
    await db.close();
  }
});

test("expired, revoked and disabled: each refused from the next request on", async () => {
  const db = await freshDb();
  try {
    const id = await addStaffMember(db, {
      name: "A. Reviewer (test)",
      roles: ["reviewer"],
      addedBy: "founder (test)",
    });
    const issued = await issueStaffToken(db, secret, {
      principalId: id,
      ttlSeconds: 60,
      issuedBy: "founder (test)",
    });
    await refused(
      authenticateStaff(db, secret, issued.token, new Date(issued.expiresAt.getTime() + 1000)),
      "expired",
    );
    await refused(authenticateStaff(db, secret, issued.token, issued.expiresAt), "expired");

    assert.deepEqual(await revokeStaffToken(db, issued.tokenId, "founder (test)"), { revoked: true });
    await refused(authenticateStaff(db, secret, issued.token), "revoked");
    assert.deepEqual(await revokeStaffToken(db, issued.tokenId, "founder (test)"), { revoked: false });
    await assert.rejects(
      revokeStaffToken(db, "00000000-0000-4000-8000-000000000000", "founder (test)"),
      /no staff token/,
    );

    const second = await issueStaffToken(db, secret, {
      principalId: id,
      ttlSeconds: 3600,
      issuedBy: "founder (test)",
    });
    assert.equal(
      (await authenticateStaff(db, secret, second.token)).actor.id,
      id,
      "revoking one token leaves the others",
    );
    await disableStaffMember(db, id, "founder (test)");
    await refused(authenticateStaff(db, secret, second.token), "disabled");
    await assert.rejects(
      issueStaffToken(db, secret, { principalId: id, ttlSeconds: 3600, issuedBy: "founder (test)" }),
    );
    await assert.rejects(loadActor(db, id));
  } finally {
    await db.close();
  }
});

test("lifetimes are bounded and every issue, revocation and change of staff names who did it", async () => {
  const db = await freshDb();
  try {
    const id = await addStaffMember(db, {
      name: "A. Reviewer (test)",
      roles: ["reviewer", "reviewer"],
      addedBy: "founder (test)",
    });
    for (const ttlSeconds of [0, -1, 1.5, MAX_STAFF_TOKEN_SECONDS + 1])
      await assert.rejects(
        issueStaffToken(db, secret, { principalId: id, ttlSeconds, issuedBy: "founder (test)" }),
        /lifetime/,
      );
    await assert.rejects(
      issueStaffToken(db, secret, { principalId: id, ttlSeconds: 60, issuedBy: " " }),
      /--by/,
    );
    await assert.rejects(
      issueStaffToken(db, secret, {
        principalId: "00000000-0000-4000-8000-000000000000",
        ttlSeconds: 60,
        issuedBy: "f",
      }),
    );
    await assert.rejects(addStaffMember(db, { name: "x", roles: [], addedBy: "f" }), /role/);
    await assert.rejects(addStaffMember(db, { name: " ", roles: ["admin"], addedBy: "f" }), /name/);
    // The database refuses a lifetime over 30 days even when written directly.
    await assert.rejects(
      db.query(
        "insert into staff_token(id, principal_id, issued_at, expires_at, issued_by) values (gen_random_uuid(), $1, now(), now() + interval '31 days', 'f')",
        [id],
      ),
    );
    const max = await issueStaffToken(db, secret, {
      principalId: id,
      ttlSeconds: MAX_STAFF_TOKEN_SECONDS,
      issuedBy: "founder (test)",
    });
    await revokeStaffToken(db, max.tokenId, "founder (test)");
    await disableStaffMember(db, id, "founder (test)");
    const audit = await db.query<{ action: string; details: Record<string, unknown> }>(
      "select action, details from audit_event order by id",
    );
    assert.deepEqual(
      audit.rows.map((r) => r.action),
      ["staff.add", "staff.token.issue", "staff.token.revoke", "staff.disable"],
    );
    assert.deepEqual(audit.rows[0]?.details, { roles: ["reviewer"], addedBy: "founder (test)" });
    assert.equal(audit.rows[2]?.details.revokedBy, "founder (test)");

    assert.equal(parseTtl("12h"), 43200);
    assert.equal(parseTtl("30d"), MAX_STAFF_TOKEN_SECONDS);
    assert.equal(parseTtl("90s"), 90);
    for (const bad of ["12", "h", "1.5h", "-1h", "12 h", "1w"]) assert.throws(() => parseTtl(bad));
  } finally {
    await db.close();
  }
});
