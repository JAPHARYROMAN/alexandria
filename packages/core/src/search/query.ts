// M03-T02 search over the derived search documents (AX-043.01; ADR-006; Doc IV: versioned JSON,
// opaque cursors, explicit error codes; never imply that a remote result is held locally).
//
// A query is either an identifier (ISBN-10/13 in either form, Open Library work or edition id, DOI,
// or "type:value" for any identifier type the catalogue knows) matched exactly, or text matched
// three ways at once: full text over the stored vector (unstemmed in every language, stemmed in the
// languages of the work's editions), trigram similarity of the accent-free query to every title of
// the work, and trigram similarity of the name-normalised query to its creators. The score is a
// fixed formula (scoreSql) chosen before the M03 benchmark ran; results are ordered by score, then
// work id, and a cursor is the last (score, work id) seen, bound to the query and filters it came
// from. Every result is a local catalogue record ("local"); other sources are asked by
// federation.ts (M03-T04), which adds its own external results and coverage to this page.

import { createHash } from "node:crypto";
import { dateKey, keyYear } from "../catalogue/historical-date.ts";
import {
  IDENTIFIER_SCOPES,
  type IdentifierType,
  InvalidIdentifier,
  isbn10to13,
  isbn13to10,
  normalizeIdentifier,
} from "../catalogue/identifiers.ts";
import { normalizeName, normalizeTitle } from "../catalogue/text.ts";
import type { Sql } from "../platform/db.ts";
import {
  equivalentLanguageCodes,
  SEARCH_INDEX_VERSION,
  type SearchDocument,
  STEMMING_CONFIGS,
} from "./documents.ts";

export const SEARCH_API_VERSION = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
export const MAX_QUERY_LENGTH = 300;
/** Trigram word similarity a title or creator needs to be a candidate without a full-text match. */
export const TRIGRAM_THRESHOLD = 0.3;
export const ACCESS_STATUSES = ["metadata_only", "unknown"] as const;
const STATEMENT_TIMEOUT_MS = 5000;

export type SearchErrorCode = "invalid_query" | "invalid_filter" | "invalid_cursor" | "invalid_parameter";

export class SearchError extends Error {
  readonly code: SearchErrorCode;
  readonly field: string | undefined;
  constructor(code: SearchErrorCode, message: string, field?: string) {
    super(message);
    this.name = "SearchError";
    this.code = code;
    this.field = field;
  }
}

export interface SearchFilters {
  /** Language codes; a work matches when any edition (or the original) is in any of them. */
  languages?: string[];
  /** Years (astronomical: 1 BCE = 0); a work matches when its publication interval overlaps. */
  publishedFrom?: number | undefined;
  publishedTo?: number | undefined;
  forms?: string[];
  accessStatuses?: string[];
  sources?: string[];
}

export interface SearchRequest {
  q: string;
  filters?: SearchFilters;
  limit?: number | undefined;
  cursor?: string | null;
}

export type MatchKind = "identifier" | "text" | "approximate";

export interface SearchResult {
  work_id: string;
  title: string;
  creators: Array<{ name: string; role: string }>;
  form: string;
  languages: string[];
  published: { earliest_year: number | null; latest_year: number | null };
  access_status: SearchDocument["accessStatus"];
  /** Always "local" here: a catalogue record held by this library (metadata only, no content). */
  result_kind: "local";
  sources: Array<{
    source_id: string;
    /** The source's name in the registry. */
    source_name: string;
    external_id: string;
    /** "work" or "edition": which of the source's records this is. */
    record_kind: string;
    url: string | null;
    retrieved_at: string | null;
  }>;
  /** True when some of the work's source records are not listed because they may not be indexed. */
  sources_withheld: boolean;
  /** When the most recent source record of this work was retrieved from its source. */
  retrieved_at: string | null;
  match: { kind: MatchKind; identifier?: string };
  score: number;
}

