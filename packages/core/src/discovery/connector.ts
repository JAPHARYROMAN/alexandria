// M02-T02 connector contract (AX-038.02, AX-038.03; Doc XI).
//
// A connector turns one source's protocol into canonical drafts. It does not
// decide rights, write to the database, or open sockets itself:
//   - outbound HTTP goes through a SourceTransport (M02-T03 supplies the real one:
//     identifiable UA, host allowlist, SSRF checks, size/time limits, rate limiter);
//   - persistence, cursors and state transitions belong to the harvest job (M02-T05);
//   - the source policy gate (permitted operations) is enforced by the job queue and
//     source registry (M01-T11), using the operations a connector declares here.
//
// The contract separates three things AX-038.02 says must not be confused:
// pagination position (PageToken), incremental markers (`since`), and record dates.
import { createHash } from "node:crypto";
import { RIGHTS_ACTIONS, type RightsAction } from "../admission/rights.ts";
import type { HistoricalDate } from "../catalogue/historical-date.ts";
import { IDENTIFIER_SCOPES, type IdentifierType, normalizeIdentifier } from "../catalogue/identifiers.ts";
import type { FailureInput } from "../compute/jobs.ts";

/** Kinds a metadata connector can emit. source_record.record_kind also allows 'item' (artifacts, M04). */
export type RecordKind = "work" | "edition" | "agent";
export const RECORD_KINDS: readonly RecordKind[] = ["work", "edition", "agent"];

// ───────────── Transport ─────────────

export interface TransportResponse {
  /** Final URL after any redirects the transport followed. */
  url: string;
  status: number;
  retrievedAt: Date;
  contentType: string | null;
  /** Value of Retry-After, if the server sent one (raw header text). */
  retryAfter: string | null;
  body: Uint8Array;
}

export interface GetOptions {
  /**
   * The connector's endpoint policy. The transport applies it to the first URL and to every
   * redirect target BEFORE requesting it; a URL it refuses is a `policy` error and is never sent.
   */
  permit?: (url: string) => boolean;
  /**
   * performance.now() after which no request of this call may be sent (M03-end review A-M2): a
   * request still waiting for its rate slot then is not sent, and its quota unit is given back.
   */
  deadline?: number;
}

/** Outbound HTTP as a connector sees it. */
export interface SourceTransport {
  get(url: string, options?: GetOptions): Promise<TransportResponse>;
}

export type ConnectorErrorClass =
  | "transient" // network failure, 5xx: retry with backoff
  | "rate_limited" // 429 or equivalent: retry after the server's delay
  | "unexpected_status" // other 4xx/3xx: permanent until a human looks
  | "policy" // blocked by transport policy (host not allowed, private address)
  | "checkpoint"; // checkpoint unusable (corrupt, other connector version)

