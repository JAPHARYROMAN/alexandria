// M03-T04 bounded federation by identifier (AX-042.02, AX-043.01; founder decision at M03 start:
// identifiers only, through the approved JSON record endpoints).
//
// When an identifier query finds nothing in the local catalogue, each approved source with an
// adapter is asked for that identifier, all within one time budget. Its answer is returned as
// external results (result_kind "external", held_locally false, with the source's own page link),
// never as a work of this library, and is cached as permitted metadata only (a fixed projection,
// ExternalRecord) until it expires. Every response says, source by source, whether the source was
// asked and what happened (`coverage`), and sets `partial_coverage` when any source could have
// answered but did not: it timed out, failed, is unavailable, or cannot be asked this kind of
// query (free text, filters, an identifier type it does not know). A failed or slow source never
// reads as "no results exist".

import { keyYear } from "../catalogue/historical-date.ts";
import { isbn10to13 } from "../catalogue/identifiers.ts";
import {
  ConnectorError,
  decodeJson,
  type EditionDraft,
  raiseForStatus,
  SendDeadlineError,
  type SourceTransport,
  sha256Hex,
  type TransportResponse,
  type WorkDraft,
} from "../discovery/connector.ts";
import { isPermittedOpenLibraryUrl, OL_ORIGIN } from "../discovery/connectors/open-library/endpoints.ts";
import { mapOpenLibrary, olidFromKey, olRef, typeKey } from "../discovery/connectors/open-library/mapper.ts";
import { transportForSource } from "../discovery/source-transport.ts";
import type { Sql } from "../platform/db.ts";
import {
  identifierHeld,
  LOCAL_ONLY_TAIL,
  type SearchExplanation,
  type SearchFilters,
  type SearchPage,
  type SearchRequest,
  search,
} from "./query.ts";

/** Time every source together gets to answer one query, from the moment federation starts. */
export const FEDERATION_BUDGET_MS = 2500;
/** How long a source's answer is reused: a record it has, and a record it said it does not have. */
export const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
export const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
/**
 * Lookups of one source that may be waiting at once (M03-end review A-M2). Each waits for the
 * source's one send slot (60 a minute for Open Library), so more could not be sent within a query's
 * budget anyway; a query beyond this is told the source was not asked, and that asking again may help.
 */
export const MAX_LOOKUPS_IN_FLIGHT = 4;

/**
 * The only metadata kept from a source's answer (cached and returned): bibliographic facts and the
 * link to the source's page. Descriptions, notes, subjects, covers, people's details and the raw
 * body are never kept.
 */
export interface ExternalRecord {
  record_kind: "work" | "edition";
  external_id: string;
  /** The source's own page for the record. */
  url: string;
  title: string;
  subtitle: string | null;
  /** The date as the source states it, and the years it spans when it could be read. */
  published: { text: string | null; earliest_year: number | null; latest_year: number | null };
  languages: string[];
  publishers: string[];
  /** "type:value", as in search_document.identifiers. */
  identifiers: string[];
  /** The source's ids of the works an edition belongs to. */
  works: string[];
}

export const EXTERNAL_RECORD_FIELDS: readonly (keyof ExternalRecord)[] = [
  "record_kind",
  "external_id",
  "url",
  "title",
  "subtitle",
  "published",
  "languages",
  "publishers",
  "identifiers",
  "works",
];

export interface ExternalResult extends ExternalRecord {
  /** A record at another source; this library does not hold it. */
  result_kind: "external";
  held_locally: false;
  source_id: string;
  source_name: string;
  match: { kind: "identifier"; identifier: string };
  /** When the source gave this answer. */
  retrieved_at: string;
  /** True when the answer came from the cache rather than a request made for this query. */
  from_cache: boolean;
}

