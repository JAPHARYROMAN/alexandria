// Server-side client of the core API's staff routes (M04-T06, ADR-011). The staff token lives only in
// an HttpOnly, SameSite=Strict cookie scoped to /staff; pages and route handlers read it on the server
// and send it to the API as a Bearer token. It is never rendered, logged or put in a URL.
// Forms post to route handlers, which check that the request comes from this site (Origin), call the
// API and answer with a redirect (303) to a page that shows what happened. Without JavaScript every
// step works the same.
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { type ApiFailure, apiUrl } from "./api.ts";

interface Person {
  id: string;
  name: string;
}

/**
 * A contribution as GET /api/v1/contributions/{id} answers it (core contribution/contributions.ts
 * getContribution), as far as the pages read it. Declared here, not imported: the pages are clients
 * of the API, and `isContribution` checks each answer against it.
 */
export interface ContributionView {
  id: string;
  status: string;
  progress: { state: string; message: string };
  uploader: Person;
  provenance: { origin: string; obtained: string };
  rights_claim: { basis: string; statement: string; licence: string | null };
  consent: { store: boolean; process: boolean; publish: boolean };
  metadata: {
    title: string | null;
    creators: string[];
    language: string | null;
    date: string | null;
    edition_statement: string | null;
    publisher: string | null;
    notes: string | null;
    work: { kind: "new" } | { kind: "existing"; id: string };
  };
  metadata_revision: number;
  current_version: number;
  suggestions: { title: string | null; language: string | null } | null;
  versions: Array<{
    version: number;
    sha256: string;
    media_type: string;
    byte_size: number;
    file_name: string | null;
    reason: string | null;
    uploaded_by: Person;
    uploaded_at: string;
    processing: { status: string; reason: string | null; detail: string | null } | null;
  }>;
  edits: Array<{
    revision: number;
    field: string;
    before: unknown;
    after: unknown;
    edited_by: Person;
    edited_at: string;
    reason: string;
  }>;
  reviews: Array<{
    version: number;
    metadata_revision: number;
    reviewer: Person;
    decision: string;
    basis: string;
    scope: string | null;
    decided_at: string;
  }>;
  duplicates: Array<{ artifact_id: string; contribution_id: string | null; work_id: string | null }>;
  similar_works: Array<{ id: string; title: string; score: number }>;
  work_id: string | null;
  edition_id: string | null;
  allowed: {
    upload: boolean;
    edit: boolean;
    submit: boolean;
    retry: boolean;
    review: boolean;
    self_review_blocked: boolean;
  };
}

export const STAFF_COOKIE = "alexandria_staff";
export const STAFF_PATH = "/staff";

export type StaffResult<T> = { kind: "ok"; status: number; body: T } | ApiFailure;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
type Check = (v: unknown) => boolean;
const str: Check = (v) => typeof v === "string";
const num: Check = (v) => typeof v === "number" && Number.isFinite(v);
const bool: Check = (v) => typeof v === "boolean";
const orNull =
  (c: Check): Check =>
  (v) =>
    v === null || c(v);
