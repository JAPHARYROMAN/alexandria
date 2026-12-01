// Open Library connector (M02-T04; AX-038.02, AX-035.02).
//
// Implements the M02-T02 contract against the founder-approved envelope
// (operations/policy-reviews/open-library-2026-12-01.md §4):
//   - listing: /subjects/{s}.json (works) and /works/{id}/editions.json (editions),
//     paged by limit/offset;
//   - records: /works/{id}.json, /books/{id}.json, /authors/{id}.json.
// Every URL is checked against the endpoint allowlist before the transport sees it.
// Rate limits, host allowlist and SSRF checks belong to the transport (M02-T03).

import { canonicalJson } from "../../../platform/audit.ts";
import {
  type Checkpoint,
  type Connector,
  type ConnectorCapabilities,
  ConnectorError,
  decodeJson,
  type FetchResult,
  type HealthReport,
  type ListPage,
  type MapResult,
  pageToken,
  type RecordKind,
  type RecordRef,
  raiseForStatus,
  type SourcePayload,
  type SourceTransport,
  sha256Hex,
  type TransportResponse,
  unstorableText,
} from "../../connector.ts";
import { isPermittedOpenLibraryUrl, OL_ORIGIN } from "./endpoints.ts";
import { KEY_PREFIX, mapOpenLibrary, minimiseAuthor, OLID, olidFromKey, olRef, typeKey } from "./mapper.ts";

/** Works under a subject, or the editions of one work. */
export type OpenLibraryScope = { subject: string } | { editionsOf: string };

export interface OpenLibraryConnectorOptions {
  /** Listing page size (limit), 1..100. Default 50. */
  pageSize?: number;
  /** Record fetched by health(). Default: the Principia work. */
  healthUrl?: string;
}

export const OL_CONNECTOR_VERSION = "1.0.0";
export const OL_DEFAULT_PAGE_SIZE = 50;
const DEFAULT_HEALTH_URL = `${OL_ORIGIN}/works/OL104736W.json`;
const SUBJECT = /^[a-z0-9_]+$/;

/** Listing URL for `scope` at `offset`. Exported so fixtures are keyed exactly as requested. */
export function listingUrl(scope: OpenLibraryScope, offset: number, limit: number): string {
  if ("subject" in scope) {
    if (!SUBJECT.test(scope.subject)) throw new ConnectorError("policy", `invalid subject ${scope.subject}`);
    return `${OL_ORIGIN}/subjects/${scope.subject}.json?limit=${limit}&offset=${offset}`;
  }
  if (!OLID.work.test(scope.editionsOf))
    throw new ConnectorError("policy", `invalid work id ${scope.editionsOf}`);
  return `${OL_ORIGIN}/works/${scope.editionsOf}/editions.json?limit=${limit}&offset=${offset}`;
}

/** JSON record URL for a ref. */
export function recordUrl(ref: RecordRef): string {
  if (!OLID[ref.kind]?.test(ref.externalId))
    throw new ConnectorError("policy", `${ref.externalId} is not an Open Library ${ref.kind} id`);
  return `${OL_ORIGIN}${KEY_PREFIX[ref.kind]}${ref.externalId}.json`;
}

/** The record a JSON record URL names, if it is one of the approved record endpoints. */
function refFromRecordUrl(url: string): RecordRef | null {
  if (!isPermittedOpenLibraryUrl(url)) return null;
  const path = new URL(url).pathname;
  for (const kind of Object.keys(KEY_PREFIX) as RecordKind[]) {
    if (!path.startsWith(KEY_PREFIX[kind]) || !path.endsWith(".json")) continue;
    const id = olidFromKey(kind, path.slice(0, -".json".length));
    if (id !== null) return olRef(kind, id);
  }
  return null;
}

export class OpenLibraryConnector implements Connector<OpenLibraryScope> {
  readonly capabilities: ConnectorCapabilities = {
    sourceId: "open-library",
    connectorVersion: OL_CONNECTOR_VERSION,
    recordKinds: ["work", "edition", "agent"],
    listModes: ["scoped"],
    operations: { list: "discover", fetch: "index_metadata", retrieveContent: null },
    // Policy review §4: every response is stored as a raw source_record (author records minimised, §3.2).
    rawPayload: "retain",
  };
  readonly #t: SourceTransport;
  readonly #pageSize: number;
  readonly #healthUrl: string;