/** The only error type connector methods may throw. */
export class ConnectorError extends Error {
  readonly errorClass: ConnectorErrorClass;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;
  constructor(errorClass: ConnectorErrorClass, message: string, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "ConnectorError";
    this.errorClass = errorClass;
    this.retryable = errorClass === "transient" || errorClass === "rate_limited";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A request not sent because its GetOptions.deadline passed while it waited for its slot. */
export class SendDeadlineError extends ConnectorError {
  constructor(url: string) {
    super("transient", `the time for this request ran out before it could be sent: ${url}`);
    this.name = "SendDeadlineError";
  }
}

/** Maps any connector failure to the job queue's failure record. Unknown errors are not retried. */
export function toJobFailure(e: unknown): FailureInput {
  if (e instanceof ConnectorError)
    return { errorClass: `connector.${e.errorClass}`, message: e.message, retryable: e.retryable };
  const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return { errorClass: "connector.contract_violation", message, retryable: false };
}

// ───────────── Records ─────────────

export interface RecordRef {
  kind: RecordKind;
  /** The source's own stable identifier (source_record.external_id). */
  externalId: string;
  /** Human-facing source page, kept for attribution and provenance (AX-035.02). */
  url: string;
}

export interface SourcePayload {
  ref: RecordRef;
  /** URL the bytes were actually read from. */
  fetchedFrom: string;
  observedAt: Date;
  /**
   * sha256 of the exact bytes received (source_record.raw_sha256). For a record carried inside a
   * listing page (`container` set) it is the sha256 of the record's canonical JSON instead, and the
   * page's own byte hash is in `container`.
   */
  rawSha256: string;
  byteLength: number;
  /** Parsed body. Stored as raw_payload only when capabilities.rawPayload is "retain". */
  body: unknown;
  /** The listing page this record arrived in, when it was not fetched on its own. */
  container?: { url: string; sha256: string };
}

export type FetchResult =
  | { status: "ok"; payload: SourcePayload }
  | {
      status: "deleted";
      ref: RecordRef;
      observedAt: Date;
      reason: string;
      /** Where the source says the record now lives (a redirect/merge), if anywhere. */
      redirectTo: RecordRef | null;
      rawSha256: string | null;
    }
  | { status: "malformed"; ref: RecordRef; observedAt: Date; rawSha256: string; detail: string };

// ───────────── Canonical drafts (pre-identity-resolution; no database ids) ─────────────

export interface ExternalRef {
  kind: RecordKind;
  externalId: string;
}

export interface IdentifierDraft {
  type: IdentifierType;
  /** Already normalised with normalizeIdentifier. */
  value: string;
}

export interface WorkDraft {
  kind: "work";
  title: string;
  subtitle: string | null;
  /** ISO 639 code as stated by the source; null when not stated. */
  originalLanguage: string | null;
  created: HistoricalDate | null;
  creators: Array<{
    ref: ExternalRef;
    role: "author" | "creator" | "contributor" | "compiler" | "attributed";
  }>;
  identifiers: IdentifierDraft[];
  subjects: string[];
}

export interface EditionDraft {
  kind: "edition";
  /** Works this edition manifests, as the source states them. */
  works: ExternalRef[];
  title: string;
  subtitle: string | null;
  editionStatement: string | null;
  languages: string[];
  publishers: string[];
  published: HistoricalDate | null;
  contributors: Array<{
    ref: ExternalRef | null;
    name: string | null;
    role: "translator" | "editor" | "illustrator" | "publisher" | "contributor";
  }>;
  translatedFrom: string[];
  identifiers: IdentifierDraft[];
}

export interface AgentDraft {
  kind: "agent";
  name: string;
  agentKind: "person" | "organization" | "unknown";
  born: HistoricalDate | null;
  died: HistoricalDate | null;
  identifiers: IdentifierDraft[];
}

export type CanonicalDraft = WorkDraft | EditionDraft | AgentDraft;

export type MappingIssueCode =
  | "missing_field" // the source omitted it; the draft holds null/empty, never a guess
  | "invalid_identifier" // dropped from identifiers; the source value stays in the payload
  | "unparsed_date" // date kept as null; the source text stays in the payload
  | "invalid_value"; // present but unusable (wrong type, empty)

export interface MappingIssue {
  code: MappingIssueCode;
  /** Source field name (top level, or a dotted path). */
  field: string;
  detail?: string;
}

export type MapResult =
  | {
      status: "mapped";
      ref: RecordRef;
      draft: CanonicalDraft;
      /** Source fields the mapper did not consume, kept verbatim (schema drift, extensions). */
      unmapped: Record<string, unknown>;
      issues: MappingIssue[];
    }
  | {
      status: "rejected";
      ref: RecordRef;
      reason: "malformed" | "missing_required" | "unsupported_kind";
      issues: MappingIssue[];
    };

// ───────────── Checkpoints ─────────────

/** Opaque listing position. Only the connector that issued it can interpret it. */
export type PageToken = string & { readonly __brand: "PageToken" };

export function pageToken(value: string): PageToken {
  return value as PageToken;
}

export interface Checkpoint {
  connectorVersion: string;
  /** Position within the current listing; null = start of listing. */
  page: PageToken | null;
  /** Incremental marker: ISO 8601 instant up to which source changes are covered. Never a page token. */
  since: string | null;
  /** Number of refs emitted so far in this listing (resume consistency check). */
  emitted: number;
}

export interface ListPage {
  refs: RecordRef[];
  /**
   * Full records the listing page itself carried, aligned with `refs` (same length and order), when
   * the source returns them. A harvest may use them instead of fetching each record (fewer requests).
   * A null entry is a record the page carried in a form that cannot be stored: it must be fetched.
   */
  payloads?: Array<SourcePayload | null>;
  /** Checkpoint after this page; null when the listing is complete. */
  next: Checkpoint | null;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function serializeCheckpoint(c: Checkpoint): string {
  return JSON.stringify({
    connectorVersion: c.connectorVersion,
    page: c.page,
    since: c.since,
    emitted: c.emitted,
  });
}

/** Parses and validates a stored checkpoint; refuses one issued by another connector version. */
export function parseCheckpoint(text: string, connectorVersion: string): Checkpoint {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new ConnectorError("checkpoint", "checkpoint is not valid JSON");
  }
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new ConnectorError("checkpoint", "checkpoint must be an object");
  const o = v as Record<string, unknown>;
  if (o.connectorVersion !== connectorVersion)
    throw new ConnectorError(
      "checkpoint",
      `checkpoint was issued by connector version ${String(o.connectorVersion)}, not ${connectorVersion}`,
    );
  if (o.page !== null && (typeof o.page !== "string" || o.page.length === 0))
    throw new ConnectorError("checkpoint", "checkpoint page must be a non-empty string or null");
  if (o.since !== null && (typeof o.since !== "string" || !ISO_INSTANT.test(o.since)))
    throw new ConnectorError("checkpoint", "checkpoint since must be an ISO 8601 UTC instant or null");
  if (typeof o.emitted !== "number" || !Number.isSafeInteger(o.emitted) || o.emitted < 0)
    throw new ConnectorError("checkpoint", "checkpoint emitted must be a non-negative integer");
  return {
    connectorVersion,
    page: o.page as PageToken | null,
    since: o.since as string | null,
    emitted: o.emitted,
  };
}

// ───────────── Capabilities, health, connector ─────────────

export interface ConnectorCapabilities {
  /** source.id this connector serves (sourceSlug of the registry name). */
  sourceId: string;
  /** Bumped whenever mapping or checkpoint semantics change (AX-038.03 versioning). */
  connectorVersion: string;
  recordKinds: readonly RecordKind[];
  listModes: readonly ("scoped" | "incremental")[];
  /** Source-policy operation each method needs; the job layer checks it before calling. */
  operations: { list: RightsAction; fetch: RightsAction; retrieveContent: RightsAction | null };
  /** Whether the source policy permits storing raw payloads (AX-038.02). */
  rawPayload: "retain" | "hash_only";
}

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  checkedAt: Date;
  latencyMs: number | null;
  detail: string;
}

export interface Connector<Scope> {
  readonly capabilities: ConnectorCapabilities;
  /** One page of record refs within `scope`, resuming after `from`. */
  list(scope: Scope, from: Checkpoint | null): Promise<ListPage>;
  fetch(ref: RecordRef): Promise<FetchResult>;
  /** Pure and synchronous: no I/O, same input gives the same output. */
  map(payload: SourcePayload): MapResult;
  /** Never throws; reports the source as ok, degraded or down. */
  health(): Promise<HealthReport>;
}

// ───────────── Helpers for connector implementations ─────────────

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const WKDAY = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)";
const WEEKDAY = "(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = `(${MONTHS.join("|")})`;
const TIME = "(\\d{2}):(\\d{2}):(\\d{2})";
/** RFC 9110 §5.6.7 HTTP-date: IMF-fixdate, then the obsolete RFC 850 and asctime forms. */
const HTTP_DATES: Array<{ re: RegExp; order: [day: number, month: number, year: number, h: number] }> = [
  { re: new RegExp(`^${WKDAY}, (\\d{2}) ${MONTH} (\\d{4}) ${TIME} GMT$`), order: [1, 2, 3, 4] },
  { re: new RegExp(`^${WEEKDAY}, (\\d{2})-${MONTH}-(\\d{2}) ${TIME} GMT$`), order: [1, 2, 3, 4] },
  { re: new RegExp(`^${WKDAY} ${MONTH} ( \\d|\\d{2}) ${TIME} (\\d{4})$`), order: [2, 1, 6, 3] },
];