const arrayOf =
  (c: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(c);
const record =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries(fields).every(([k, c]) => c(v[k]));
const person = record({ id: str, name: str });

/** The parts of an answer the staff pages read: an answer of another shape is an error, not a crash. */
const isContribution: Check = record({
  id: str,
  status: str,
  progress: record({ state: str, message: str }),
  uploader: person,
  provenance: record({ origin: str, obtained: str }),
  rights_claim: record({ basis: str, statement: str, licence: orNull(str) }),
  consent: record({ store: bool, process: bool, publish: bool }),
  metadata: record({
    title: orNull(str),
    creators: arrayOf(str),
    language: orNull(str),
    date: orNull(str),
    edition_statement: orNull(str),
    publisher: orNull(str),
    notes: orNull(str),
    work: record({ kind: str }),
  }),
  metadata_revision: num,
  current_version: num,
  suggestions: orNull(record({ title: orNull(str), language: orNull(str) })),
  versions: arrayOf(
    record({
      version: num,
      sha256: str,
      media_type: str,
      byte_size: num,
      file_name: orNull(str),
      reason: orNull(str),
      uploaded_by: person,
      uploaded_at: str,
      processing: orNull(record({ status: str, reason: orNull(str), detail: orNull(str) })),
    }),
  ),
  edits: arrayOf(record({ revision: num, field: str, edited_by: person, edited_at: str, reason: str })),
  reviews: arrayOf(
    record({
      version: num,
      metadata_revision: num,
      reviewer: person,
      decision: str,
      basis: str,
      scope: orNull(str),
      decided_at: str,
    }),
  ),
  duplicates: arrayOf(record({ artifact_id: str, contribution_id: orNull(str), work_id: orNull(str) })),
  similar_works: arrayOf(record({ id: str, title: str, score: num })),
  work_id: orNull(str),
  edition_id: orNull(str),
  allowed: record({
    upload: bool,
    edit: bool,
    submit: bool,
    retry: bool,
    review: bool,
    self_review_blocked: bool,
  }),
});

export interface StaffMe {
  principal: { id: string; name: string; roles: string[] };
  token: { id: string; expires_at: string };
}
export interface ContributionSummary {
  id: string;
  status: string;
  title: string | null;
  current_version: number;
  uploader: { id: string; name: string };
  updated_at: string;
  progress: { state: string; message: string };
}

export const shapes = {
  me: record({
    principal: record({ id: str, name: str, roles: arrayOf(str) }),
    token: record({ id: str, expires_at: str }),
  }) as (v: unknown) => v is StaffMe,
  list: record({
    contributions: arrayOf(
      record({
        id: str,
        status: str,
        title: orNull(str),
        current_version: num,
        uploader: person,
        updated_at: str,
        progress: record({ state: str, message: str }),
      }),
    ),
  }) as (v: unknown) => v is { contributions: ContributionSummary[] },
  contribution: record({ contribution: isContribution }) as (
    v: unknown,
  ) => v is { contribution: ContributionView },
  consent: record({ consent: record({ version: str, sha256: str, text: str }) }) as (
    v: unknown,
  ) => v is { consent: { version: string; sha256: string; text: string } },
  any: ((v: unknown) => isObject(v)) as (v: unknown) => v is Record<string, unknown>,
};

/** Uploads take longer than lookups; ALEXANDRIA_API_TIMEOUT_MS still bounds the lookups. */
function timeoutMs(upload: boolean): number {
  if (upload) return 120_000;
  const n = Number(process.env.ALEXANDRIA_API_TIMEOUT_MS);
  return Number.isInteger(n) && n > 0 ? n : 8000;
}

export async function staffApi<T>(
  token: string,
  method: string,
  path: string,
  shape: (v: unknown) => v is T,
  body?: { json: unknown } | { bytes: Blob; type: string; headers?: Record<string, string> },
): Promise<StaffResult<T>> {
  const headers: Record<string, string> = { accept: "application/json", authorization: `Bearer ${token}` };
  let payload: BodyInit | undefined;
  if (body && "json" in body) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body.json);
  } else if (body) {
    headers["content-type"] = body.type;
    Object.assign(headers, body.headers ?? {});
    payload = body.bytes;
  }
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      method,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs(body !== undefined && !("json" in body))),
      ...(payload === undefined ? {} : { body: payload }),
    });
  } catch {
    return {
      kind: "error",
      status: null,
      code: "unreachable",
      message: "The library's API could not be reached.",
      correlationId: null,
    };
  }
  const correlationId = res.headers.get("x-correlation-id");
  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    return {
      kind: "error",
      status: res.status,
      code: "bad_response",
      message: "The API sent an answer that could not be read.",
      correlationId,
    };
  }
  if (res.ok) {
    if (shape(parsed)) return { kind: "ok", status: res.status, body: parsed };
    return {
      kind: "error",
      status: res.status,
      code: "bad_response",
      message: "The API sent an answer this site does not understand.",
      correlationId,
    };
  }
  const e: { code?: unknown; message?: unknown; field?: unknown } =
    isObject(parsed) && isObject(parsed.error) ? parsed.error : {};
  return {
    kind: "error",
    status: res.status,
    code: typeof e.code === "string" ? e.code : "unknown",
    message: typeof e.message === "string" ? e.message : `The API answered HTTP ${res.status}.`,
    ...(typeof e.field === "string" ? { field: e.field } : {}),
    correlationId,
  };
}