export interface SearchExplanation {
  /**
   * approximate_only: there are results, but none matched the words or the identifier; every one is
   * a similar spelling or title (trigram). The other codes mean this page has no results.
   */
  code: "no_match" | "identifier_not_held" | "filtered_out" | "end_of_results" | "approximate_only";
  message: string;
  /** Matches of the query with no filters; set when the filters removed every match. */
  unfiltered_matches?: number;
  /**
   * Whether other sources were asked: "not_queried" by this local search (federation.ts sets
   * "queried" when every applicable source answered, "partial" when one could not).
   */
  federation: "not_queried" | "queried" | "partial";
}

export interface SearchPage {
  api_version: number;
  index_version: number;
  query: { text: string; interpreted_as: "identifier" | "text"; identifiers: string[]; notes: string[] };
  results: SearchResult[];
  total_matches: number;
  next_cursor: string | null;
  explanation: SearchExplanation | null;
}

interface Interpreted {
  identifiers: string[];
  notes: string[];
}

const IDENT_PREFIX = /^([a-z][a-z0-9_]*)\s*:\s*(.+)$/i;
/** "ISBN 0-306-40615-2", "ISBN-13: 978…", "isbn10 0306406152". */
const ISBN_PREFIX = /^isbn(?:-?1[03])?(?:\s*:\s*|\s+)(.+)$/i;

/**
 * The identifier forms a query stands for, as stored in search_document.identifiers ("type:value"),
 * or none when the query is text. An ISBN is looked up in both its 10- and 13-digit forms. A string
 * shaped like an ISBN whose check digit fails is text, with a note saying so.
 */
