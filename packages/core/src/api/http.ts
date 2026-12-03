// M03-T02 versioned JSON API over node:http (ADR-002: the modular monolith serves its own API; the
// web workspace of M03-T05 is a client of it). Doc IV: versioned paths, opaque cursors, explicit
// error codes and a correlation id on every response.
//
//   GET /api/v1/search?q=…[&limit=][&cursor=][&language=][&published_from=][&published_to=]
//                       [&form=][&access_status=][&source=]
//       language, form, access_status and source take several values, repeated or comma-separated.
//   GET /api/v1/works/{work id}     the work's Knowledge Passport subset (catalogue/passport.ts)
//   GET /api/v1/health
//
// Search responses carry `partial_coverage`, per-source `coverage` and `external_results` (records at
// other sources, never this library's works; federation.ts).
// Every response is JSON with `correlation_id`; errors are {error: {code, message, field?}}. The
// request log records method, path, status, time and correlation id, never the query string.

import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { workPassport } from "../catalogue/passport.ts";
import type { Database } from "../platform/db.ts";
import {
  applyRecordedRightsChanges,
  RightsNotAppliedError,
  SEARCH_INDEX_VERSION,
} from "../search/documents.ts";
import { type Federation, federatedSearch } from "../search/federation.ts";
import { SEARCH_API_VERSION, SearchError, type SearchFilters, type SearchRequest } from "../search/query.ts";
import { handleStaffRequest, type StaffOptions } from "./staff-routes.ts";

export type ApiErrorCode =
  | "invalid_query"
  | "invalid_filter"
  | "invalid_cursor"
  | "invalid_parameter"
  | "not_found"
  | "unknown_route"
  | "method_not_allowed"
  | "unavailable"
  | "internal_error"
  // M04-T06 staff routes (staff-routes.ts)
  | "unauthenticated"
  | "forbidden"
  | "self_review"
  | "conflict"
  | "too_large"
  | "unsupported_media_type"
  | "invalid_body";

const STATUS: Record<ApiErrorCode, number> = {
  invalid_query: 400,
  invalid_filter: 400,
  invalid_cursor: 400,
  invalid_parameter: 400,
  not_found: 404,
  unknown_route: 404,
  method_not_allowed: 405,
  unavailable: 503,
  internal_error: 500,
  unauthenticated: 401,
  forbidden: 403,
  self_review: 403,
  conflict: 409,
  too_large: 413,
  unsupported_media_type: 415,
  invalid_body: 400,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly field: string | undefined;
  /** For a merged work: the work it now lives under. */
  readonly movedTo: string | undefined;
  /** Extra response headers (www-authenticate, allow). */
  headers: Record<string, string> = {};
  constructor(code: ApiErrorCode, message: string, field?: string, movedTo?: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.field = field;
    this.movedTo = movedTo;
  }
}

export interface RequestLogEntry {
  correlation_id: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  error?: string;
}

export interface ApiOptions {
  db: Database;
  /** One entry per request; defaults to a JSON line on stdout. */
  log?: (entry: RequestLogEntry) => void;
  /**
   * Sources asked when an identifier is not held locally (M03-T04). Absent or null: only this
   * library's catalogue is searched, and responses carry an empty coverage list.
   */
  federation?: Federation | null;
  /**
   * Staff sign-in and contribution (M04-T06): the session secret and the artifact stores. Absent or
   * null: the staff routes answer 503 and nothing can be contributed.
   */
  staff?: StaffOptions | null;
}

/** A caller's correlation id is kept when it is a plain token; otherwise a new one is made. */
const CORRELATION_ID = /^[A-Za-z0-9._:-]{8,128}$/;
export const CORRELATION_HEADER = "x-correlation-id";

const SCALAR = ["q", "limit", "cursor", "published_from", "published_to"] as const;
const LIST = ["language", "form", "access_status", "source"] as const;
const KNOWN = new Set<string>([...SCALAR, ...LIST]);

function integer(params: URLSearchParams, name: string, code: "invalid_parameter" | "invalid_filter") {
  const v = params.get(name);
  if (v === null) return undefined;
  if (!/^-?\d{1,6}$/.test(v)) throw new ApiError(code, `${name} must be a whole number`, name);
  return Number(v);
}

/** The search request a query string stands for; every problem is an ApiError naming its parameter. */
export function parseSearchParams(params: URLSearchParams): SearchRequest {
  for (const name of new Set(params.keys())) {
    if (!KNOWN.has(name)) throw new ApiError("invalid_parameter", `unknown parameter "${name}"`, name);
    if ((SCALAR as readonly string[]).includes(name) && params.getAll(name).length > 1)
      throw new ApiError("invalid_parameter", `"${name}" may be given once`, name);
  }
  const list = (name: string) =>
    params
      .getAll(name)
      .flatMap((v) => v.split(","))
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  const filters: SearchFilters = {};
  const languages = list("language");
  if (languages.length > 0) filters.languages = languages;
  const forms = list("form");
  if (forms.length > 0) filters.forms = forms;
  const access = list("access_status");
  if (access.length > 0) filters.accessStatuses = access;
  const sources = list("source");
  if (sources.length > 0) filters.sources = sources;
  const from = integer(params, "published_from", "invalid_filter");
  if (from !== undefined) filters.publishedFrom = from;
  const to = integer(params, "published_to", "invalid_filter");
  if (to !== undefined) filters.publishedTo = to;
  return {
    q: params.get("q") ?? "",
    limit: integer(params, "limit", "invalid_parameter"),
    cursor: params.get("cursor"),
    filters,
  };
}

