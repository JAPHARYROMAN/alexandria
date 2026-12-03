// M04-T06 through HTTP: without a valid staff token nothing is read or uploaded, on every staff route;
// roles decide what a signed-in member may do; uploads are checked for size and type; the four-eyes
// rule holds at the API. Server, database and parser are real; content is SYNTHETIC.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApiServer } from "../../src/api/http.ts";
import { MAX_CONTRIBUTION_BYTES } from "../../src/contribution/contributions.ts";
import { signClaims } from "../../src/identity/session.ts";
import { addStaffMember, issueStaffToken, revokeStaffToken } from "../../src/identity/staff-auth.ts";
import type { Database } from "../../src/platform/db.ts";
import { startParseWorker } from "../../src/processing/parse-worker.ts";
import type { StoreSet } from "../../src/storage/artifacts.ts";
import { freshDb, insertPrincipal } from "../helpers.ts";
import { tempFsStore } from "../storage/store-helpers.ts";

const secret = randomBytes(32);
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON responses, checked field by field
type Body = any;
const HTML =
  '<!doctype html><html lang="en"><head><title>An API essay</title></head><body><h1>An API essay</h1><p>SYNTHETIC.</p></body></html>';
const NEW = {
  provenance: { origin: "SYNTHETIC text for the API tests", obtained: "written by the test" },
  rights_claim: { basis: "own_work", statement: "SYNTHETIC: the test suite wrote it" },
  consent: { store: true, process: true, publish: true },
  metadata: { title: "An API essay" },
};

