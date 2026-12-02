// Server-side client of the core HTTP API (ADR-002: the web app is a client of the modular
// monolith's own API). Pages never read the database and never hold results of their own.
// ALEXANDRIA_API_URL names the API (default http://127.0.0.1:8787, api/serve-cli.ts).
import type { PassportDate, WorkPassport } from "../../core/src/catalogue/passport.ts";
import type { FederatedPage } from "../../core/src/search/federation.ts";

export type { FederatedPage, PassportDate, WorkPassport };

/** Longer than the federation budget (2.5 s) plus the local search. */
const TIMEOUT_MS = 8000;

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

async function get<T>(path: string): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
  if (res.ok) return { kind: "ok", body: body as T, correlationId };
  const e =
    (body as { error?: { code?: string; message?: string; field?: string; moved_to?: string } } | null)
      ?.error ?? {};
  return {
    kind: "error",
    status: res.status,
    code: e.code ?? "unknown",
    message: e.message ?? `The catalogue answered HTTP ${res.status}.`,
    ...(e.field ? { field: e.field } : {}),
    ...(e.moved_to ? { movedTo: e.moved_to } : {}),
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
  return get<FederatedPage>(`/api/v1/search?${query}`);
}

export function work(id: string): Promise<ApiResult<{ work: WorkPassport }>> {
  return get<{ work: WorkPassport }>(`/api/v1/works/${encodeURIComponent(id)}`);
}
