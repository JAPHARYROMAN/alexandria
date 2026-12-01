// SYNTHETIC reference connector for the M02-T02 contract suite. It speaks an
// invented JSON API ("https://catalogue.example") that no real source serves.
// It exists to show the suite passes a correct connector and fails each
// deliberately broken variant (MUTANTS). It is not an Open Library connector.
import { parseHistoricalDate } from "../../../src/catalogue/historical-date.ts";
import { normalizeIdentifier } from "../../../src/catalogue/identifiers.ts";
import {
  type Checkpoint,
  type Connector,
  type ConnectorCapabilities,
  ConnectorError,
  decodeJson,
  type FetchResult,
  type HealthReport,
  type IdentifierDraft,
  type ListPage,
  type MappingIssue,
  type MapResult,
  pageToken,
  type RecordRef,
  raiseForStatus,
  type SourcePayload,
  type SourceTransport,
  sha256Hex,
  type TransportResponse,
  type WorkDraft,
} from "../../../src/discovery/connector.ts";
import type { ContractHarness } from "../../../src/discovery/connector-contract.ts";
import type { FixtureTransport } from "../../../src/discovery/fixture-transport.ts";

export const BASE = "https://catalogue.example";
export const PAGE_SIZE = 3;

/** Each mutant breaks exactly one contract property. */
export const MUTANTS = {
  drop_unknown_fields: "schema_drift",
  default_language: "missing_fields",
  empty_string_subtitle: "missing_fields",
  tombstone_as_ok: "deleted_record",
  skip_after_page: "pagination_boundary",
  stop_after_full_page: "pagination_boundary",
  wrong_emitted_count: "checkpoint_resume",
  accept_any_checkpoint_version: "checkpoint_resume",
  throw_on_bad_json: "malformed_payload",
  hash_reserialized_json: "fetch_identity",
  nondeterministic_map: "map_pure",
  server_error_is_permanent: "error_classes",
  health_throws: "health",
  isbn_on_work: "draft_wellformed",
  bad_capabilities: "capabilities",
  // Added after the M02-end review found both passing every check.
  raw_error_on_network_failure: "error_classes",
  health_ok_on_4xx: "health",
} as const;
export type Mutant = keyof typeof MUTANTS;

export interface ReferenceScope {
  shelf: string;
}

const CONSUMED = new Set([
  "key",
  "type",
  "title",
  "subtitle",
  "language",
  "created",
  "authors",
  "subjects",
  "wikidata",
]);
let mapCounter = 0;

export class ReferenceConnector implements Connector<ReferenceScope> {
  readonly capabilities: ConnectorCapabilities;
  readonly #t: SourceTransport;
  readonly #mutant: Mutant | null;

  constructor(transport: SourceTransport, mutant: Mutant | null = null) {
    this.#t = transport;
    this.#mutant = mutant;
    this.capabilities = {
      sourceId: "reference-catalogue",
      connectorVersion: "1.0.0",
      recordKinds: ["work"],
      listModes: ["scoped"],
      operations: {
        list: "discover",
        fetch: mutant === "bad_capabilities" ? "redistribute" : "index_metadata",
        retrieveContent: null,
      },
      rawPayload: "retain",
    };
  }

  static ref(id: string): RecordRef {
    return { kind: "work", externalId: id, url: `${BASE}/works/${id}` };
  }

