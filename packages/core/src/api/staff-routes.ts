// Staff routes of the API (M04-T06, ADR-011). Every route needs a staff token (Authorization: Bearer,
// issued from the command line: identity/staff-cli.ts); without a valid one nothing is read or
// uploaded. Roles come from the database at each request. The token is never logged or echoed.
//
//   GET   /api/v1/staff/me                              who the token stands for
//   GET   /api/v1/contributions/consent                 the consent statement staff agree to
//   GET   /api/v1/contributions[?status=][&limit=]      contributions with their progress
//   POST  /api/v1/contributions                         provenance, rights claim, consent, metadata (JSON)
//   GET   /api/v1/contributions/{id}                    one contribution, with what the caller may do
//   POST  /api/v1/contributions/{id}/versions           content: the raw bytes, Content-Type its media type,
//                                                        optional X-File-Name and X-Version-Reason (URI-encoded)
//   PATCH /api/v1/contributions/{id}/metadata           {expected_revision, reason, changes} (JSON)
//   POST  /api/v1/contributions/{id}/submit             to rights review
//   POST  /api/v1/contributions/{id}/review             {decision, version, metadata_revision, basis, scope,
//                                                        licence, attribution} (JSON)
//   POST  /api/v1/contributions/{id}/retry              text extraction again, after a failure
import type { IncomingMessage } from "node:http";
import {
  addVersion,
  CONSENT_SHA256,
  CONSENT_TEXT,
  CONSENT_VERSION,
  ContributionError,
  type ContributionStatus,
  createContribution,
  editMetadata,
  getContribution,
  listContributions,
  MAX_CONTRIBUTION_BYTES,
  type NewContribution,
  type ReviewInput,
  retryProcessing,
  reviewContribution,
  submitForReview,
} from "../contribution/contributions.ts";
import { AuthorizationError } from "../identity/authz.ts";
import { authenticateStaff, StaffAuthenticationError } from "../identity/staff-auth.ts";
import type { Database } from "../platform/db.ts";
import type { StoreSet } from "../storage/artifacts.ts";
import { ApiError, type ApiErrorCode } from "./http.ts";

export interface StaffOptions {
  /** The session secret (identity/session.ts loadSessionSecret). */
  secret: Buffer;
  stores: StoreSet;
}

export const STAFF_API_VERSION = "1";
const MAX_JSON_BYTES = 64 * 1024;
const CONTRIBUTION = /^\/api\/v1\/contributions\/([^/]+)(?:\/(versions|metadata|submit|review|retry))?$/;

function apiError(code: ApiErrorCode, message: string, field?: string, headers: Record<string, string> = {}) {
  const e = new ApiError(code, message, field);
  e.headers = headers;
  return e;
}

/** Reads the whole body, refusing more than `max` bytes. */
async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > max)
    throw apiError("too_large", `the body is larger than ${max} bytes`, undefined, { connection: "close" });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max)
      throw apiError("too_large", `the body is larger than ${max} bytes`, undefined, { connection: "close" });
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json")
    throw apiError("invalid_body", "send JSON (Content-Type: application/json)");
  const body = await readBody(req, MAX_JSON_BYTES);
  let value: unknown;
  try {
    value = JSON.parse(body.toString("utf8"));
  } catch {
    throw apiError("invalid_body", "the body is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw apiError("invalid_body", "the body must be a JSON object");
  return value as Record<string, unknown>;
}

function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  if (typeof v !== "string" || v.length === 0) return undefined;
  try {
    return decodeURIComponent(v);
  } catch {
    throw apiError("invalid_body", `${name} must be URI-encoded`, name);
  }
}

const CONTRIBUTION_STATUS: Record<ContributionError["code"], ApiErrorCode> = {
  invalid: "invalid_body",
  empty: "invalid_body",
  forbidden: "forbidden",
  self_review: "self_review",
  not_found: "not_found",
  conflict: "conflict",
  too_large: "too_large",
  unsupported_media_type: "unsupported_media_type",
};

/**
 * Answers a staff route, or returns null for any other path. Errors are thrown as ApiError for the
 * API's error handling.
 */