function parseHttpDate(text: string): number | null {
  for (const { re, order } of HTTP_DATES) {
    const m = re.exec(text);
    if (!m) continue;
    const [d, mo, y, h] = order;
    let year = Number(m[y]);
    // RFC 850 two-digit years (RFC 9110: interpret as within 50 years of now; this is enough here).
    if (year < 100) year += year < 70 ? 2000 : 1900;
    const t = Date.UTC(
      year,
      MONTHS.indexOf(m[mo] as string),
      Number(m[d]),
      Number(m[h]),
      Number(m[h + 1]),
      Number(m[h + 2]),
    );
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/**
 * Retry-After (RFC 9110 §10.2.3): delay-seconds or an HTTP-date, as seconds from `now` (never
 * negative). Anything else is null, so a malformed header falls back to backoff, never to an
 * immediate retry.
 */
export function parseRetryAfter(value: string | null, now: Date = new Date()): number | null {
  if (value === null) return null;
  const t = value.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const at = parseHttpDate(t);
  if (at === null) return null;
  return Math.max(0, (at - now.getTime()) / 1000);
}

function retryAfterSeconds(header: string | null, now: Date): number | null {
  const s = parseRetryAfter(header, now);
  return s === null ? null : Math.ceil(s);
}

/** Throws the ConnectorError a non-success status implies (429, 5xx, other). */
export function raiseForStatus(res: TransportResponse): never {
  if (res.status === 429)
    throw new ConnectorError(
      "rate_limited",
      `429 from ${res.url}`,
      retryAfterSeconds(res.retryAfter, res.retrievedAt),
    );
  if (res.status >= 500) throw new ConnectorError("transient", `${res.status} from ${res.url}`);
  throw new ConnectorError("unexpected_status", `${res.status} from ${res.url}`);
}

export type JsonDecode = { ok: true; value: unknown } | { ok: false; detail: string };

/**
 * The path of the first string (value or key) PostgreSQL cannot store as text or jsonb: one with
 * U+0000, or with an unpaired UTF-16 surrogate (a JSON "\ud800" escape); null when all are storable.
 */
export function unstorableText(value: unknown, path = "$"): string | null {
  const bad = (s: string) => s.includes("\u0000") || !s.isWellFormed();
  // Iterative, depth first in document order: no recursion, so nesting depth cannot exhaust the stack.
  const stack: Array<[unknown, string]> = [[value, path]];
  while (stack.length > 0) {
    const [v, p] = stack.pop() as [unknown, string];
    if (typeof v === "string") {
      if (bad(v)) return p;
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], `${p}[${i}]`]);
    } else if (v && typeof v === "object") {
      const entries = Object.entries(v);
      for (const [k] of entries) if (bad(k)) return `${p} key ${JSON.stringify(k)}`;
      for (let i = entries.length - 1; i >= 0; i--) {
        const [k, x] = entries[i] as [string, unknown];
        stack.push([x, `${p}.${k}`]);
      }
    }
  }
  return null;
}