/** PostgreSQL errors that mean the database is unreachable or the query ran out of time. */
function unavailable(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === "string" && (code === "57014" || code.startsWith("08") || code === "57P03"))
    return true;
  return /ECONNREFUSED|ECONNRESET|Connection terminated|timeout exceeded/i.test(
    String((e as Error)?.message),
  );
}

function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(res.req.method === "HEAD" ? undefined : text);
}

export function createApiHandler(options: ApiOptions) {
  /**
   * Rights recorded before a request are applied before it is answered: a revocation is never served
   * after it is recorded, even before the consumer loop's next cycle (M03-end review A-H1).
   */
  const rightsApplied = async <T>(read: () => Promise<T>): Promise<T> => {
    await applyRecordedRightsChanges(options.db);
    return read();
  };
  const log =
    options.log ?? ((e: RequestLogEntry) => console.log(JSON.stringify({ event: "api.request", ...e })));
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const t0 = performance.now();
    const given = req.headers[CORRELATION_HEADER];
    const correlationId = typeof given === "string" && CORRELATION_ID.test(given) ? given : randomUUID();
    res.setHeader("X-Correlation-Id", correlationId);
    let url = new URL("http://localhost/");
    let status = 500;
    let errorCode: string | undefined;
    try {
      try {
        url = new URL(req.url ?? "/", "http://localhost");
      } catch {
        throw new ApiError("invalid_parameter", "the request target is not a valid URL");
      }
      const route = url.pathname.replace(/\/+$/, "");
      const staffAnswer = await handleStaffRequest(
        options.staff ?? null,
        options.db,
        req,
        route,
        url,
        correlationId,
      );
      if (staffAnswer) {
        status = staffAnswer.status;
        send(res, status, staffAnswer.body);
        return;
      }
      const routes: Record<string, () => Promise<unknown>> = {
        "/api/v1/search": async () => ({
          ...(await rightsApplied(() =>
            federatedSearch(options.db, parseSearchParams(url.searchParams), options.federation ?? null),
          )),
          correlation_id: correlationId,
        }),
        "/api/v1/health": async () => {
          const r = await options.db.query<{ n: number }>("select count(*)::int as n from search_document");
          return {
            status: "ok",
            api_version: SEARCH_API_VERSION,
            index_version: SEARCH_INDEX_VERSION,
            documents: r.rows[0]?.n ?? 0,
            correlation_id: correlationId,
          };
        },
      };
      const workRoute = /^\/api\/v1\/works\/([^/]+)$/.exec(route);
      const handler =
        routes[route] ??
        (workRoute
          ? async () => {
              for (const name of url.searchParams.keys())
                throw new ApiError("invalid_parameter", `unknown parameter "${name}"`, name);
              const id = workRoute[1] ?? "";
              const found = await rightsApplied(() => workPassport(options.db, id));
              if (found.kind === "merged")
                throw new ApiError(
                  "not_found",
                  `work ${id} was merged into ${found.into}`,
                  undefined,
                  found.into,
                );
              if (found.kind === "not_found")
                throw new ApiError("not_found", `no work ${id} in the catalogue`);
              return { api_version: SEARCH_API_VERSION, work: found.passport, correlation_id: correlationId };
            }
          : undefined);
      // Not "not_found": that code means the requested work does not exist (M03-end review B-M3).
      if (!handler) throw new ApiError("unknown_route", `no resource at ${url.pathname}`);
      if (req.method !== "GET" && req.method !== "HEAD")
        throw new ApiError("method_not_allowed", `${req.method} is not allowed; use GET`);
      const body = await handler();
      status = 200;
      send(res, status, body);
    } catch (e) {
      let err: ApiError;
      if (e instanceof ApiError) err = e;
      else if (e instanceof SearchError) err = new ApiError(e.code, e.message, e.field);
      // Recorded rights changes not applied: nothing is answered from documents they may change.
      else if (e instanceof RightsNotAppliedError)
        err = new ApiError(
          "unavailable",
          "search is unavailable while recorded rights changes are applied; try again shortly",
        );
      else if (unavailable(e))
        err = new ApiError("unavailable", "the catalogue is unavailable; try again later");
      else
        err = new ApiError(
          "internal_error",
          "the request failed; quote the correlation id when reporting it",
        );
      status = STATUS[err.code];
      errorCode = err.code;
      const body = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.field ? { field: err.field } : {}),
          ...(err.movedTo ? { moved_to: err.movedTo } : {}),
        },
        correlation_id: correlationId,
      };
      send(res, status, body, {
        ...(err.code === "method_not_allowed" ? { allow: "GET, HEAD" } : {}),
        ...err.headers,
      });
      if (err.code === "internal_error" || err.code === "unavailable")
        console.error(
          JSON.stringify({ event: "api.error", correlation_id: correlationId, error: String(e) }),
        );
    } finally {
      log({
        correlation_id: correlationId,
        method: req.method ?? "",
        path: url.pathname,
        status,
        ms: Math.round(performance.now() - t0),
        ...(errorCode ? { error: errorCode } : {}),
      });
    }
  };
}

export function createApiServer(options: ApiOptions): Server {
  const handler = createApiHandler(options);
  return createServer((req, res) => {
    // The handler answers every error itself; this only keeps a failure while answering (a socket
    // gone mid-write) from ending the process for everyone (M03-end review A-M1).
    handler(req, res).catch((e) => {
      console.error(JSON.stringify({ event: "api.unhandled", error: String(e) }));
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
      res.end();
    });
  });
}