  constructor(transport: SourceTransport, options: OpenLibraryConnectorOptions = {}) {
    const size = options.pageSize ?? OL_DEFAULT_PAGE_SIZE;
    if (!Number.isSafeInteger(size) || size < 1 || size > 100) throw new Error("pageSize must be 1..100");
    this.#t = transport;
    this.#pageSize = size;
    this.#healthUrl = options.healthUrl ?? DEFAULT_HEALTH_URL;
  }

  /** Every request goes through here: nothing outside the approved endpoints is sent. */
  #get(url: string): Promise<TransportResponse> {
    if (!isPermittedOpenLibraryUrl(url))
      return Promise.reject(new ConnectorError("policy", `not an approved Open Library endpoint: ${url}`));
    return this.#t.get(url, { permit: isPermittedOpenLibraryUrl });
  }

  async list(scope: OpenLibraryScope, from: Checkpoint | null): Promise<ListPage> {
    const version = this.capabilities.connectorVersion;
    if (from && from.connectorVersion !== version)
      throw new ConnectorError("checkpoint", `checkpoint from connector version ${from.connectorVersion}`);
    const token = from?.page ?? null;
    if (token !== null && !/^(0|[1-9]\d{0,8})$/.test(token))
      throw new ConnectorError("checkpoint", `page token ${token} is not an offset`);
    const offset = token === null ? 0 : Number(token);
    const limit = this.#pageSize;
    const url = listingUrl(scope, offset, limit);
    const res = await this.#get(url);
    if (res.url !== url)
      throw new ConnectorError("unexpected_status", `listing ${url} redirected to ${res.url}`);
    if (res.status !== 200) raiseForStatus(res);
    // Storability is judged per carried record below, not for the whole page.
    const decoded = decodeJson(res.body, { storable: false });
    const field = "subject" in scope ? "works" : "entries";
    const kind: RecordKind = "subject" in scope ? "work" : "edition";
    const items = decoded.ok ? (decoded.value as Record<string, unknown> | null)?.[field] : undefined;
    if (!decoded.ok) throw new ConnectorError("unexpected_status", `listing ${url}: ${decoded.detail}`);
    if (!Array.isArray(items))
      throw new ConnectorError("unexpected_status", `listing ${url} has no ${field} array`);
    if (items.length > limit)
      throw new ConnectorError(
        "unexpected_status",
        `listing ${url} returned ${items.length} > limit ${limit}`,
      );
    const refs: RecordRef[] = [];
    for (const [i, item] of items.entries()) {
      const id = olidFromKey(kind, (item as { key?: unknown } | null)?.key);
      if (id === null)
        throw new ConnectorError("unexpected_status", `listing ${url} entry ${i} has no valid key`);
      refs.push(olRef(kind, id));
    }
    // An editions page carries each edition's full record (identical to /books/{id}.json in recorded
    // data), so the harvest need not fetch them one by one. Subject pages carry only summaries.
    // A carried record with text PostgreSQL cannot store is not carried (null): the harvest fetches it,
    // and the fetch reports it malformed, so it is quarantined by its raw hash.
    const payloads: Array<SourcePayload | null> | undefined =
      kind === "edition"
        ? items.map((item, i) => {
            if (unstorableText(item) !== null) return null;
            const canonical = new TextEncoder().encode(canonicalJson(item));
            return {
              ref: refs[i] as RecordRef,
              fetchedFrom: res.url,
              observedAt: res.retrievedAt,
              rawSha256: sha256Hex(canonical),
              byteLength: canonical.byteLength,
              body: item,
              container: { url: res.url, sha256: sha256Hex(res.body) },
            };
          })
        : undefined;
    const emitted = (from?.emitted ?? 0) + refs.length;
    // A short page ends the listing (an empty page past the end included).
    if (items.length < limit) return { refs, ...(payloads ? { payloads } : {}), next: null };
    return {
      refs,
      ...(payloads ? { payloads } : {}),
      next: {
        connectorVersion: version,
        page: pageToken(String(offset + items.length)),
        since: null,
        emitted,
      },
    };
  }

  async fetch(ref: RecordRef): Promise<FetchResult> {
    const url = recordUrl(ref);
    const res = await this.#get(url);
    const observedAt = res.retrievedAt;
    if (res.url !== url) {
      // The transport followed an HTTP redirect (Open Library uses them, e.g. /isbn/ → /books/); every
      // hop was checked against the endpoint policy before it was requested. Where the redirect led is
      // judged before the final status: a 404 at the target says nothing about this record.
      const target = refFromRecordUrl(res.url);
      if (target === null || target.kind !== ref.kind)
        throw new ConnectorError(
          "policy",
          `${url} redirected outside the approved record endpoints: ${res.url}`,
        );
      // A move is recorded only on a definite answer from the target (200, or 404/410: moved, and
      // the target is gone too). A 429, 5xx or anything else says nothing yet: it is raised, so a
      // transient failure at the target is retried later rather than recorded as a move.
      if (target.externalId !== ref.externalId && ![200, 404, 410].includes(res.status)) raiseForStatus(res);
      if (target.externalId !== ref.externalId)
        return {
          status: "deleted",
          ref,
          observedAt,
          reason: `HTTP redirect to ${res.url} (which answered ${res.status})`,
          redirectTo: target,
          rawSha256: res.status === 200 ? sha256Hex(res.body) : null,
        };
    }
    if (res.status === 404 || res.status === 410)
      return {
        status: "deleted",
        ref,
        observedAt,
        reason: `HTTP ${res.status}`,
        redirectTo: null,
        rawSha256: null,
      };
    if (res.status !== 200) raiseForStatus(res);
    const rawSha256 = sha256Hex(res.body);
    // An author record is judged storable after minimisation: text in fields that are never stored
    // (biography, photos, links) does not quarantine the author.
    const decoded = decodeJson(res.body, { storable: ref.kind !== "agent" });
    if (!decoded.ok) return { status: "malformed", ref, observedAt, rawSha256, detail: decoded.detail };
    const body = decoded.value;
    if (typeof body !== "object" || body === null || Array.isArray(body))
      return { status: "malformed", ref, observedAt, rawSha256, detail: "body is not a JSON object" };
    const o = body as Record<string, unknown>;
    // Open Library's data model marks removed and merged records in the body (forms not yet seen live).
    const type = typeKey(o);
    if (type === "/type/delete")
      return {
        status: "deleted",
        ref,
        observedAt,
        reason: "source tombstone (/type/delete)",
        redirectTo: null,
        rawSha256,
      };
    if (type === "/type/redirect") {
      const id = olidFromKey(ref.kind, o.location);
      if (id === null)
        return {
          status: "malformed",
          ref,
          observedAt,
          rawSha256,
          detail: "redirect without a valid location",
        };
      return {
        status: "deleted",
        ref,
        observedAt,
        reason: `source redirect (/type/redirect) to ${String(o.location)}`,
        redirectTo: olRef(ref.kind, id),
        rawSha256,
      };
    }
    const stored = ref.kind === "agent" ? minimiseAuthor(o) : o;
    const unstorable = ref.kind === "agent" ? unstorableText(stored) : null;
    if (unstorable)
      return {
        status: "malformed",
        ref,
        observedAt,
        rawSha256,
        detail: `${unstorable} contains U+0000 or an unpaired surrogate`,
      };
    const payload: SourcePayload = {
      ref,
      fetchedFrom: res.url,
      observedAt,
      rawSha256,
      byteLength: res.body.byteLength,
      body: stored,
    };
    return { status: "ok", payload };
  }

  map(payload: SourcePayload): MapResult {
    return mapOpenLibrary(payload);
  }

  async health(): Promise<HealthReport> {
    const checkedAt = new Date();
    const started = performance.now();
    try {
      const res = await this.#get(this.#healthUrl);
      const latencyMs = Math.round(performance.now() - started);
      if (res.status !== 200)
        return {
          status: res.status >= 500 ? "down" : "degraded",
          checkedAt,
          latencyMs,
          detail: `${this.#healthUrl} answered ${res.status}`,
        };
      const decoded = decodeJson(res.body);
      const key = decoded.ok ? (decoded.value as { key?: unknown } | null)?.key : undefined;
      if (typeof key !== "string")
        return {
          status: "degraded",
          checkedAt,
          latencyMs,
          detail: `${this.#healthUrl} answered 200 without a record`,
        };
      return { status: "ok", checkedAt, latencyMs, detail: `${this.#healthUrl} answered 200 (${key})` };
    } catch (e) {
      return { status: "down", checkedAt, latencyMs: null, detail: `unreachable: ${(e as Error).message}` };
    }
  }
}