/** Deepest nesting a decoded body may have. Deeper bodies are malformed, so recursive consumers
 * (canonical JSON, mapping, jsonb storage) stay bounded. Open Library records nest about 4 deep. */
export const MAX_JSON_DEPTH = 64;

/** True when arrays and objects in `value` nest deeper than `max` levels (iterative). */
export function nestedDeeperThan(value: unknown, max: number): boolean {
  const stack: Array<[unknown, number]> = [[value, 0]];
  while (stack.length > 0) {
    const [v, d] = stack.pop() as [unknown, number];
    if (v === null || typeof v !== "object") continue;
    if (d + 1 > max) return true;
    for (const x of Array.isArray(v) ? v : Object.values(v)) stack.push([x, d + 1]);
  }
  return false;
}

/**
 * Strict UTF-8 + JSON decode; never throws. A body nested deeper than MAX_JSON_DEPTH is
 * malformed. Unless `storable` is false, a body with text that PostgreSQL cannot store
 * (unstorableText) is malformed too: it is quarantined by its raw hash rather than failing at insert.
 */
export function decodeJson(body: Uint8Array, options: { storable?: boolean } = {}): JsonDecode {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return { ok: false, detail: "body is not valid UTF-8" };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { ok: false, detail: `invalid JSON: ${(e as Error).message}` };
  }
  if (nestedDeeperThan(value, MAX_JSON_DEPTH))
    return { ok: false, detail: `JSON nested deeper than ${MAX_JSON_DEPTH} levels` };
  if (options.storable !== false) {
    const at = unstorableText(value);
    if (at) return { ok: false, detail: `${at} contains U+0000 or an unpaired surrogate` };
  }
  return { ok: true, value };
}