export type CoverageStatus =
  | "queried" // asked for this query; it answered (with records or without)
  | "cached" // its earlier answer, still within its expiry, was used
  | "not_needed" // the local catalogue already matched, so it was not asked
  | "not_supported" // it cannot be asked this query (text, filters, an identifier type it lacks)
  | "timed_out" // no answer within the budget
  | "failed" // it was asked and the request failed
  | "unavailable"; // it may not or cannot be asked here (not approved, no contact configured)

export interface SourceCoverage {
  source_id: string;
  source_name: string;
  status: CoverageStatus;
  message: string;
  /**
   * Whether asking again may give an answer: the source answered too late (D-10), or could not be
   * asked for a reason that can pass (a network or server error, a request to slow down). A refusal
   * by policy, the daily budget or an answer that cannot be used would only repeat (M03-end review
   * B-L1). The web app offers "check again" only for these.
   */
  retryable: boolean;
  /** Records it returned (queried or cached). */
  found?: number;
  /** When its answer was given (queried or cached). */
  retrieved_at?: string;
}

export interface FederatedPage extends SearchPage {
  /** True when a source could hold results for this query but was not, or could not be, asked. */
  partial_coverage: boolean;
  coverage: SourceCoverage[];
  /** Records found at other sources; never merged into `results`, which are this library's works. */
  external_results: ExternalResult[];
}

export interface Lookup {
  /** Empty when the source answered that it has no such record. */
  records: ExternalRecord[];
  retrievedAt: Date;
}

export interface FederationAdapter {
  readonly sourceId: string;
  /** Bumped when the projection or lookup changes; older cache rows are then not served. */
  readonly version: string;
  /** What the source can be asked, for coverage messages ("ISBN and Open Library ids"). */
  readonly supports: string;
  /** Set when the adapter cannot run in this deployment (for example, no User-Agent contact). */
  readonly unavailable?: string | undefined;
  /** The one identifier ("type:value") of the query's forms to ask for, or null if none applies. */
  lookupKey(identifiers: readonly string[]): string | null;
  /** Asks the source. Throws ConnectorError on any failure; never retries. */
  lookup(key: string, budgetMs: number): Promise<Lookup>;
}

export interface FederationOptions {
  adapters: FederationAdapter[];
  budgetMs?: number;
  foundTtlMs?: number;
  notFoundTtlMs?: number;
  /** Clock for cache expiry; tests inject one. */
  now?: () => Date;
  /** Called when an answer could not be cached (the search still uses it). */
  onCacheError?: (e: unknown) => void;
}

interface SourceRow {
  id: string;
  name: string;
  status: string;
  permitted_operations: string[];
}

interface Answer {
  coverage: SourceCoverage;
  results: ExternalResult[];
}

const TIMED_OUT = Symbol("timed out");

export class Federation {
  readonly adapters: readonly FederationAdapter[];
  readonly budgetMs: number;
  readonly #db: Sql;
  readonly #foundTtlMs: number;
  readonly #notFoundTtlMs: number;
  readonly #now: () => Date;
  readonly #onCacheError: (e: unknown) => void;
  /** Lookups in progress, keyed by source and identifier, so concurrent queries share a request. */
  readonly #inflight = new Map<string, Promise<Lookup>>();

  constructor(db: Sql, options: FederationOptions) {
    const budget = options.budgetMs ?? FEDERATION_BUDGET_MS;
    if (!Number.isInteger(budget) || budget < 1 || budget > 30_000)
      throw new Error("budgetMs must be an integer from 1 to 30000");
    const ids = options.adapters.map((a) => a.sourceId);
    if (new Set(ids).size !== ids.length) throw new Error("one adapter per source");
    this.#db = db;
    this.adapters = [...options.adapters];
    this.budgetMs = budget;
    this.#foundTtlMs = options.foundTtlMs ?? FOUND_TTL_MS;
    this.#notFoundTtlMs = options.notFoundTtlMs ?? NOT_FOUND_TTL_MS;
    this.#now = options.now ?? (() => new Date());
    this.#onCacheError =
      options.onCacheError ??
      ((e) => console.error(JSON.stringify({ event: "federation.cache_error", error: String(e) })));
  }