  async list(scope: ReferenceScope, from: Checkpoint | null): Promise<ListPage> {
    const version = this.capabilities.connectorVersion;
    if (from && from.connectorVersion !== version && this.#mutant !== "accept_any_checkpoint_version")
      throw new ConnectorError("checkpoint", `checkpoint from connector ${from.connectorVersion}`);
    const offset = from?.page ? Number(from.page) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new ConnectorError("checkpoint", "bad page token");
    const res = await this.#t.get(
      `${BASE}/shelves/${encodeURIComponent(scope.shelf)}?offset=${offset}&limit=${PAGE_SIZE}`,
    );
    if (res.status !== 200) raiseForStatus(res);
    const decoded = decodeJson(res.body);
    const items = decoded.ok ? (decoded.value as { items?: unknown }).items : undefined;
    if (!Array.isArray(items) || !items.every((x) => typeof x === "string"))
      throw new ConnectorError("unexpected_status", "listing page is not {items: string[]}");
    const refs = (items as string[]).map((id) => ReferenceConnector.ref(id));
    const emitted = (from?.emitted ?? 0) + (this.#mutant === "wrong_emitted_count" ? 0 : refs.length);
    const short =
      this.#mutant === "stop_after_full_page" ? refs.length <= PAGE_SIZE : refs.length < PAGE_SIZE;
    if (short) return { refs, next: null };
    const nextOffset = offset + refs.length + (this.#mutant === "skip_after_page" ? 1 : 0);
    return {
      refs,
      next: { connectorVersion: version, page: pageToken(String(nextOffset)), since: null, emitted },
    };
  }

  async fetch(ref: RecordRef): Promise<FetchResult> {
    let res: TransportResponse;
    try {
      res = await this.#t.get(`${BASE}/api/works/${encodeURIComponent(ref.externalId)}.json`);
    } catch (e) {
      if (this.#mutant === "raw_error_on_network_failure")
        throw new Error(`network: ${(e as Error).message}`);
      throw e;
    }
    const observedAt = res.retrievedAt;
    if (res.status === 404 || res.status === 410)
      return {
        status: "deleted",
        ref,
        observedAt,
        reason: `HTTP ${res.status}`,
        redirectTo: null,
        rawSha256: null,
      };
    if (res.status >= 500 && this.#mutant === "server_error_is_permanent")
      throw new ConnectorError("unexpected_status", String(res.status));
    if (res.status !== 200) raiseForStatus(res);
    let rawSha256 = sha256Hex(res.body);
    let body: unknown;
    if (this.#mutant === "throw_on_bad_json") {
      body = JSON.parse(new TextDecoder().decode(res.body));
    } else {
      const decoded = decodeJson(res.body);
      if (!decoded.ok) return { status: "malformed", ref, observedAt, rawSha256, detail: decoded.detail };
      body = decoded.value;
    }
    if (this.#mutant === "hash_reserialized_json")
      rawSha256 = sha256Hex(new TextEncoder().encode(JSON.stringify(body)));
    if (typeof body !== "object" || body === null || Array.isArray(body))
      return { status: "malformed", ref, observedAt, rawSha256, detail: "body is not a JSON object" };
    const o = body as Record<string, unknown>;
    if (o.type === "deleted" && this.#mutant !== "tombstone_as_ok")
      return { status: "deleted", ref, observedAt, reason: "source tombstone", redirectTo: null, rawSha256 };
    if (o.type === "redirect" && typeof o.location === "string")
      return {
        status: "deleted",
        ref,
        observedAt,
        reason: "source redirect",
        redirectTo: ReferenceConnector.ref(o.location),
        rawSha256,
      };
    const payload: SourcePayload = {
      ref,
      fetchedFrom: res.url,
      observedAt,
      rawSha256,
      byteLength: res.body.byteLength,
      body,
    };
    return { status: "ok", payload };
  }

  map(payload: SourcePayload): MapResult {
    const { ref } = payload;
    const o = payload.body as Record<string, unknown>;
    const issues: MappingIssue[] = [];
    if (o.key !== ref.externalId)
      return {
        status: "rejected",
        ref,
        reason: "malformed",
        issues: [{ code: "invalid_value", field: "key" }],
      };
    if (typeof o.title !== "string" || o.title.trim() === "")
      return {
        status: "rejected",
        ref,
        reason: o.title === undefined ? "missing_required" : "malformed",
        issues: [{ code: o.title === undefined ? "missing_field" : "invalid_value", field: "title" }],
      };
    const optionalString = (field: string): string | null => {
      const v = o[field];
      if (v === undefined || v === null) {
        issues.push({ code: "missing_field", field });
        return null;
      }
      if (typeof v !== "string" || v.trim() === "") {
        issues.push({ code: "invalid_value", field });
        return null;
      }
      return v.trim();
    };
    const optionalList = (field: string): string[] => {
      const v = o[field];
      if (v === undefined) {
        issues.push({ code: "missing_field", field });
        return [];
      }
      if (!Array.isArray(v)) {
        issues.push({ code: "invalid_value", field });
        return [];
      }
      return v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
    };
    let subtitle = optionalString("subtitle");
    if (subtitle === null && this.#mutant === "empty_string_subtitle") subtitle = "";
    let language = optionalString("language");
    if (language === null && this.#mutant === "default_language") {
      language = "en";
      issues.pop();
    }
    const createdText = optionalString("created");
    let created = null;
    if (createdText !== null) {
      try {
        created = parseHistoricalDate(createdText);
      } catch (e) {
        issues.push({ code: "unparsed_date", field: "created", detail: (e as Error).message });
      }
    }
    const identifiers: IdentifierDraft[] = [];
    const wikidata = optionalString("wikidata");
    if (wikidata !== null) {
      try {
        identifiers.push({ type: "wikidata", value: normalizeIdentifier("wikidata", wikidata) });
      } catch (e) {
        issues.push({ code: "invalid_identifier", field: "wikidata", detail: (e as Error).message });
      }
    }
    if (this.#mutant === "isbn_on_work") identifiers.push({ type: "isbn13", value: "9780306406157" });
    const subjects = optionalList("subjects");
    if (this.#mutant === "nondeterministic_map") subjects.push(`run-${mapCounter++}`);
    const draft: WorkDraft = {
      kind: "work",
      title: o.title.trim(),
      subtitle,
      originalLanguage: language,
      created,
      creators: optionalList("authors").map((id) => ({
        ref: { kind: "agent", externalId: id },
        role: "author",
      })),
      identifiers,
      subjects,
    };
    const unmapped: Record<string, unknown> = {};
    if (this.#mutant !== "drop_unknown_fields")
      for (const [k, v] of Object.entries(o)) if (!CONSUMED.has(k)) unmapped[k] = v;
    return { status: "mapped", ref, draft, unmapped, issues };
  }

  async health(): Promise<HealthReport> {
    const checkedAt = new Date();
    const started = performance.now();
    const probe = async (): Promise<HealthReport> => {
      const res = await this.#t.get(`${BASE}/status`);
      const latencyMs = Math.round(performance.now() - started);
      if (res.status === 200 || (this.#mutant === "health_ok_on_4xx" && res.status < 500))
        return { status: "ok", checkedAt, latencyMs, detail: `status endpoint ${res.status}` };
      return {
        status: res.status >= 500 ? "down" : "degraded",
        checkedAt,
        latencyMs,
        detail: `status endpoint ${res.status}`,
      };
    };
    if (this.#mutant === "health_throws") return probe();
    try {
      return await probe();
    } catch (e) {
      return { status: "down", checkedAt, latencyMs: null, detail: `unreachable: ${(e as Error).message}` };
    }
  }
}

function completeRecord(id: string): Record<string, unknown> {
  return {
    key: id,
    type: "work",
    title: "Philosophiae Naturalis Principia Mathematica",
    subtitle: "Synthetic fixture",
    language: "lat",
    created: "1687",
    authors: ["A1"],
    subjects: ["Mechanics"],
    wikidata: "Q207267",
  };
}

const RECORD_URL = (id: string) => `${BASE}/api/works/${encodeURIComponent(id)}.json`;

/** Serves JSON the way real servers do: formatted bytes, not a canonical serialization. */
function serveJson(t: FixtureTransport, url: string, value: unknown): void {
  t.set(url, { body: JSON.stringify(value, null, 2), contentType: "application/json" });
}

export function referenceHarness(mutant: Mutant | null = null): ContractHarness<ReferenceScope> {
  return {
    connect: (t: FixtureTransport) => new ReferenceConnector(t, mutant),
    scope: { shelf: "physics" },
    pageSize: PAGE_SIZE,
    seedListing(t, total) {
      const ids = Array.from({ length: total }, (_, i) => `W${i + 1}`);
      // The server answers any offset, as a real offset API does (empty past the end).
      for (let offset = 0; offset <= total + PAGE_SIZE + 1; offset++)
        t.json(`${BASE}/shelves/physics?offset=${offset}&limit=${PAGE_SIZE}`, {
          items: ids.slice(offset, offset + PAGE_SIZE),
        });
      return ids.map((id) => ReferenceConnector.ref(id));
    },
    seedRecord(t, extra) {
      const body = completeRecord("W1");
      if (extra) body[extra.name] = extra.value;
      serveJson(t, RECORD_URL("W1"), body);
      return ReferenceConnector.ref("W1");
    },
    seedSparseRecord(t) {
      serveJson(t, RECORD_URL("W2"), { key: "W2", type: "work", title: "Untitled sparse record" });
      return {
        ref: ReferenceConnector.ref("W2"),
        omitted: [
          { field: "subtitle", draftPath: "subtitle" },
          { field: "language", draftPath: "originalLanguage" },
          { field: "created", draftPath: "created" },
          { field: "authors", draftPath: "creators" },
          { field: "subjects", draftPath: "subjects" },
          { field: "wikidata", draftPath: "identifiers" },
        ],
      };
    },
    deletedForms: ["http_404", "http_410", "tombstone", "redirect"],
    seedDeleted(t, form) {
      const url = RECORD_URL("W3");
      if (form === "http_404") t.set(url, { status: 404, body: "gone" });
      else if (form === "http_410") t.set(url, { status: 410, body: "gone" });
      else if (form === "tombstone") t.json(url, { key: "W3", type: "deleted" });
      else t.json(url, { key: "W3", type: "redirect", location: "W9" });
      return {
        ref: ReferenceConnector.ref("W3"),
        redirectTo: form === "redirect" ? ReferenceConnector.ref("W9") : null,
      };
    },
    malformedForms: [
      "invalid_json",
      "invalid_utf8",
      "not_an_object",
      "title_not_string",
      "key_mismatch",
      "empty_body",
    ],
    seedMalformed(t, form) {
      const url = RECORD_URL("W4");
      if (form === "invalid_json")
        t.set(url, { body: '{"key": "W4", "title": ', contentType: "application/json" });
      else if (form === "invalid_utf8") t.set(url, { body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]) });
      else if (form === "not_an_object") t.json(url, ["W4"]);
      else if (form === "title_not_string") t.json(url, { key: "W4", type: "work", title: 42 });
      else if (form === "key_mismatch") t.json(url, { key: "W5", type: "work", title: "Other" });
      else t.set(url, { body: "" });
      return ReferenceConnector.ref("W4");
    },
    seedHealthy(t) {
      t.json(`${BASE}/status`, { ok: true });
    },
  };
}