/**
 * Structural checks every draft must pass before the harvest writes it.
 * Returns human-readable violations (empty = acceptable).
 */
export function draftViolations(draft: CanonicalDraft): string[] {
  const v: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === "string") {
      if (value.trim().length === 0) v.push(`${path} is an empty string (use null or omit)`);
    } else if (Array.isArray(value)) {
      for (const [i, x] of value.entries()) walk(x, `${path}[${i}]`);
    } else if (value && typeof value === "object" && !(value instanceof Date)) {
      for (const [k, x] of Object.entries(value)) {
        // HistoricalDate.sourceText is the source's statement and is checked by the date parser.
        if (k !== "sourceText") walk(x, path ? `${path}.${k}` : k);
      }
    }
  };
  walk(draft, "");
  for (const id of draft.identifiers) {
    const scope = IDENTIFIER_SCOPES[id.type];
    if (scope === undefined) {
      v.push(`unknown identifier type ${id.type}`);
      continue;
    }
    if (scope !== "any" && scope !== draft.kind)
      v.push(`identifier ${id.type} belongs on ${scope}, not ${draft.kind}`);
    try {
      if (normalizeIdentifier(id.type, id.value) !== id.value)
        v.push(`identifier ${id.type} ${id.value} is not normalised`);
    } catch (e) {
      v.push((e as Error).message);
    }
  }
  const seen = new Set<string>();
  for (const id of draft.identifiers) {
    const key = `${id.type}:${id.value}`;
    if (seen.has(key)) v.push(`duplicate identifier ${key}`);
    seen.add(key);
  }
  return v;
}

/** Static checks on declared capabilities. */
export function capabilityViolations(c: ConnectorCapabilities): string[] {
  const v: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.sourceId)) v.push(`sourceId "${c.sourceId}" is not a source slug`);
  if (!/^\d+\.\d+\.\d+$/.test(c.connectorVersion))
    v.push(`connectorVersion "${c.connectorVersion}" is not x.y.z`);
  if (c.recordKinds.length === 0) v.push("recordKinds is empty");
  for (const k of c.recordKinds) if (!RECORD_KINDS.includes(k)) v.push(`unknown record kind ${k}`);
  if (c.listModes.length === 0) v.push("listModes is empty");
  const actions: readonly string[] = RIGHTS_ACTIONS;
  for (const [op, action] of Object.entries(c.operations))
    if (action !== null && !actions.includes(action))
      v.push(`operations.${op} uses unknown action ${action}`);
  if (c.operations.list !== "discover") v.push("listing must require only the discover operation");
  if (c.operations.fetch !== "discover" && c.operations.fetch !== "index_metadata")
    v.push("metadata fetch must require discover or index_metadata");
  if (c.operations.retrieveContent !== null && c.operations.retrieveContent !== "acquire")
    v.push("content retrieval must require the acquire operation");
  return v;
}