export function interpretIdentifier(q: string): Interpreted {
  const notes: string[] = [];
  let raw = q.trim();
  let type: string | null = null;
  const prefixed = IDENT_PREFIX.exec(raw);
  const isbnPrefixed = ISBN_PREFIX.exec(raw);
  if (/^https?:\/\/(dx\.)?doi\.org\//i.test(raw)) type = "doi";
  else if (isbnPrefixed?.[1]) {
    type = "isbn";
    raw = isbnPrefixed[1].trim();
  } else if (prefixed?.[1] && prefixed[2]) {
    const p = prefixed[1].toLowerCase();
    if (p === "isbn" || p === "olid" || Object.hasOwn(IDENTIFIER_SCOPES, p)) {
      type = p;
      raw = prefixed[2].trim();
    }
  }
  const isbnShape = raw.replace(/[-\s]/g, "");
  if (type === null || type === "isbn") {
    if (/^\d{9}[\dXx]$/.test(isbnShape) || /^97[89]\d{10}$/.test(isbnShape)) type = "isbn";
    else if (/^OL\d+[WMA]$/i.test(raw)) type = "olid";
    else if (/^10\.\d{4,9}\/\S+$/.test(raw)) type = "doi";
    else if (type === "isbn") {
      notes.push(`"${raw}" is not shaped like an ISBN; searched as text`);
      return { identifiers: [], notes };
    } else return { identifiers: [], notes };
  }
  try {
    if (type === "isbn") {
      if (isbnShape.length === 10) {
        const d = normalizeIdentifier("isbn10", isbnShape);
        return { identifiers: [`isbn10:${d}`, `isbn13:${isbn10to13(d)}`], notes };
      }
      const d = normalizeIdentifier("isbn13", isbnShape);
      const ten = isbn13to10(d);
      return { identifiers: ten ? [`isbn13:${d}`, `isbn10:${ten}`] : [`isbn13:${d}`], notes };
    }
    if (type === "olid") {
      const v = raw.toUpperCase();
      const t: IdentifierType = v.endsWith("W")
        ? "olid_work"
        : v.endsWith("M")
          ? "olid_edition"
          : "olid_author";
      if (t === "olid_author") notes.push("author ids identify people, not works; no work carries one");
      return { identifiers: [`${t}:${normalizeIdentifier(t, v)}`], notes };
    }
    const t = type as IdentifierType;
    return { identifiers: [`${t}:${normalizeIdentifier(t, raw)}`], notes };
  } catch (e) {
    if (!(e instanceof InvalidIdentifier)) throw e;
    notes.push(`${e.message}; searched as text`);
    return { identifiers: [], notes };
  }
}

const SOURCE_ID = /^[a-z0-9][a-z0-9_-]{1,62}$/;
const LANGUAGE_CODE = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCORE = /^-?\d{1,6}(\.\d{1,6})?$/;
const YEAR_LIMIT = 9999;

interface Normalized {
  q: string;
  filters: Required<Pick<SearchFilters, "languages" | "forms" | "accessStatuses" | "sources">> &
    Pick<SearchFilters, "publishedFrom" | "publishedTo">;
  limit: number;
}

const uniqueSorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

async function codes(sql: Sql, table: "work_form" | "source", column: "code" | "id"): Promise<Set<string>> {
  const { rows } = await sql.query<{ v: string }>(`select ${column} as v from ${table}`);
  return new Set(rows.map((r) => r.v));
}

/** Validates and normalises a request; every problem is a SearchError naming its field. */
async function normalize(sql: Sql, req: SearchRequest): Promise<Normalized> {
  const q = typeof req.q === "string" ? req.q.trim() : "";
  if (q.length === 0) throw new SearchError("invalid_query", "q is required and must not be blank", "q");
  if (q.length > MAX_QUERY_LENGTH)
    throw new SearchError("invalid_query", `q is longer than ${MAX_QUERY_LENGTH} characters`, "q");
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is refused
  if (/[\u0000-\u001f\u007f]/.test(q))
    throw new SearchError("invalid_query", "q must not contain control characters", "q");
  const limit = req.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
    throw new SearchError("invalid_parameter", `limit must be an integer from 1 to ${MAX_LIMIT}`, "limit");

  const f = req.filters ?? {};
  const languages = uniqueSorted((f.languages ?? []).map((l) => l.trim().toLowerCase()));
  for (const l of languages)
    if (!LANGUAGE_CODE.test(l))
      throw new SearchError("invalid_filter", `"${l}" is not a language code`, "language");

  const year = (v: number | undefined, field: string) => {
    if (v === undefined) return undefined;
    if (!Number.isInteger(v) || Math.abs(v) > YEAR_LIMIT)
      throw new SearchError("invalid_filter", `${field} must be a whole year from -9999 to 9999`, field);
    return v;
  };
  const publishedFrom = year(f.publishedFrom, "published_from");
  const publishedTo = year(f.publishedTo, "published_to");
  if (publishedFrom !== undefined && publishedTo !== undefined && publishedFrom > publishedTo)
    throw new SearchError("invalid_filter", "published_from is after published_to", "published_from");

  const forms = uniqueSorted((f.forms ?? []).map((x) => x.trim()));
  if (forms.length > 0) {
    const known = await codes(sql, "work_form", "code");
    for (const x of forms)
      if (!known.has(x)) throw new SearchError("invalid_filter", `unknown form "${x}"`, "form");
  }
  const accessStatuses = uniqueSorted((f.accessStatuses ?? []).map((x) => x.trim()));
  for (const x of accessStatuses)
    if (!(ACCESS_STATUSES as readonly string[]).includes(x))
      throw new SearchError(
        "invalid_filter",
        `unknown access status "${x}" (known: ${ACCESS_STATUSES.join(", ")})`,
        "access_status",
      );
  const sources = uniqueSorted((f.sources ?? []).map((x) => x.trim()));
  if (sources.length > 0) {
    const known = await codes(sql, "source", "id");
    for (const x of sources)
      if (!SOURCE_ID.test(x) || !known.has(x))
        throw new SearchError("invalid_filter", `unknown source "${x}"`, "source");
  }
  return { q, filters: { languages, publishedFrom, publishedTo, forms, accessStatuses, sources }, limit };
}

/** The hash a cursor carries: the query and filters it belongs to, and the index version. */
function requestHash(n: Normalized): string {
  return createHash("sha256")
    .update(JSON.stringify({ q: n.q, f: n.filters, v: SEARCH_INDEX_VERSION }))
    .digest("hex")
    .slice(0, 16);
}

interface CursorPosition {
  score: string;
  workId: string;
}

export function encodeCursor(hash: string, pos: CursorPosition): string {
  return Buffer.from(JSON.stringify({ v: 1, h: hash, s: pos.score, w: pos.workId })).toString("base64url");
}

function decodeCursor(cursor: string, hash: string): CursorPosition {
  const bad = (why: string): never => {
    throw new SearchError("invalid_cursor", `cursor ${why}`, "cursor");
  };
  if (!/^[A-Za-z0-9_-]{1,400}$/.test(cursor)) bad("is not a cursor this API issued");
  let c: unknown;
  try {
    c = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return bad("is not a cursor this API issued");
  }
  const o = c as Record<string, unknown>;
  if (
    typeof o !== "object" ||
    o === null ||
    o.v !== 1 ||
    typeof o.h !== "string" ||
    typeof o.s !== "string" ||
    typeof o.w !== "string" ||
    !SCORE.test(o.s) ||
    !UUID.test(o.w)
  )
    bad("is not a cursor this API issued");
  if (o.h !== hash) bad("belongs to a different query, filter set or index version");
  return { score: o.s as string, workId: o.w as string };
}

/** The full-text query: the words unstemmed, OR the words stemmed in each language configuration. */
const TSQUERY_SQL = ["simple", ...STEMMING_CONFIGS]
  .map((c) => `websearch_to_tsquery('${c}'::regconfig, $1)`)
  .join(" || ");

/**
 * Score of a text match. Each term is in [0, 1] (rank is capped): a full-text match, its weighted
 * rank (titles 1.0, creators 0.4, edition titles 0.2, other names 0.1, by length), the accent-free
 * query's trigram word similarity to the best title, its similarity to the whole work title
 * (favouring the exact title over longer ones containing it), its word similarity to the creators,
 * and a small prior for works with more editions. Fixed before the gold set was run (Doc IX).
 */
const SCORE_SQL = `round((
    (case when d.tsv @@ q.tq then 1 else 0 end)
  + least(ts_rank('{0.1,0.2,0.4,1.0}', d.tsv, q.tq, 1), 1)
  + word_similarity($2, d.titles_normalized)
  + 0.5 * similarity($2, d.title_normalized)
  + 0.8 * word_similarity($3, d.creators_normalized)
  + 0.02 * ln(1 + d.edition_count)
)::numeric, 6)`;

interface Row {
  work_id: string;
  document: SearchDocument;
  access_status: SearchDocument["accessStatus"];
  score: string;
  kind: MatchKind;
  matched: string | null;
  total: number;
  /** Matches (after filters) that are identifier or full-text matches, not approximate ones. */
  exact: number;
}

/** The filter conditions as SQL, numbering their parameters from `first`. */
function filterSql(n: Normalized, first: number): { where: string[]; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${first + params.length - 1}`;
  };
  const f = n.filters;
  if (f.languages.length > 0)
    where.push(`d.languages && ${p(uniqueSorted(f.languages.flatMap(equivalentLanguageCodes)))}::text[]`);
  if (f.publishedFrom !== undefined)
    where.push(`d.published_latest >= ${p(dateKey(f.publishedFrom, 1, 1))}::bigint`);
  if (f.publishedTo !== undefined)
    where.push(`d.published_earliest <= ${p(dateKey(f.publishedTo, 12, 31))}::bigint`);
  if (f.forms.length > 0) where.push(`d.form = any(${p(f.forms)}::text[])`);
  if (f.accessStatuses.length > 0) where.push(`d.access_status = any(${p(f.accessStatuses)}::text[])`);
  if (f.sources.length > 0) where.push(`d.source_ids && ${p(f.sources)}::text[]`);
  return { where, params };
}

/** The matching documents' SQL (without filters, cursor or limit) and its parameters. */
function matchSql(n: Normalized, ids: string[]): { cte: string; params: unknown[] } {
  if (ids.length > 0)
    return {
      cte: `select d.work_id, d.document, d.access_status, 100::numeric(12,6) as score,
                   'identifier'::text as kind,
                   (select x from unnest(d.identifiers) x where x = any($1::text[]) order by x limit 1) as matched
              from search_document d
             where d.identifiers && $1::text[]`,
      params: [ids],
    };
  return {
    cte: `select d.work_id, d.document, d.access_status, ${SCORE_SQL} as score,
                 case when d.tsv @@ q.tq then 'text' else 'approximate' end as kind,
                 null::text as matched
            from search_document d, (select ${TSQUERY_SQL} as tq) q
           where (d.tsv @@ q.tq or $2 <% d.titles_normalized or $3 <% d.creators_normalized)`,
    params: [n.q, normalizeTitle(n.q), normalizeName(n.q)],
  };
}

async function retrievedAt(sql: Sql, docs: SearchDocument[]): Promise<Map<string, string>> {
  const pairs = docs.flatMap((d) => d.sources.map((s) => [s.sourceId, s.externalId] as const));
  if (pairs.length === 0) return new Map();
  const { rows } = await sql.query<{ k: string; at: Date | string }>(
    `select r.source_id || ' ' || r.external_id as k, r.observed_at as at
       from source_record r
       join unnest($1::text[], $2::text[]) as p(source_id, external_id)
         on r.source_id = p.source_id and r.external_id = p.external_id`,
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
  );
  return new Map(rows.map((r) => [r.k, new Date(r.at).toISOString()]));
}

async function sourceNames(sql: Sql, docs: SearchDocument[]): Promise<Map<string, string>> {
  const ids = [...new Set(docs.flatMap((d) => d.sources.map((s) => s.sourceId)))];
  if (ids.length === 0) return new Map();
  const { rows } = await sql.query<{ id: string; name: string }>(
    "select id, name from source where id = any($1::text[])",
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r.name]));
}

function toResult(r: Row, seen: Map<string, string>, names: Map<string, string>): SearchResult {
  const d = r.document;
  const sources = d.sources.map((s) => ({
    source_id: s.sourceId,
    source_name: names.get(s.sourceId) ?? s.sourceId,
    external_id: s.externalId,
    record_kind: s.recordKind,
    url: s.url,
    retrieved_at: seen.get(`${s.sourceId} ${s.externalId}`) ?? null,
  }));
  const times = sources.map((s) => s.retrieved_at).filter((t): t is string => t !== null);
  return {
    work_id: r.work_id,
    title: d.title,
    creators: d.creators,
    form: d.form,
    languages: d.languages,
    published: {
      earliest_year: d.published.earliest === null ? null : keyYear(d.published.earliest),
      latest_year: d.published.latest === null ? null : keyYear(d.published.latest),
    },
    access_status: r.access_status,
    result_kind: "local",
    sources,
    sources_withheld: d.sourcesWithheld === true,
    retrieved_at: times.length > 0 ? (times.sort().at(-1) ?? null) : null,
    match: r.matched ? { kind: r.kind, identifier: r.matched } : { kind: r.kind },
    score: Number(r.score),
  };
}

/** One page of results for a request, read in a read-only transaction. */
export async function search(sql: Sql, req: SearchRequest): Promise<SearchPage> {
  return sql.transaction(async (tx) => {
    await tx.exec("set transaction read only");
    await tx.query(
      `select set_config('pg_trgm.word_similarity_threshold', $1, true),
              set_config('statement_timeout', $2, true)`,
      [String(TRIGRAM_THRESHOLD), String(STATEMENT_TIMEOUT_MS)],
    );
    const n = await normalize(tx, req);
    const hash = requestHash(n);
    const position = req.cursor ? decodeCursor(req.cursor, hash) : null;
    const interpreted = interpretIdentifier(n.q);
    const ids = interpreted.identifiers;

    const m = matchSql(n, ids);
    const f = filterSql(n, m.params.length + 1);
    const filtered = `${m.cte}${f.where.map((w) => ` and ${w}`).join("")}`;
    const params = [...m.params, ...f.params];
    let page = "";
    if (position) {
      params.push(position.score, position.workId);
      page = `where score < $${params.length - 1}::numeric or (score = $${params.length - 1}::numeric and work_id > $${params.length}::uuid)`;
    }
    params.push(n.limit + 1);
    const { rows } = await tx.query<Row>(
      `with m as (${filtered}),
            counted as (select m.*, count(*) over ()::int as total,
                               (count(*) filter (where kind <> 'approximate') over ())::int as exact
                          from m)
       select work_id::text, document, access_status, score::text as score, kind, matched, total, exact
         from counted ${page}
        order by score desc, work_id
        limit $${params.length}`,
      params,
    );
    const total = rows[0]?.total ?? (position ? await countOf(tx, filtered, [...m.params, ...f.params]) : 0);
    const shown = rows.slice(0, n.limit);
    const seen = await retrievedAt(
      tx,
      shown.map((r) => r.document),
    );
    const names = await sourceNames(
      tx,
      shown.map((r) => r.document),
    );
    const last = shown.at(-1);
    const next =
      rows.length > n.limit && last ? encodeCursor(hash, { score: last.score, workId: last.work_id }) : null;

    let explanation: SearchExplanation | null = null;
    if (shown.length > 0 && rows[0]?.exact === 0) {
      const what =
        total === 1
          ? "the result is a similar spelling or title"
          : `all ${total} results are similar spellings or titles`;
      explanation = {
        code: "approximate_only",
        message: `Nothing in the catalogue matches "${n.q}" exactly; ${what}. ${LOCAL_ONLY_TAIL}`,
        federation: "not_queried",
      };
    }
    if (shown.length === 0) {
      const unfiltered = f.where.length > 0 ? await countOf(tx, m.cte, m.params) : 0;
      const held = unfiltered === 0 && position === null && (await identifierHeld(tx, ids));
      explanation = explain(n, ids, unfiltered, position !== null, interpreted.notes, held);
    }
    return {
      api_version: SEARCH_API_VERSION,
      index_version: SEARCH_INDEX_VERSION,
      query: {
        text: n.q,
        interpreted_as: ids.length > 0 ? "identifier" : "text",
        identifiers: ids,
        notes: interpreted.notes,
      },
      results: shown.map((r) => toResult(r, seen, names)),
      total_matches: total,
      next_cursor: next,
      explanation,
    };
  });
}

async function countOf(sql: Sql, cte: string, params: unknown[]): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(`select count(*)::int as n from (${cte}) c`, params);
  return rows[0]?.n ?? 0;
}

/** The end of every local explanation; federation.ts replaces it with what each source said. */
export const LOCAL_ONLY_TAIL = "Only this library's catalogue was searched; other sources were not queried.";

/**
 * True when this library holds one of `ids` (on a work, an edition or a source record), whether or
 * not any work carrying it may be shown. A held identifier that no shown work carries is not looked
 * up at other sources and is not said to be absent: that would be untrue, and saying why would tell
 * what may not be shown (founder decision on re-audit N4).
 */
export async function identifierHeld(sql: Sql, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const { rows } = await sql.query(
    `with q as (select split_part(x, ':', 1) as type, substr(x, strpos(x, ':') + 1) as value
                 from unnest($1::text[]) x)
     select 1 from identifier i join q on q.type = i.type and q.value = i.value
      where i.work_id is not null or i.edition_id is not null
     union all
     select 1 from source_record sr join q on q.value = sr.external_id
      where q.type in ('olid_work', 'olid_edition')
     limit 1`,
    [ids],
  );
  return rows.length > 0;
}

function explain(
  n: Normalized,
  ids: string[],
  unfiltered: number,
  paged: boolean,
  notes: string[],
  held = false,
): SearchExplanation {
  const federation = "not_queried" as const;
  const tail = LOCAL_ONLY_TAIL;
  if (paged)
    return { code: "end_of_results", message: "There are no more results for this query.", federation };
  // No number in the message: a count is shown only above the list it counts (AX-106.03; founder
  // decision at the M03-end review, B-M2). unfiltered_matches keeps it for API clients.
  if (unfiltered > 0)
    return {
      code: "filtered_out",
      message: `"${n.q}" matches works in the catalogue, but none pass the filters. ${tail}`,
      unfiltered_matches: unfiltered,
      federation,
    };
  if (ids.length > 0 && held)
    return { code: "no_match", message: `${ids.join(" or ")} cannot be looked up here. ${tail}`, federation };
  if (ids.length > 0)
    return {
      code: "identifier_not_held",
      message: `No work in the catalogue carries ${ids.join(" or ")}. ${tail}`,
      federation,
    };
  const why = notes.length > 0 ? ` (${notes.join("; ")})` : "";
  return {
    code: "no_match",
    message: `No work in the catalogue matches "${n.q}"${why}. ${tail}`,
    federation,
  };
}