async function withServer(
  fn: (ctx: {
    db: Database;
    stores: StoreSet;
    base: string;
    call: (
      path: string,
      init?: RequestInit & { token?: string | null },
    ) => Promise<{ status: number; headers: Headers; body: Body }>;
    tokens: { uploader: string; reviewer: string; contributor: string };
    ids: { uploader: string; reviewer: string };
    drain: () => Promise<number>;
  }) => Promise<void>,
  options: { staff?: boolean } = {},
) {
  const db = await freshDb();
  const stores: StoreSet = [await tempFsStore("primary"), await tempFsStore("replica")];
  const server = createApiServer({
    db,
    log: () => {},
    staff: (options.staff ?? true) ? { secret, stores } : null,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const worker = startParseWorker(db, stores, { autostart: false });
  try {
    const ids = {
      uploader: await addStaffMember(db, { name: "Uploader (test)", roles: ["reviewer"], addedBy: "test" }),
      reviewer: await addStaffMember(db, {
        name: "Second reviewer (test)",
        roles: ["reviewer"],
        addedBy: "test",
      }),
    };
    const contributorId = await insertPrincipal(db, ["contributor"], "contributor (test)");
    const issue = async (principalId: string) =>
      (await issueStaffToken(db, secret, { principalId, ttlSeconds: 3600, issuedBy: "test" })).token;
    const tokens = {
      uploader: await issue(ids.uploader),
      reviewer: await issue(ids.reviewer),
      contributor: await issue(contributorId),
    };
    const call = async (path: string, init: RequestInit & { token?: string | null } = {}) => {
      const { token = tokens.uploader, ...rest } = init;
      const headers = new Headers(rest.headers);
      if (token) headers.set("authorization", `Bearer ${token}`);
      const res = await fetch(`${base}${path}`, { ...rest, headers });
      const text = await res.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: res.status, headers: res.headers, body: body as Body };
    };
    await fn({ db, stores, base, call, tokens, ids, drain: () => worker.drain() });
  } finally {
    await worker.stop();
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
}

/**
 * An upload the server refuses before reading it: the answer arrives while the client is still
 * sending, and the server then closes the connection (fetch would only report the reset).
 */
function oversized(
  base: string,
  path: string,
  token: string,
  declare: boolean,
): Promise<{ status: number; body: Body }> {
  return new Promise((resolve, reject) => {
    const total = MAX_CONTRIBUTION_BYTES + 1;
    const req = request(`${base}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "text/plain",
        ...(declare ? { "content-length": String(total) } : {}),
      },
    });
    let answered = false;
    req.on("response", (res) => {
      answered = true;
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) }));
      res.on("error", reject);
    });
    req.on("error", (e) => {
      if (!answered) reject(e);
    });
    if (declare) return void req.flushHeaders(); // headers only: the declared length is enough
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    let sent = 0;
    const pump = () => {
      while (!answered && sent < total) {
        const n = Math.min(chunk.length, total - sent);
        sent += n;
        if (!req.write(n === chunk.length ? chunk : chunk.subarray(0, n)))
          return void req.once("drain", pump);
      }
      if (!answered) req.end();
    };
    pump();
  });
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const ROUTES: Array<[string, string, RequestInit?]> = [
  ["GET", "/api/v1/staff/me"],
  ["GET", "/api/v1/contributions/consent"],
  ["GET", "/api/v1/contributions"],
  ["POST", "/api/v1/contributions", json(NEW)],
  ["GET", "/api/v1/contributions/00000000-0000-4000-8000-000000000000"],
  [
    "POST",
    "/api/v1/contributions/00000000-0000-4000-8000-000000000000/versions",
    { method: "POST", headers: { "content-type": "text/plain" }, body: "SYNTHETIC" },
  ],
  [
    "PATCH",
    "/api/v1/contributions/00000000-0000-4000-8000-000000000000/metadata",
    json({ expected_revision: 0, reason: "r", changes: { title: "x" } }, "PATCH"),
  ],
  ["POST", "/api/v1/contributions/00000000-0000-4000-8000-000000000000/submit"],
  [
    "POST",
    "/api/v1/contributions/00000000-0000-4000-8000-000000000000/review",
    json({ decision: "approved", version: 1, metadata_revision: 0, basis: "b", scope: "full" }),
  ],
  ["POST", "/api/v1/contributions/00000000-0000-4000-8000-000000000000/retry"],
];

test("every staff route refuses a missing, malformed, forged, expired or revoked token, and stores nothing", async () => {
  await withServer(async ({ db, call, ids }) => {
    const revoked = await issueStaffToken(db, secret, {
      principalId: ids.uploader,
      ttlSeconds: 3600,
      issuedBy: "test",
    });
    await revokeStaffToken(db, revoked.tokenId, "test");
    const expired = signClaims(secret, { v: 2, sub: ids.uploader, jti: revoked.tokenId, exp: 1 });
    const forged = signClaims(randomBytes(32), {
      v: 2,
      sub: ids.uploader,
      jti: revoked.tokenId,
      exp: 4102444800,
    });
    const bad: Array<[string, string | null, Record<string, string>?]> = [
      ["none", null],
      ["malformed", "not.a.token"],
      ["forged", forged],
      ["expired", expired],
      ["revoked", revoked.token],
      ["basic auth", null, { authorization: "Basic dXNlcjpwYXNz" }],
    ];
    for (const [method, path, init] of ROUTES)
      for (const [label, token, headers] of bad) {
        const r = await call(path, {
          method,
          ...init,
          token,
          headers: { ...Object.fromEntries(new Headers(init?.headers)), ...headers },
        });
        assert.equal(r.status, 401, `${method} ${path} with ${label} token: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.error.code, "unauthenticated");
        assert.equal(r.headers.get("www-authenticate"), 'Bearer realm="alexandria-staff"');
        if (token) assert.ok(!JSON.stringify(r.body).includes(token), "the token is never echoed");
      }
    for (const table of ["contribution", "artifact", "contribution_version"])
      assert.equal((await db.query(`select 1 from ${table}`)).rows.length, 0, table);
  });
});

test("without staff configured, the staff routes answer 503 and the public routes still work", async () => {
  await withServer(
    async ({ call }) => {
      const r = await call("/api/v1/contributions", json(NEW));
      assert.equal(r.status, 503);
      assert.equal((await call("/api/v1/health", { token: null })).status, 200);
    },
    { staff: false },
  );
});

test("a signed-in member without a staff role can see who they are but contribute nothing", async () => {
  await withServer(async ({ call, tokens, db }) => {
    const me = await call("/api/v1/staff/me", { token: tokens.contributor });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body.principal.roles, ["contributor"]);
    const r = await call("/api/v1/contributions", { ...json(NEW), token: tokens.contributor });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "forbidden");
    assert.equal((await call("/api/v1/contributions", { token: tokens.contributor })).status, 403);
    assert.equal((await db.query("select 1 from contribution")).rows.length, 0);
  });
});