  /** Waits for lookups still running after their search answered (each is cached when it ends). */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.#inflight.values()]);
  }

  /** Adds coverage and external results to a local search page. */
  async complete(page: SearchPage, req: SearchRequest): Promise<FederatedPage> {
    const deadline = performance.now() + this.budgetMs;
    const sources = await this.#sources();
    const ids = page.query.identifiers;
    const localMatch =
      page.total_matches > 0 || (page.explanation?.unfiltered_matches ?? 0) > 0 || Boolean(req.cursor);
    // An identifier this library holds but may not show is not looked up elsewhere, and no cached
    // answer for it is served (founder decision on re-audit N4).
    const held =
      page.query.interpreted_as === "identifier" &&
      !localMatch &&
      !hasFilters(req.filters) &&
      (await identifierHeld(this.#db, ids));
    const answers = await Promise.all(
      this.adapters.map((a): Promise<Answer> | Answer => {
        const src = sources.get(a.sourceId);
        const name = src?.name ?? a.sourceId;
        const say = (status: CoverageStatus, message: string): Answer => ({
          coverage: { source_id: a.sourceId, source_name: name, status, message, retryable: false },
          results: [],
        });
        if (page.query.interpreted_as === "text")
          return say(
            "not_supported",
            `${name} is asked only for identifiers (${a.supports}); it was not searched for this text.`,
          );
        if (localMatch)
          return say(
            "not_needed",
            `This library's catalogue matched the identifier, so ${name} was not asked.`,
          );
        if (hasFilters(req.filters))
          return say(
            "not_supported",
            `${name} was not asked because the filters cannot be applied to its records; search without filters to include it.`,
          );
        if (held)
          return say("unavailable", `${name} was not asked: this identifier cannot be looked up here.`);
        return this.#ask(a, src, ids, deadline);
      }),
    );
    const coverage = answers.map((x) => x.coverage);
    const partial = coverage.some((c) => !["queried", "cached", "not_needed"].includes(c.status));
    const asked = coverage.some((c) => c.status === "queried" || c.status === "cached");
    let explanation: SearchExplanation | null = page.explanation;
    if (explanation) {
      const tail = ["This library's catalogue was searched.", ...coverage.map((c) => c.message)].join(" ");
      explanation = {
        ...explanation,
        message: explanation.message.replace(LOCAL_ONLY_TAIL, tail),
        federation: partial ? "partial" : asked ? "queried" : "not_queried",
      };
    }
    return {
      ...page,
      explanation,
      partial_coverage: partial,
      coverage,
      external_results: answers.flatMap((x) => x.results),
    };
  }

  async #sources(): Promise<Map<string, SourceRow>> {
    const { rows } = await this.#db.query<SourceRow>(
      "select id, name, status, permitted_operations from source where id = any($1::text[])",
      [this.adapters.map((a) => a.sourceId)],
    );
    return new Map(rows.map((r) => [r.id, r]));
  }

  async #ask(
    a: FederationAdapter,
    src: SourceRow | undefined,
    ids: readonly string[],
    deadline: number,
  ): Promise<Answer> {
    const name = src?.name ?? a.sourceId;
    const base = { source_id: a.sourceId, source_name: name };
    const say = (status: CoverageStatus, message: string, retryable = false): Answer => ({
      coverage: { ...base, status, message, retryable },
      results: [],
    });
    if (!src) return say("unavailable", `${name} is not in the source registry, so it was not asked.`);
    if (src.status !== "approved") {
      // Withdrawal: a source that is no longer approved has nothing served from its cache.
      await this.#db.query("delete from federation_cache where source_id = $1", [a.sourceId]);
      return say("unavailable", `${name} is not an approved source (${src.status}), so it was not asked.`);
    }
    if (!src.permitted_operations.includes("discover"))
      return say("unavailable", `${name}'s approved policy does not permit discovery, so it was not asked.`);
    if (a.unavailable) return say("unavailable", `${name} cannot be asked here: ${a.unavailable}.`);
    const key = a.lookupKey(ids);
    if (key === null)
      return say(
        "not_supported",
        `${name} cannot be asked for ${ids.join(" or ")}; it is asked only for ${a.supports}.`,
      );
    const cacheable = src.permitted_operations.includes("index_metadata");
    // Not permitted to keep metadata: whatever an earlier policy allowed to be cached goes (A-M3).
    if (!cacheable) await this.#db.query("delete from federation_cache where source_id = $1", [a.sourceId]);

    if (cacheable) {
      const { rows } = await this.#db.query<{ records: ExternalRecord[]; retrieved_at: Date | string }>(
        `select records, retrieved_at from federation_cache
          where source_id = $1 and lookup = $2 and adapter_version = $3 and expires_at > $4`,
        [a.sourceId, key, a.version, this.#now()],
      );
      const hit = rows[0];
      if (hit) {
        const at = new Date(hit.retrieved_at);
        return answered(base, "cached", key, { records: hit.records, retrievedAt: at });
      }
    }

    const flight = `${a.sourceId} ${key}`;
    let p = this.#inflight.get(flight);
    if (!p && this.#inflightOf(a.sourceId) >= MAX_LOOKUPS_IN_FLIGHT)
      return say(
        "unavailable",
        `${name} was not asked: ${MAX_LOOKUPS_IN_FLIGHT} lookups are already waiting for it, so it may hold records for this identifier that are not shown.`,
        true,
      );
    if (!p) {
      const budget = Math.max(1, Math.floor(deadline - performance.now()));
      const started = a.lookup(key, budget).then(async (l) => {
        if (cacheable) await this.#store(a, key, l).catch(this.#onCacheError);
        return l;
      });
      p = started.finally(() => this.#inflight.delete(flight));
      this.#inflight.set(flight, p);
      // The lookup may outlive this query's budget; its failure is reported below or not at all.
      p.catch(() => {});
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), Math.max(0, deadline - performance.now()));
    });
    try {
      // A lookup that could not be sent before the deadline (it waited for the source's slot) was
      // not answered in time, as far as this query is concerned.
      const r = await Promise.race([
        p.catch((e: unknown) => {
          if (e instanceof SendDeadlineError) return TIMED_OUT;
          throw e;
        }),
        timeout,
      ]);
      if (typeof r === "symbol")
        return say(
          "timed_out",
          `${name} did not answer within ${this.budgetMs} ms, so it may hold records for this identifier that are not shown.`,
          true,
        );
      return answered(base, "queried", key, r);
    } catch (e) {
      return say(
        "failed",
        `${name} could not be asked (${failureReason(e)}), so it may hold records for this identifier that are not shown.`,
        e instanceof ConnectorError && (e.errorClass === "transient" || e.errorClass === "rate_limited"),
      );
    } finally {
      clearTimeout(timer);
    }
  }

  #inflightOf(sourceId: string): number {
    let n = 0;
    for (const k of this.#inflight.keys()) if (k.startsWith(`${sourceId} `)) n++;
    return n;
  }

  async #store(a: FederationAdapter, key: string, l: Lookup): Promise<void> {
    const projected = l.records.map(project);
    const ttl = projected.length > 0 ? this.#foundTtlMs : this.#notFoundTtlMs;
    const expires = new Date(l.retrievedAt.getTime() + ttl);
    // An answer that arrives after the source was withdrawn is not kept: the source row is read under
    // a share lock, so a withdrawal either commits first (and nothing is stored) or waits for this
    // transaction (and then deletes what it stored) (M03-end review A-M3).
    await this.#db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `select 1 from source where id = $1 and status = 'approved'
            and 'discover' = any(permitted_operations) and 'index_metadata' = any(permitted_operations)
          for share`,
        [a.sourceId],
      );
      if (rows.length === 0) return;
      await tx.query("delete from federation_cache where source_id = $1 and expires_at <= $2", [
        a.sourceId,
        this.#now(),
      ]);
      await tx.query(
        `insert into federation_cache (source_id, lookup, adapter_version, outcome, records, retrieved_at, expires_at)
         values ($1, $2, $3, $4, $5::jsonb, $6, $7)
         on conflict (source_id, lookup) do update
           set adapter_version = excluded.adapter_version, outcome = excluded.outcome,
               records = excluded.records, retrieved_at = excluded.retrieved_at,
               expires_at = excluded.expires_at`,
        [
          a.sourceId,
          key,
          a.version,
          projected.length > 0 ? "found" : "not_found",
          JSON.stringify(projected),
          l.retrievedAt,
          expires,
        ],
      );
    });
  }
}

/** Deletes every cached answer past its expiry; the API process runs it on a schedule (A-M3). */
export async function purgeExpiredFederationCache(sql: Sql, now: Date = new Date()): Promise<number> {
  const { rows } = await sql.query("delete from federation_cache where expires_at <= $1 returning lookup", [
    now,
  ]);
  return rows.length;
}

function answered(
  base: { source_id: string; source_name: string },
  status: "queried" | "cached",
  key: string,
  l: Lookup,
): Answer {
  const at = l.retrievedAt.toISOString();
  const n = l.records.length;
  const name = base.source_name;
  const message =
    n > 0
      ? `${name} was asked for ${key} and has ${n} record${n === 1 ? "" : "s"}, listed as external results; this library does not hold ${n === 1 ? "it" : "them"}.`
      : `${name} was asked for ${key} and returned no record.`;
  return {
    coverage: {
      ...base,
      status,
      message: status === "cached" ? `${message} (Answer retrieved ${at}, reused from the cache.)` : message,
      retryable: false,
      found: n,
      retrieved_at: at,
    },
    results: l.records.map((r) => ({
      ...project(r),
      result_kind: "external",
      held_locally: false,
      source_id: base.source_id,
      source_name: name,
      match: { kind: "identifier", identifier: key },
      retrieved_at: at,
      from_cache: status === "cached",
    })),
  };
}

/** Exactly the permitted fields, whatever else an object carries. */
export function project(r: ExternalRecord): ExternalRecord {
  return {
    record_kind: r.record_kind,
    external_id: r.external_id,
    url: r.url,
    title: r.title,
    subtitle: r.subtitle,
    published: {
      text: r.published.text,
      earliest_year: r.published.earliest_year,
      latest_year: r.published.latest_year,
    },
    languages: [...r.languages],
    publishers: [...r.publishers],
    identifiers: [...r.identifiers],
    works: [...r.works],
  };
}

function failureReason(e: unknown): string {
  if (!(e instanceof ConnectorError)) return "an internal error";
  switch (e.errorClass) {
    case "transient":
      return "a network or server error";
    case "rate_limited":
      return "the source asked for fewer requests";
    case "policy":
      return "the request was not permitted by policy or the daily request budget";
    default:
      return "an unexpected answer";
  }
}

function hasFilters(f: SearchFilters | undefined): boolean {
  if (!f) return false;
  return (
    (f.languages?.length ?? 0) > 0 ||
    (f.forms?.length ?? 0) > 0 ||
    (f.accessStatuses?.length ?? 0) > 0 ||
    (f.sources?.length ?? 0) > 0 ||
    f.publishedFrom !== undefined ||
    f.publishedTo !== undefined
  );
}

/** A local search page with federation added; without a Federation, only this library is searched. */
export async function federatedSearch(
  db: Sql,
  req: SearchRequest,
  federation: Federation | null,
): Promise<FederatedPage> {
  const page = await search(db, req);
  if (!federation || federation.adapters.length === 0)
    return { ...page, partial_coverage: false, coverage: [], external_results: [] };
  return federation.complete(page, req);
}

// ───────────── Open Library ─────────────

export const OL_FEDERATION_VERSION = "1";
/** Identifier types Open Library is asked for, in order of preference. */
const OL_LOOKUP_TYPES = ["isbn13", "isbn10", "olid_edition", "olid_work"] as const;

/** The approved JSON record URL for a lookup key. */
export function openLibraryLookupUrl(key: string): string {
  const i = key.indexOf(":");
  const type = key.slice(0, i);
  const value = key.slice(i + 1);
  const url =
    type === "isbn13" || type === "isbn10"
      ? `${OL_ORIGIN}/isbn/${value}.json`
      : type === "olid_edition"
        ? `${OL_ORIGIN}/books/${value}.json`
        : type === "olid_work"
          ? `${OL_ORIGIN}/works/${value}.json`
          : null;
  if (url === null || !isPermittedOpenLibraryUrl(url))
    throw new ConnectorError("policy", `${key} has no approved Open Library record endpoint`);
  return url;
}

/** ISBNs compared as ISBN-13. */
function isbnKey(identifier: string): string | null {
  if (identifier.startsWith("isbn13:")) return identifier.slice(7);
  if (identifier.startsWith("isbn10:")) return isbn10to13(identifier.slice(7));
  return null;
}

export type TransportFactory = (budgetMs: number) => Promise<SourceTransport>;

/**
 * Transport tuning for a lookup: one attempt, no longer than the time the query has left, and every
 * request counted against the source's federation share of its daily budget (A-M2).
 */
export function federationTuning(budgetMs: number): {
  timeoutMs: number;
  maxRetries: 0;
  quotaShare: "federation";
} {
  return { timeoutMs: budgetMs, maxRetries: 0, quotaShare: "federation" };
}

export class OpenLibraryFederation implements FederationAdapter {
  readonly sourceId = "open-library";
  readonly version = OL_FEDERATION_VERSION;
  readonly supports = "ISBN-10, ISBN-13 and Open Library work and edition ids";
  readonly unavailable: string | undefined;
  readonly #transport: TransportFactory;

  constructor(transport: TransportFactory, unavailable?: string) {
    this.#transport = transport;
    this.unavailable = unavailable;
  }

  /**
   * The production adapter: each lookup builds its transport from the source's approved registry
   * record (host allowlist, rate limit, concurrency, daily budget), with one attempt and a request
   * timeout no longer than the time left. Without a User-Agent contact it is unavailable.
   */
  static fromRegistry(db: Sql, env: Record<string, string | undefined> = process.env): OpenLibraryFederation {
    const contact = env.ALEXANDRIA_HTTP_CONTACT;
    const unavailable =
      contact && contact.trim() !== ""
        ? undefined
        : "no User-Agent contact is configured (ALEXANDRIA_HTTP_CONTACT)";
    return new OpenLibraryFederation(
      (budgetMs) => transportForSource(db, "open-library", federationTuning(budgetMs)),
      unavailable,
    );
  }

  lookupKey(identifiers: readonly string[]): string | null {
    for (const t of OL_LOOKUP_TYPES) {
      const id = identifiers.find((x) => x.startsWith(`${t}:`));
      if (id) return id;
    }
    return null;
  }

  async lookup(key: string, budgetMs: number): Promise<Lookup> {
    // Nothing is sent once the query's time is up: a request still waiting for its slot then is
    // dropped and its quota unit given back (A-M2).
    const deadline = performance.now() + budgetMs;
    const t = await this.#transport(budgetMs);
    try {
      return await this.#ask(t, key, deadline);
    } finally {
      // Each lookup has its own transport: its kept-alive connections are closed with it, not left
      // open until the source drops them (M03-end re-audit N9).
      (t as { close?: () => void }).close?.();
    }
  }

  async #ask(t: SourceTransport, key: string, deadline: number): Promise<Lookup> {
    const url = openLibraryLookupUrl(key);
    let res = await get(t, url, deadline);
    // A record Open Library merged into another answers with /type/redirect: follow it once.
    let body = res.status === 200 ? decode(res) : null;
    if (body && typeKey(body) === "/type/redirect") {
      const kind = new URL(res.url).pathname.startsWith("/works/") ? "work" : "edition";
      const id = olidFromKey(kind, body.location);
      if (id === null)
        throw new ConnectorError("unexpected_status", `${res.url}: redirect without a location`);
      res = await get(t, `${OL_ORIGIN}${kind === "work" ? "/works/" : "/books/"}${id}.json`, deadline);
      body = res.status === 200 ? decode(res) : null;
    }
    if (res.status === 404 || res.status === 410) return { records: [], retrievedAt: res.retrievedAt };
    if (res.status !== 200 || body === null) raiseForStatus(res);
    if (typeKey(body) === "/type/delete") return { records: [], retrievedAt: res.retrievedAt };

    const path = new URL(res.url).pathname;
    const kind = path.startsWith("/books/") ? "edition" : path.startsWith("/works/") ? "work" : null;
    const id = kind && path.endsWith(".json") ? olidFromKey(kind, path.slice(0, -".json".length)) : null;
    if (kind === null || id === null)
      throw new ConnectorError("policy", `${url} was answered from outside the record endpoints: ${res.url}`);
    const ref = olRef(kind, id);
    const mapped = mapOpenLibrary({
      ref,
      fetchedFrom: res.url,
      observedAt: res.retrievedAt,
      rawSha256: sha256Hex(res.body),
      byteLength: res.body.byteLength,
      body,
    });
    if (mapped.status !== "mapped")
      throw new ConnectorError("unexpected_status", `${res.url}: record not usable (${mapped.reason})`);
    const record = fromDraft(
      ref.kind as "work" | "edition",
      id,
      ref.url,
      mapped.draft as WorkDraft | EditionDraft,
    );
    // An ISBN answer must carry the ISBN asked for; otherwise it is not this record.
    const asked = isbnKey(key);
    if (asked !== null && !record.identifiers.some((x) => isbnKey(x) === asked))
      throw new ConnectorError("unexpected_status", `${res.url} does not carry ${key}`);
    return { records: [record], retrievedAt: res.retrievedAt };
  }
}

function get(t: SourceTransport, url: string, deadline: number): Promise<TransportResponse> {
  if (!isPermittedOpenLibraryUrl(url))
    return Promise.reject(new ConnectorError("policy", `not an approved Open Library endpoint: ${url}`));
  return t.get(url, { permit: isPermittedOpenLibraryUrl, deadline });
}

function decode(res: TransportResponse): Record<string, unknown> {
  const d = decodeJson(res.body);
  if (!d.ok) throw new ConnectorError("unexpected_status", `${res.url}: ${d.detail}`);
  if (typeof d.value !== "object" || d.value === null || Array.isArray(d.value))
    throw new ConnectorError("unexpected_status", `${res.url}: body is not a JSON object`);
  return d.value as Record<string, unknown>;
}

function fromDraft(
  kind: "work" | "edition",
  id: string,
  url: string,
  d: WorkDraft | EditionDraft,
): ExternalRecord {
  const date = d.kind === "edition" ? d.published : d.created;
  return {
    record_kind: kind,
    external_id: id,
    url,
    title: d.title,
    subtitle: d.subtitle,
    published: {
      text: date?.sourceText ?? null,
      earliest_year: date?.earliest == null ? null : keyYear(date.earliest),
      latest_year: date?.latest == null ? null : keyYear(date.latest),
    },
    languages: d.kind === "edition" ? [...d.languages] : d.originalLanguage ? [d.originalLanguage] : [],
    publishers: d.kind === "edition" ? [...d.publishers] : [],
    identifiers: [...new Set(d.identifiers.map((i) => `${i.type}:${i.value}`))].sort(),
    works: d.kind === "edition" ? d.works.map((w) => w.externalId) : [],
  };
}