/** The token from the staff cookie, for pages (server components). */
export async function pageToken(): Promise<string | null> {
  return (await cookies()).get(STAFF_COOKIE)?.value ?? null;
}

/** Same check the API makes, so an obviously malformed cookie is not sent anywhere. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_.-]{1,4096}$/;

/**
 * This site's origin as the browser addressed it: the Host header (X-Forwarded-Host and -Proto behind
 * a reverse proxy). Not request.nextUrl: `next start -H 127.0.0.1` reports it as localhost.
 * A cross-site form cannot set these headers, so they cannot be used to pass the Origin check.
 */
export function siteOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  const proto = (request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", ""))
    .split(",")[0]
    ?.trim();
  return `${proto}://${host}`;
}

/** Cookies are marked Secure when the site is reached over HTTPS. */
export const overHttps = (request: NextRequest) => siteOrigin(request).startsWith("https:");

/** A form post from another site (or with no Origin) is refused: the cookie alone proves nothing. */
export function fromThisSite(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin === siteOrigin(request);
}

/** 303 to a page of this site, with a notice (a fixed code) or an error message to show there. */
export function backTo(
  _request: NextRequest,
  path: string,
  outcome: { notice?: string; error?: string; field?: string } = {},
): NextResponse {
  // A relative Location: the browser stays on the host it addressed (where the cookie was set).
  const url = new URL(path, "http://this-site.invalid");
  for (const [k, v] of Object.entries(outcome)) if (v) url.searchParams.set(k, v.slice(0, 400));
  return new NextResponse(null, { status: 303, headers: { location: `${url.pathname}${url.search}` } });
}

export function refused(): NextResponse {
  return new NextResponse("This form must be sent from the Alexandria staff pages.", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/** What a failed call should say on the page. */
export function failureText(f: ApiFailure): string {
  return f.correlationId ? `${f.message} (reference ${f.correlationId})` : f.message;
}

/** The token of a form post, or null. */
export function requestToken(request: NextRequest): string | null {
  const t = request.cookies.get(STAFF_COOKIE)?.value;
  return t && TOKEN_PATTERN.test(t) ? t : null;
}

/** File types staff may upload, and the media type each is sent as when the browser gives none. */
export const ACCEPTED_TYPES: Record<string, string> = {
  ".txt": "text/plain",
  ".text": "text/plain",
  ".html": "text/html",
  ".htm": "text/html",
  ".xhtml": "application/xhtml+xml",
  ".epub": "application/epub+zip",
};
export const MEDIA_TYPES = new Set(Object.values(ACCEPTED_TYPES));
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
export const MAX_FILES = 20;

/** The media type of an uploaded file: what the browser says if it is one we read, else by extension. */
export function mediaTypeOf(file: File): string | null {
  const declared = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (MEDIA_TYPES.has(declared)) return declared;
  const ext = /\.[A-Za-z]+$/.exec(file.name)?.[0]?.toLowerCase() ?? "";
  return ACCEPTED_TYPES[ext] ?? null;
}

export const RIGHTS_LABEL: Record<string, string> = {
  public_domain: "Public domain",
  own_work: "Our own work",
  open_licence: "Open licence",
  permission: "Permission from the rights holder",
  unknown: "Unknown",
};

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  submitted: "Waiting for rights review",
  rejected: "Changes requested",
  published: "Published",
};

export const NOTICES: Record<string, string> = {
  signed_in: "You are signed in.",
  signed_out: "You are signed out. The token still works until it expires or is revoked.",
  created: "Contribution created.",
  uploaded: "Uploaded. Text extraction is pending; check again in a moment.",
  edited: "Metadata saved as a recorded edit.",
  unchanged: "Nothing was changed: the values are the same as before.",
  submitted: "Submitted for rights review by another reviewer.",
  published: "Approved and published.",
  rejected: "Changes requested; the uploader sees your reason.",
  retried: "Text extraction asked again; check again in a moment.",
};