test("upload to publication through the API, with the four-eyes rule and clear errors", async () => {
  await withServer(async ({ call, tokens, drain, ids, base }) => {
    const me = await call("/api/v1/staff/me");
    assert.equal(me.body.principal.id, ids.uploader);
    assert.match(me.body.token.expires_at, /^\d{4}-/);
    const consent = await call("/api/v1/contributions/consent");
    assert.equal(consent.body.consent.version, "alexandria.contribution-consent/1");

    // Clear refusals before anything is stored.
    assert.equal(
      (await call("/api/v1/contributions", { method: "POST", body: "{}" })).body.error.code,
      "invalid_body",
    );
    assert.equal(
      (
        await call("/api/v1/contributions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{",
        })
      ).status,
      400,
    );
    const noConsent = await call(
      "/api/v1/contributions",
      json({ ...NEW, consent: { store: true, process: false, publish: true } }),
    );
    assert.equal(noConsent.status, 400);
    assert.match(noConsent.body.error.message, /consent/);
    assert.equal((await call("/api/v1/contributions?colour=red")).status, 400);
    assert.equal((await call("/api/v1/contributions", { method: "DELETE" })).status, 405);

    const created = await call("/api/v1/contributions", json(NEW));
    assert.equal(created.status, 201);
    const id = created.body.contribution.id as string;
    assert.equal(created.body.contribution.progress.state, "awaiting_content");
    const versions = `/api/v1/contributions/${id}/versions`;

    for (const declare of [true, false]) {
      const tooBig = await oversized(base, versions, tokens.uploader, declare);
      assert.equal(tooBig.status, 413, `declared length: ${declare}`);
      assert.equal(tooBig.body.error.code, "too_large");
    }
    const pdf = await call(versions, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: "%PDF-1.7",
    });
    assert.equal(pdf.status, 415);
    assert.equal(
      (await call(versions, { method: "POST", headers: { "content-type": "text/plain" }, body: "" })).status,
      400,
    );
    assert.equal(
      (
        await call(versions, {
          method: "POST",
          headers: { "content-type": "text/plain", "x-file-name": "%E0%A4%A" },
          body: "x",
        })
      ).status,
      400,
    );

    const up = await call(versions, {
      method: "POST",
      headers: {
        "content-type": "text/html; charset=utf-8",
        "x-file-name": encodeURIComponent("essai é.html"),
        "x-version-reason": encodeURIComponent("first copy"),
      },
      body: HTML,
    });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.equal(up.body.version.version, 1);
    assert.equal(up.body.contribution.versions[0].file_name, "essai é.html");
    assert.equal(up.body.contribution.progress.message, "Uploaded; text extraction pending.");
    const again = await call(versions, {
      method: "POST",
      headers: { "content-type": "text/html" },
      body: HTML,
    });
    assert.equal(again.status, 409);

    await drain();
    const ready = await call(`/api/v1/contributions/${id}`);
    assert.equal(ready.body.contribution.progress.state, "ready");
    assert.equal(ready.body.contribution.suggestions.title, "An API essay");

    const stale = await call(
      `/api/v1/contributions/${id}/metadata`,
      json({ expected_revision: 4, reason: "r", changes: { language: "en" } }, "PATCH"),
    );
    assert.equal(stale.status, 409);
    const edited = await call(
      `/api/v1/contributions/${id}/metadata`,
      json(
        { expected_revision: 0, reason: "the parser found the language", changes: { language: "en" } },
        "PATCH",
      ),
    );
    assert.equal(edited.status, 200);
    assert.deepEqual(edited.body.edit, { revision: 1, changed: ["language"] });

    assert.equal((await call(`/api/v1/contributions/${id}/submit`, { method: "POST" })).status, 200);
    const review = {
      decision: "approved",
      version: 1,
      metadata_revision: 1,
      basis: "SYNTHETIC own work",
      scope: "full",
    };
    const self = await call(`/api/v1/contributions/${id}/review`, json(review));
    assert.equal(self.status, 403);
    assert.equal(self.body.error.code, "self_review");
    assert.equal(
      (await call(`/api/v1/contributions/${id}/review`, { ...json(review), token: tokens.contributor }))
        .status,
      403,
    );
    const published = await call(`/api/v1/contributions/${id}/review`, {
      ...json(review),
      token: tokens.reviewer,
    });
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(published.body.contribution.status, "published");
    assert.equal(published.body.review.status, "published");
    // The published work is in the public catalogue.
    const work = await call(`/api/v1/works/${published.body.review.workId}`, { token: null });
    assert.equal(work.status, 200);
    const list = await call("/api/v1/contributions?status=published");
    assert.deepEqual(
      list.body.contributions.map((c: { id: string }) => c.id),
      [id],
    );
    assert.equal((await call(`/api/v1/contributions/not-a-uuid`)).status, 404);
  });
});