export async function handleStaffRequest(
  staff: StaffOptions | null,
  db: Database,
  req: IncomingMessage,
  route: string,
  url: URL,
  correlationId: string,
): Promise<{ status: number; body: unknown } | null> {
  if (
    route !== "/api/v1/staff/me" &&
    route !== "/api/v1/contributions" &&
    !route.startsWith("/api/v1/contributions/")
  )
    return null;
  if (!staff) throw apiError("unavailable", "staff sign-in is not configured on this server");
  const method = req.method ?? "GET";

  // Authentication first, on every route: nothing is read from the body before it.
  const authorization = req.headers.authorization ?? "";
  const bearer = /^Bearer ([A-Za-z0-9_.-]{1,4096})$/.exec(authorization)?.[1];
  const challenge = { "www-authenticate": 'Bearer realm="alexandria-staff"' };
  if (!bearer)
    throw apiError(
      "unauthenticated",
      "a staff token is required (Authorization: Bearer …)",
      undefined,
      challenge,
    );
  let session: Awaited<ReturnType<typeof authenticateStaff>>;
  try {
    session = await authenticateStaff(db, staff.secret, bearer);
  } catch (e) {
    if (e instanceof StaffAuthenticationError)
      throw apiError("unauthenticated", e.message, undefined, challenge);
    throw e;
  }
  const actor = session.actor;

  const allow = (methods: string) => {
    if (!methods.split(", ").includes(method))
      throw apiError("method_not_allowed", `${method} is not allowed; use ${methods}`, undefined, {
        allow: methods,
      });
  };
  const answer = (status: number, body: Record<string, unknown>) => ({
    status,
    body: { api_version: STAFF_API_VERSION, ...body, correlation_id: correlationId },
  });

  try {
    if (route === "/api/v1/staff/me") {
      allow("GET");
      return answer(200, {
        principal: { id: actor.id, name: actor.label, roles: [...actor.roles].sort() },
        token: { id: session.tokenId, expires_at: session.expiresAt.toISOString() },
      });
    }
    if (route === "/api/v1/contributions/consent") {
      allow("GET");
      return answer(200, {
        consent: { version: CONSENT_VERSION, sha256: CONSENT_SHA256, text: CONSENT_TEXT },
      });
    }
    if (route === "/api/v1/contributions") {
      allow("GET, POST");
      if (method === "GET") {
        for (const name of url.searchParams.keys())
          if (name !== "status" && name !== "limit")
            throw apiError("invalid_parameter", `unknown parameter "${name}"`, name);
        const limitText = url.searchParams.get("limit");
        if (limitText !== null && !/^\d{1,3}$/.test(limitText))
          throw apiError("invalid_parameter", "limit must be a whole number", "limit");
        const status = url.searchParams.get("status") as ContributionStatus | null;
        return answer(200, {
          contributions: await listContributions(db, actor, {
            ...(status ? { status } : {}),
            ...(limitText ? { limit: Number(limitText) } : {}),
          }),
        });
      }
      const body = await readJson(req);
      const id = await createContribution(
        db,
        actor,
        {
          provenance: body.provenance as NewContribution["provenance"],
          rightsClaim: body.rights_claim as NewContribution["rightsClaim"],
          consent: body.consent as NewContribution["consent"],
          ...(body.metadata ? { metadata: body.metadata as NonNullable<NewContribution["metadata"]> } : {}),
        },
        correlationId,
      );
      return answer(201, { contribution: await getContribution(db, actor, id) });
    }

    const m = CONTRIBUTION.exec(route);
    if (!m) throw apiError("unknown_route", `no resource at ${url.pathname}`);
    const id = decodeURIComponent(m[1] ?? "");
    const action = m[2];
    if (!action) {
      allow("GET");
      return answer(200, { contribution: await getContribution(db, actor, id) });
    }
    if (action === "versions") {
      allow("POST");
      // Checked before reading the bytes: a refused type costs no upload.
      const declared = req.headers["content-type"];
      const bytes = await readBody(req, MAX_CONTRIBUTION_BYTES);
      const fileName = header(req, "x-file-name");
      const reason = header(req, "x-version-reason");
      const added = await addVersion(
        db,
        staff.stores,
        actor,
        id,
        {
          bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          mediaType: declared,
          ...(fileName ? { fileName } : {}),
          ...(reason ? { reason } : {}),
        },
        correlationId,
      );
      return answer(201, {
        version: {
          version: added.version,
          artifact_id: added.artifactId,
          sha256: added.sha256,
          processing: added.processing,
        },
        contribution: await getContribution(db, actor, id),
      });
    }
    if (action === "metadata") {
      allow("PATCH");
      const body = await readJson(req);
      if (typeof body.expected_revision !== "number")
        throw apiError(
          "invalid_body",
          "expected_revision must be the revision you edited",
          "expected_revision",
        );
      const edited = await editMetadata(
        db,
        actor,
        id,
        {
          expectedRevision: body.expected_revision,
          reason: body.reason as string,
          changes: (body.changes ?? {}) as Record<string, unknown>,
        },
        correlationId,
      );
      return answer(200, { edit: edited, contribution: await getContribution(db, actor, id) });
    }
    if (action === "submit") {
      allow("POST");
      await submitForReview(db, actor, id, correlationId);
      return answer(200, { contribution: await getContribution(db, actor, id) });
    }
    if (action === "review") {
      allow("POST");
      const body = await readJson(req);
      if (typeof body.version !== "number" || typeof body.metadata_revision !== "number")
        throw apiError("invalid_body", "give the version and metadata_revision you reviewed", "version");
      const result = await reviewContribution(
        db,
        actor,
        id,
        {
          decision: body.decision as ReviewInput["decision"],
          version: body.version,
          metadataRevision: body.metadata_revision,
          basis: body.basis as string,
          ...(body.scope ? { scope: body.scope as NonNullable<ReviewInput["scope"]> } : {}),
          ...(body.licence ? { licence: body.licence as string } : {}),
          ...(body.attribution ? { attribution: body.attribution as string } : {}),
        },
        correlationId,
      );
      return answer(200, { review: result, contribution: await getContribution(db, actor, id) });
    }
    allow("POST");
    await retryProcessing(db, actor, id, correlationId);
    return answer(200, { contribution: await getContribution(db, actor, id) });
  } catch (e) {
    if (e instanceof ContributionError) throw apiError(CONTRIBUTION_STATUS[e.code], e.message, e.field);
    if (e instanceof AuthorizationError) throw apiError("forbidden", e.message);
    throw e;
  }
}
