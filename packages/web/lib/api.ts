// Server-side client of the core HTTP API (ADR-002: the web app is a client of the modular
// monolith's own API). Pages never read the database and never hold results of their own.
// ALEXANDRIA_API_URL names the API (default http://127.0.0.1:8787, api/serve-cli.ts).
import type { PassportDate, WorkPassport } from "../../core/src/catalogue/passport.ts";
import type { FederatedPage } from "../../core/src/search/federation.ts";

export type { FederatedPage, PassportDate, WorkPassport };

/** Longer than the federation budget (2.5 s) plus the local search; ALEXANDRIA_API_TIMEOUT_MS overrides it. */
function timeoutMs(): number {
  const n = Number(process.env.ALEXANDRIA_API_TIMEOUT_MS);
  return Number.isInteger(n) && n > 0 ? n : 8000;
}

export function apiUrl(): string {
  return (process.env.ALEXANDRIA_API_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
}

export interface ApiFailure {
  kind: "error";
  /** HTTP status, or null when the API could not be reached. */
  status: number | null;
  code: string;
  message: string;
  field?: string;
  movedTo?: string;
  correlationId: string | null;
}

export type ApiResult<T> = { kind: "ok"; body: T; correlationId: string | null } | ApiFailure;

/** Checks the parts of an answer a page reads, so an answer of another shape is an error, not a crash. */
type Shape<T> = (body: unknown) => body is T;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isArray = (v: unknown): v is unknown[] => Array.isArray(v);

const isSearchPage: Shape<FederatedPage> = (b): b is FederatedPage =>
  isObject(b) &&
  typeof b.api_version === "number" &&
  isArray(b.results) &&
  isArray(b.external_results) &&
  isArray(b.coverage) &&
  typeof b.total_matches === "number" &&
  (b.next_cursor === null || typeof b.next_cursor === "string") &&
  (b.explanation === null || (isObject(b.explanation) && typeof b.explanation.message === "string"));

const isWorkAnswer: Shape<{ work: WorkPassport }> = (b): b is { work: WorkPassport } =>
  isObject(b) &&
  isObject(b.work) &&
  typeof b.work.work_id === "string" &&
  typeof b.work.title === "string" &&
  isArray(b.work.editions) &&
  isArray(b.work.sources) &&
  isArray(b.work.identifiers) &&
  isArray(b.work.rights) &&
  isObject(b.work.creators) &&
  isObject(b.work.access_status);

/**
 * True only when the API itself says the work does not exist: its JSON error code "not_found" with
 * no merged-into target. A 404 from anything else (a gateway, a wrong base path) is a failure.
 */
export function isMissingWork(f: ApiFailure): boolean {
  return f.status === 404 && f.code === "not_found" && !f.movedTo;
}

/** Set by proxy.ts (and only by it) when the API failed for a work page's work. */
export const WORK_FAILURE_HEADER = "x-alexandria-work-failure";

/** The failure proxy.ts handed over in WORK_FAILURE_HEADER, or null if there is none or it is unreadable. */
export function failureFromHeader(value: string | null): ApiFailure | null {
  if (!value) return null;
  let f: unknown;
  try {
    f = JSON.parse(decodeURIComponent(value));
  } catch {
    return null;
  }
  if (!isObject(f) || f.kind !== "error" || typeof f.code !== "string" || typeof f.message !== "string")
    return null;
  return {
    kind: "error",
    status: typeof f.status === "number" ? f.status : null,
    code: f.code,
    message: f.message,
    ...(typeof f.field === "string" ? { field: f.field } : {}),
    correlationId: typeof f.correlationId === "string" ? f.correlationId : null,
  };
}

async function get<T>(path: string, shape: Shape<T>): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs()),
      headers: { accept: "application/json" },
    });
  } catch {
    return {
      kind: "error",
      status: null,
      code: "unreachable",
      message: "The catalogue could not be reached.",
      correlationId: null,
    };
  }
  const correlationId = res.headers.get("x-correlation-id");
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return {
      kind: "error",
      status: res.status,
      code: "bad_response",
      message: "The catalogue sent an answer that could not be read.",
      correlationId,
    };
  }
  if (res.ok) {
    if (shape(body)) return { kind: "ok", body, correlationId };
    return {
      kind: "error",
      status: res.status,
      code: "bad_response",
      message: "The catalogue sent an answer this site does not understand.",
      correlationId,
    };
  }
  const e: { code?: unknown; message?: unknown; field?: unknown; moved_to?: unknown } =
    isObject(body) && isObject(body.error) ? body.error : {};
  return {
    kind: "error",
    status: res.status,
    code: typeof e.code === "string" ? e.code : "unknown",
    message: typeof e.message === "string" ? e.message : `The catalogue answered HTTP ${res.status}.`,
    ...(typeof e.field === "string" ? { field: e.field } : {}),
    ...(typeof e.moved_to === "string" ? { movedTo: e.moved_to } : {}),
    correlationId,
  };
}

/** Search parameters the web app forwards to the API; anything else in the page URL is ignored. */
export const SEARCH_KEYS = [
  "q",
  "cursor",
  "language",
  "published_from",
  "published_to",
  "access_status",
  "form",
  "source",
] as const;

export type PageParams = Record<string, string | string[] | undefined>;

/** The API query for a page's search parameters: known keys only, empty values dropped. */
export function searchQuery(params: PageParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const key of SEARCH_KEYS) {
    const v = params[key];
    for (const value of Array.isArray(v) ? v : v === undefined ? [] : [v]) {
      const trimmed = value.trim();
      if (trimmed !== "") out.append(key, trimmed);
    }
  }
  return out;
}

export function search(query: URLSearchParams): Promise<ApiResult<FederatedPage>> {
  return get(`/api/v1/search?${query}`, isSearchPage);
}

export function work(id: string): Promise<ApiResult<{ work: WorkPassport }>> {
  return get(`/api/v1/works/${encodeURIComponent(id)}`, isWorkAnswer);
}
