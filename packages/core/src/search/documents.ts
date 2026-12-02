// M03-T01 derived search documents (AX-091.02, AX-043.02; ADR-006).
//
// One document per active work whose metadata may be indexed (rights action index_metadata),
// derived only from canonical tables and rights evaluations. Nothing is invented: a field the
// catalogue does not hold is absent or null in the document.
//
// Field-level rights: the work's own fields need the work to be indexable; an edition's fields
// (title, language, publisher, dates, identifiers, contributors) need that edition to be indexable;
// a source record is listed only while it is indexable. A rights change on any of them therefore
// changes, or removes, the document when it is rebuilt.
//
// Two ways to build, which must agree (acceptance: hash compare):
// - incremental: the outbox consumer "search-document" rebuilds the documents of the works an event
//   affects (work.changed, rights.decided, rights.revoked, source.changed), and each cycle also
//   re-evaluates works whose rights decisions expired since the previous cycle (no event exists
//   for that);
// - full: rebuildSearchDocuments drops every document and builds all of them in one transaction.
//
// Every transaction that writes documents takes one lock first (lockSearchWriter) and evaluates
// rights at the database's clock read after taking it, not at its own start (M03-end re-audit N1):
// otherwise a cycle that started before a denial was recorded could write a work's document after
// the API had already applied the denial, and nothing would ever correct it.
import { evaluateRights } from "../admission/rights.ts";
import { normalizeTitle } from "../catalogue/text.ts";
import { type Actor, authorize } from "../identity/authz.ts";
import { recordAudit, sha256Json } from "../platform/audit.ts";
import { type Database, maybeOne, one, type Sql } from "../platform/db.ts";
import { drain, type OutboxEvent } from "../platform/outbox.ts";

/** Bumped whenever the document shape or text parts change; a full rebuild applies it. */
/** 2 (M03-T02): adds titles_normalized for trigram matching. */
/** 3: documents say whether source records were withheld (M03-end review B-M1). */
export const SEARCH_INDEX_VERSION = 3;
export const SEARCH_CONSUMER = "search-document";
export const SEARCH_TOPICS = ["work.changed", "rights.decided", "rights.revoked", "source.changed"] as const;
/**
 * Topics the consumer loop may dead-letter after repeated failures. Rights events, merges and splits
 * are never dead-lettered: until they are applied the API refuses to answer (re-audit N5).
 */
const DRAINABLE_TOPICS = ["work.changed", "source.changed"] as const;
/** How long a request waits for the document writer lock before answering 503 (re-audit N7). */
export const READ_TIME_LOCK_WAIT_MS = 3000;
/** Advisory lock key held by every transaction that writes search documents. */
export const SEARCH_WRITER_LOCK = 7_300_301;

/**
 * Raised when recorded rights changes could not be applied before a read: the API then answers 503
 * instead of serving what those changes may withdraw (M03-end re-audit N5, N7).
 */
export class RightsNotAppliedError extends Error {
  constructor(cause: unknown) {
    super(`recorded rights changes could not be applied: ${String((cause as Error)?.message ?? cause)}`, {
      cause,
    });
    this.name = "RightsNotAppliedError";
  }
}

/**
 * Takes the search document writer lock for the rest of the transaction, waiting at most `waitMs`
 * when given (PostgreSQL error 55P03 after that), and returns the database's clock read after it was
 * taken, as timestamptz text with microseconds: every change committed before this moment is visible
 * to the statements that follow and is active at the returned time.
 */
async function lockSearchWriter(tx: Sql, waitMs?: number): Promise<string> {
  if (waitMs !== undefined) await tx.query(`set local lock_timeout = ${Math.max(1, Math.round(waitMs))}`);
  await tx.query("select pg_advisory_xact_lock($1)", [SEARCH_WRITER_LOCK]);
  if (waitMs !== undefined) await tx.query("set local lock_timeout = 0");
  return (await one<{ at: string }>(tx, "select clock_timestamp()::text as at")).at;
}

/**
 * Language codes (ISO 639-1, ISO 639-2/B as used by MARC and Open Library, ISO 639-2/T) mapped to the
 * PostgreSQL text search configuration that stems that language. Codes not listed are tokenized
 * with `simple` only (no stemming): nothing is guessed for them.
 */
const LANGUAGE_CONFIG: Readonly<Record<string, string>> = (() => {
  const groups: Array<[string, string[]]> = [
    ["arabic", ["ar", "ara"]],
    ["armenian", ["hy", "arm", "hye"]],
    ["basque", ["eu", "baq", "eus"]],
    ["catalan", ["ca", "cat"]],
    ["danish", ["da", "dan"]],
    ["dutch", ["nl", "dut", "nld"]],
    ["english", ["en", "eng"]],
    ["esperanto", ["eo", "epo"]],
    ["estonian", ["et", "est"]],
    ["finnish", ["fi", "fin"]],
    ["french", ["fr", "fre", "fra"]],
    ["german", ["de", "ger", "deu"]],
    ["greek", ["el", "gre", "ell"]],
    ["hindi", ["hi", "hin"]],
    ["hungarian", ["hu", "hun"]],
    ["indonesian", ["id", "ind"]],
    ["irish", ["ga", "gle"]],
    ["italian", ["it", "ita"]],
    ["lithuanian", ["lt", "lit"]],
    ["nepali", ["ne", "nep"]],
    ["norwegian", ["no", "nor", "nb", "nob", "nn", "nno"]],
    ["polish", ["pl", "pol"]],
    ["portuguese", ["pt", "por"]],
    ["romanian", ["ro", "rum", "ron"]],
    ["russian", ["ru", "rus"]],
    ["serbian", ["sr", "srp"]],
    ["spanish", ["es", "spa"]],
    ["swedish", ["sv", "swe"]],
    ["tamil", ["ta", "tam"]],
    ["turkish", ["tr", "tur"]],
    ["yiddish", ["yi", "yid"]],
  ];
  return Object.fromEntries(groups.flatMap(([cfg, codes]) => codes.map((c) => [c, cfg])));
})();

/** Every stemming configuration a document can use, sorted. */
export const STEMMING_CONFIGS: readonly string[] = [...new Set(Object.values(LANGUAGE_CONFIG))].sort();

/**
 * The stored language codes a filter code stands for: every code of the same language in the
 * table above ("en" also matches "eng"), or the code alone when the table does not list it.
 * Norwegian groups no, nb and nn, as its stemmer does. A regional tag stands for its language
 * ("en-GB" for "en"), as languageConfig reads it (M03-end review A-L3).
 */
export function equivalentLanguageCodes(code: string): string[] {
  const c = code.toLowerCase().split("-")[0] ?? "";
  const cfg = LANGUAGE_CONFIG[c];
  if (!cfg) return [c];
  return Object.keys(LANGUAGE_CONFIG)
    .filter((k) => LANGUAGE_CONFIG[k] === cfg)
    .sort();
}

/** The stemming configuration for a language code, or null when there is none. */
export function languageConfig(code: string | null | undefined): string | null {
  if (!code) return null;
  return LANGUAGE_CONFIG[code.toLowerCase().split("-")[0] ?? ""] ?? null;
}

interface HDate {
  earliest: number | null;
  latest: number | null;
  precision: string | null;
  circa: boolean | null;
  text: string | null;
}

export interface SearchDocument {
  version: number;
  workId: string;
  title: string;
  originalTitle: string | null;
  form: string;
  originalLanguage: string | null;
  created: HDate | null;
  creators: Array<{ name: string; role: string }>;
  editions: Array<{
    title: string;
    language: string | null;
    publisher: string | null;
    editionStatement: string | null;
    relationToOriginal: string;
    translatedFrom: string | null;
    published: HDate | null;
    identifiers: Array<{ type: string; value: string }>;
    contributors: Array<{ name: string; role: string }>;
  }>;
  identifiers: Array<{ type: string; value: string }>;
  languages: string[];
  published: { earliest: number | null; latest: number | null };
  sources: Array<{ sourceId: string; externalId: string; recordKind: string; url: string | null }>;
  /**
   * True when the work, or any of its editions, has source records that are not listed because they
   * may not be indexed (rights, the source's policy, a restriction or a review hold). Only that some
   * exist is said: nothing about them (M03-end review B-M1). A record the source itself withdrew is
   * not withheld by this library and does not count (re-audit N12).
   */
  sourcesWithheld: boolean;
  accessStatus: "metadata_only" | "unknown";
}

/** One piece of the document's text vector: text, text search configuration, weight. */
export interface TextPart {
  t: string;
  c: string;
  w: "A" | "B" | "C" | "D";
}

export interface BuiltDocument {
  document: SearchDocument;
  parts: TextPart[];
  sha256: string;
  titleNormalized: string;
  /** Every title of the document, each normalised, distinct, work title first, joined by " | ". */
  titlesNormalized: string;
  creatorsNormalized: string;
}

const num = (v: string | null): number | null => (v === null ? null : Number(v));

function hdate(r: {
  e: string | null;
  l: string | null;
  p: string | null;
  c: boolean | null;
  t: string | null;
}): HDate | null {
  if (r.e === null && r.l === null && r.t === null) return null;
  return { earliest: num(r.e), latest: num(r.l), precision: r.p, circa: r.c, text: r.t };
}

const byKey =
  <T>(key: (x: T) => string) =>
  (a: T, b: T) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };
const uniqueSorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

const indexable = async (sql: Sql, kind: "work" | "edition" | "source_record", id: string, at?: string) =>
  (await evaluateRights(sql, { kind, id }, "index_metadata", at === undefined ? {} : { at })).allowed;

/**
 * The search document of a work as the catalogue and rights stand now, or null when the work must
 * not be indexed (unknown, not active, or its metadata may not be indexed). Evaluated without a
 * jurisdiction, so any country's denial applies (C-14, conservative reading).
 */
export async function buildSearchDocument(
  sql: Sql,
  workId: string,
  at?: string,
): Promise<BuiltDocument | null> {
  const w = await maybeOne<{
    title: string;
    title_normalized: string;
    original_title: string | null;
    form: string;
    original_language: string | null;
    lifecycle: string;
    e: string | null;
    l: string | null;
    p: string | null;
    c: boolean | null;
    t: string | null;
  }>(
    sql,
    `select title, title_normalized, original_title, form, original_language, lifecycle,
            created_earliest::text as e, created_latest::text as l, created_precision as p,
            created_circa as c, created_text as t
       from work where id = $1`,
    [workId],
  );
  if (w?.lifecycle !== "active") return null;
  if (!(await indexable(sql, "work", workId, at))) return null;

  const { rows: creatorRows } = await sql.query<{ name: string; normalized: string; role: string }>(
    `select a.display_name as name, a.name_normalized as normalized, wa.role
       from work_agent wa join agent a on a.id = wa.agent_id
      where wa.work_id = $1
      order by wa.ordinal, wa.role, a.name_normalized, a.display_name`,
    [workId],
  );

  const { rows: editionRows } = await sql.query<{
    id: string;
    title: string;
    language: string | null;
    publisher: string | null;
    edition_statement: string | null;
    relation_to_original: string;
    translated_from_language: string | null;
    e: string | null;
    l: string | null;
    p: string | null;
    c: boolean | null;
    t: string | null;
  }>(
    `select id::text, title, language, publisher, edition_statement, relation_to_original,
            translated_from_language, published_earliest::text as e, published_latest::text as l,
            published_precision as p, published_circa as c, published_text as t
       from edition where work_id = $1 order by id`,
    [workId],
  );
  const editions: Array<(typeof editionRows)[number]> = [];
  for (const e of editionRows) if (await indexable(sql, "edition", e.id, at)) editions.push(e);
  const editionIds = editions.map((e) => e.id);

  const { rows: identRows } = await sql.query<{ owner: string | null; type: string; value: string }>(
    `select edition_id::text as owner, type, value from identifier
      where work_id = $1 or edition_id = any($2::uuid[])`,
    [workId, editionIds],
  );
  const { rows: contribRows } = await sql.query<{
    owner: string;
    name: string;
    role: string;
    ordinal: number;
  }>(
    `select ea.edition_id::text as owner, a.display_name as name, ea.role, ea.ordinal
       from edition_agent ea join agent a on a.id = ea.agent_id
      where ea.edition_id = any($1::uuid[])
      order by ea.ordinal, ea.role, a.display_name`,
    [editionIds],
  );

  const { rows: recordRows } = await sql.query<{
    id: string;
    source_id: string;
    external_id: string;
    record_kind: string;
    url: string | null;
    state: string;
  }>(
    `select id::text, source_id, external_id, record_kind, url, state from source_record
      where work_id = $1 or edition_id = any($2::uuid[])
      order by source_id, external_id`,
    [workId, editionIds],
  );
  const sources: SearchDocument["sources"] = [];
  let listedNotWithdrawn = 0;
  for (const r of recordRows)
    if (await indexable(sql, "source_record", r.id, at)) {
      if (r.state !== "withdrawn") listedNotWithdrawn++;
      sources.push({
        sourceId: r.source_id,
        externalId: r.external_id,
        recordKind: r.record_kind,
        url: r.url,
      });
    }

  // Every source record of the work and of all its editions, withheld editions included, except
  // those the source withdrew.
  const allRecords = await one<{ n: number }>(
    sql,
    `select count(*)::int as n from source_record
      where (work_id = $1 or edition_id in (select id from edition where work_id = $1))
        and state <> 'withdrawn'`,
    [workId],
  );

  const artifacts = await one<{ n: number }>(
    sql,
    "select count(*)::int as n from artifact where work_id = $1 or edition_id = any($2::uuid[])",
    [workId, editionIds],
  );

  const pair = (x: { type: string; value: string }) => ({ type: x.type, value: x.value });
  const pairKey = (x: { type: string; value: string }) => `${x.type}:${x.value}`;
  const docEditions: SearchDocument["editions"] = editions.map((e) => ({
    title: e.title,
    language: e.language,
    publisher: e.publisher,
    editionStatement: e.edition_statement,
    relationToOriginal: e.relation_to_original,
    translatedFrom: e.translated_from_language,
    published: hdate(e),
    identifiers: identRows
      .filter((i) => i.owner === e.id)
      .map(pair)
      .sort(byKey(pairKey)),
    contributors: contribRows.filter((c) => c.owner === e.id).map((c) => ({ name: c.name, role: c.role })),
  }));
  // Editions in a stable, meaningful order: by publication date, then title and content.
  docEditions.sort(
    byKey((e) =>
      [
        String((e.published?.earliest ?? Number.MAX_SAFE_INTEGER) + 1e16).padStart(20, "0"),
        e.title,
        JSON.stringify(e),
      ].join("\u0000"),
    ),
  );

  const identifiers = [...new Map(identRows.map((i) => [pairKey(i), pair(i)])).values()].sort(byKey(pairKey));
  const languages = uniqueSorted(
    [w.original_language, ...editions.map((e) => e.language)].filter((x): x is string => x !== null),
  );
  const pubEarliest = editions.map((e) => num(e.e)).filter((x): x is number => x !== null);
  const pubLatest = editions.map((e) => num(e.l)).filter((x): x is number => x !== null);

  const document: SearchDocument = {
    version: SEARCH_INDEX_VERSION,
    workId,
    title: w.title,
    originalTitle: w.original_title,
    form: w.form,
    originalLanguage: w.original_language,
    created: hdate(w),
    creators: creatorRows.map((c) => ({ name: c.name, role: c.role })),
    editions: docEditions,
    identifiers,
    languages,
    published: {
      earliest: pubEarliest.length > 0 ? Math.min(...pubEarliest) : null,
      latest: pubLatest.length > 0 ? Math.max(...pubLatest) : null,
    },
    sources,
    sourcesWithheld: allRecords.n > listedNotWithdrawn,
    accessStatus: artifacts.n > 0 ? "unknown" : "metadata_only",
  };

  // Text: every field once without stemming (`simple`: exact words in any language), and the
  // titles stemmed in each language the work's editions are in. Weights: A titles, B creators,
  // C edition titles, D edition contributors and publishers.
  const configs = uniqueSorted(languages.map(languageConfig).filter((x): x is string => x !== null));
  const parts: TextPart[] = [];
  const add = (t: string | null, c: string, wgt: TextPart["w"]) => {
    if (t && t.trim().length > 0) parts.push({ t, c, w: wgt });
  };
  add(w.title, "simple", "A");
  add(w.original_title, "simple", "A");
  for (const cfg of configs) {
    add(w.title, cfg, "A");
    add(w.original_title, cfg, "A");
  }
  add(uniqueSorted(creatorRows.map((c) => c.name)).join(" "), "simple", "B");
  const editionTitles = new Map<string, Set<string>>();
  for (const e of docEditions) {
    const set = editionTitles.get(e.title) ?? new Set<string>();
    const cfg = languageConfig(e.language);
    if (cfg) set.add(cfg);
    editionTitles.set(e.title, set);
  }
  for (const [t, cfgs] of [...editionTitles].sort(byKey(([t]) => t))) {
    add(t, "simple", "C");
    for (const cfg of [...cfgs].sort()) add(t, cfg, "C");
  }
  add(
    uniqueSorted(docEditions.flatMap((e) => [...e.contributors.map((c) => c.name), e.publisher ?? ""])).join(
      " ",
    ),
    "simple",
    "D",
  );

  return {
    document,
    parts,
    sha256: sha256Json({ document, parts }),
    titleNormalized: w.title_normalized,
    titlesNormalized: titlesNormalized(document),
    creatorsNormalized: creatorRows.map((c) => c.normalized).join(" "),
  };
}

/**
 * The titles a reader may type, without diacritics or punctuation (normalizeTitle): work title,
 * original title, then the edition titles in sorted order, each once. A pure function of the
 * document, so it changes exactly when the document does.
 */
export function titlesNormalized(d: SearchDocument): string {
  const rest = uniqueSorted(
    [d.originalTitle ?? "", ...d.editions.map((e) => e.title)]
      .map(normalizeTitle)
      .filter((t) => t.length > 0),
  );
  const first = normalizeTitle(d.title);
  return [...new Set([first, ...rest])].filter((t) => t.length > 0).join(" | ");
}

/**
 * Writes, replaces or removes the search document of one work; returns what happened. Rights are
 * evaluated at `at` (the writer lock's clock) when given, else at the transaction's start.
 */
export async function writeSearchDocument(
  sql: Sql,
  workId: string,
  at?: string,
): Promise<"written" | "unchanged" | "removed" | "absent"> {
  const built = await buildSearchDocument(sql, workId, at);
  if (!built) {
    const r = await sql.query("delete from search_document where work_id = $1", [workId]);
    return r.affectedRows > 0 ? "removed" : "absent";
  }
  const d = built.document;
  const { rows } = await sql.query(
    `insert into search_document as s (work_id, index_version, title, title_normalized, creators_normalized,
        languages, identifiers, source_ids, form, access_status, created_earliest, created_latest,
        published_earliest, published_latest, edition_count, document, tsv, doc_sha256, titles_normalized)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, search_tsv($17::jsonb), $18, $19)
     on conflict (work_id) do update set
        index_version = excluded.index_version, title = excluded.title,
        title_normalized = excluded.title_normalized, creators_normalized = excluded.creators_normalized,
        languages = excluded.languages, identifiers = excluded.identifiers, source_ids = excluded.source_ids,
        form = excluded.form, access_status = excluded.access_status,
        created_earliest = excluded.created_earliest, created_latest = excluded.created_latest,
        published_earliest = excluded.published_earliest, published_latest = excluded.published_latest,
        edition_count = excluded.edition_count, document = excluded.document, tsv = excluded.tsv,
        doc_sha256 = excluded.doc_sha256, titles_normalized = excluded.titles_normalized, built_at = now()
      where s.doc_sha256 is distinct from excluded.doc_sha256 or s.index_version <> excluded.index_version
     returning work_id`,
    [
      workId,
      SEARCH_INDEX_VERSION,
      d.title,
      built.titleNormalized,
      built.creatorsNormalized,
      d.languages,
      d.identifiers.map((i) => `${i.type}:${i.value}`),
      uniqueSorted(d.sources.map((s) => s.sourceId)),
      d.form,
      d.accessStatus,
      d.created?.earliest ?? null,
      d.created?.latest ?? null,
      d.published.earliest,
      d.published.latest,
      d.editions.length,
      JSON.stringify(d),
      JSON.stringify(built.parts),
      built.sha256,
      built.titlesNormalized,
    ],
  );
  return rows.length > 0 ? "written" : "unchanged";
}

/** The works whose documents an outbox event can change. */
export async function worksAffectedBy(sql: Sql, event: OutboxEvent): Promise<string[]> {
  const ids = async (text: string, params: unknown[]) =>
    (await sql.query<{ id: string | null }>(text, params)).rows.map((r) => r.id);
  let found: Array<string | null> = [];
  if (event.topic === "work.changed") {
    const p = event.payload;
    found = [event.aggregate_id, p.mergedId as string | undefined, p.survivorId as string | undefined].map(
      (x) => x ?? null,
    );
  } else if (event.topic === "rights.decided" || event.topic === "rights.revoked") {
    const id = event.aggregate_id;
    switch (event.aggregate_kind) {
      case "work":
        found = [id];
        break;
      case "edition":
        found = await ids("select work_id::text as id from edition where id = $1", [id]);
        break;
      case "source_record":
        found = await ids(
          `select work_id::text as id from source_record where id = $1
           union select e.work_id::text from source_record sr join edition e on e.id = sr.edition_id where sr.id = $1`,
          [id],
        );
        break;
      case "artifact":
        found = await ids(
          `select coalesce(a.work_id, e.work_id)::text as id
             from artifact a left join edition e on e.id = a.edition_id where a.id = $1`,
          [id],
        );
        break;
      default:
        throw new Error(`rights event for unknown object kind ${event.aggregate_kind}`);
    }
  } else if (event.topic === "source.changed") {
    found = await ids(
      `select work_id::text as id from source_record where source_id = $1 and work_id is not null
       union select e.work_id::text from source_record sr join edition e on e.id = sr.edition_id
        where sr.source_id = $1`,
      [event.aggregate_id],
    );
  }
  return uniqueSorted(found.filter((x): x is string => x !== null));
}

/**
 * Works whose rights may have changed by the passage of time since `from` (exclusive) up to `to`
 * (inclusive): a decision that expired, or a decision or revocation dated after it was recorded.
 */
async function worksWithRightsTimeChanges(sql: Sql, from: string, to: string): Promise<string[]> {
  const { rows } = await sql.query<{ id: string | null }>(
    `with d as (
       select * from rights_decision
        where (expires_at > $1 and expires_at <= $2) or (revoked_at > $1 and revoked_at <= $2)
           or (decided_at > $1 and decided_at <= $2))
     select d.work_id::text as id from d
     union select e.work_id::text from d join edition e on e.id = d.edition_id
     union select coalesce(sr.work_id, e2.work_id)::text from d join source_record sr on sr.id = d.source_record_id
                                                         left join edition e2 on e2.id = sr.edition_id
     union select coalesce(a.work_id, e3.work_id)::text from d join artifact a on a.id = d.artifact_id
                                                     left join edition e3 on e3.id = a.edition_id`,
    [from, to],
  );
  return uniqueSorted(rows.map((r) => r.id).filter((x): x is string => x !== null));
}

export interface SearchCycleResult {
  events: number;
  expiryWorks: number;
}

/** The drain's handler: one event in the drain's transaction, under the writer lock. */
const writeAffected = async (tx: Sql, event: OutboxEvent) => {
  const at = await lockSearchWriter(tx);
  const works = await worksAffectedBy(tx, event);
  for (const id of works) await writeSearchDocument(tx, id, at);
  if (event.topic.startsWith("rights.")) await purgeFederationCacheOf(tx, works);
  await tx.query("delete from search_read_time_event where event_id = $1", [event.id]);
};

/**
 * Deletes federation's cached answers for every identifier of `works` and their editions: after a
 * rights change, an identifier this library holds is not looked up elsewhere and nothing cached for
 * it may be served (founder decision on re-audit N4).
 */
async function purgeFederationCacheOf(tx: Sql, works: Iterable<string>): Promise<void> {
  const ids = [...works];
  if (ids.length === 0) return;
  await tx.query(
    `delete from federation_cache c
      using identifier i
      where c.lookup = i.type || ':' || i.value
        and (i.work_id = any($1::uuid[]) or i.edition_id in (select id from edition where work_id = any($1::uuid[])))`,
    [ids],
  );
}

/** Removes delivered events from the events the API applies before answering (migration 0011). */
async function clearReadTimeEvents(tx: Sql, ids: string[]): Promise<void> {
  if (ids.length > 0)
    await tx.query("delete from search_read_time_event where event_id = any($1::uuid[])", [ids]);
}

/**
 * Delivers up to `limit` pending events in one transaction: their receipts, and each affected
 * work's document rebuilt once (a harvest announces one work many times; rebuilding it per event
 * would cost O(events x editions)). Returns how many events were delivered.
 */
async function deliverBatch(db: Database, limit: number): Promise<number> {
  return db.transaction(async (tx) => {
    const at = await lockSearchWriter(tx);
    const { rows } = await tx.query<OutboxEvent>(
      `select e.id, e.seq::int as seq, e.topic, e.aggregate_kind, e.aggregate_id, e.payload, e.correlation_id
         from outbox_event e
        where e.topic = any($2)
          and not exists (select 1 from consumer_receipt r where r.consumer = $1 and r.event_id = e.id)
        order by e.seq limit $3`,
      [SEARCH_CONSUMER, SEARCH_TOPICS, limit],
    );
    const works = new Set<string>();
    const rightsWorks = new Set<string>();
    const delivered: string[] = [];
    for (const event of rows) {
      // A receipt another consumer process committed first means that process delivers the event.
      const r = await tx.query(
        "insert into consumer_receipt(consumer, event_id) values ($1, $2) on conflict do nothing returning event_id",
        [SEARCH_CONSUMER, event.id],
      );
      if (r.rows.length === 0) continue;
      delivered.push(event.id);
      for (const id of await worksAffectedBy(tx, event)) {
        works.add(id);
        if (event.topic.startsWith("rights.")) rightsWorks.add(id);
      }
    }
    for (const id of [...works].sort()) await writeSearchDocument(tx, id, at);
    await purgeFederationCacheOf(tx, rightsWorks);
    await clearReadTimeEvents(tx, delivered);
    return delivered.length;
  });
}

/**
 * Applies up to `limit` of the events the API applies before answering (rights decisions and
 * revocations, merges and splits; migration 0011), in one transaction under the writer lock, waiting
 * for the lock at most `waitMs`. An event already received but dead-lettered is applied too: it was
 * never applied. Returns how many were applied.
 */
async function deliverReadTimeEvents(db: Database, limit: number, waitMs: number): Promise<number> {
  return db.transaction(async (tx) => {
    const at = await lockSearchWriter(tx, waitMs);
    const { rows } = await tx.query<OutboxEvent>(
      `select e.id, e.seq::int as seq, e.topic, e.aggregate_kind, e.aggregate_id, e.payload, e.correlation_id
         from search_read_time_event p join outbox_event e on e.id = p.event_id
        order by p.seq limit $1`,
      [limit],
    );
    const works = new Set<string>();
    const rightsWorks = new Set<string>();
    for (const event of rows) {
      for (const id of await worksAffectedBy(tx, event)) {
        works.add(id);
        if (event.topic.startsWith("rights.")) rightsWorks.add(id);
      }
      await tx.query(
        `insert into consumer_receipt(consumer, event_id) values ($1, $2)
         on conflict (consumer, event_id) do update set outcome = 'processed', processed_at = now()`,
        [SEARCH_CONSUMER, event.id],
      );
    }
    for (const id of [...works].sort()) await writeSearchDocument(tx, id, at);
    await purgeFederationCacheOf(tx, rightsWorks);
    await clearReadTimeEvents(
      tx,
      rows.map((r) => r.id),
    );
    return rows.length;
  });
}

/**
 * One consumer cycle: delivers every pending event and then re-evaluates the works whose rights
 * changed by time since the previous cycle. A rights revocation is therefore reflected in the
 * documents by the end of the cycle that sees its event. Events are delivered in batches; a batch
 * that fails is retried one event at a time through the outbox's drain, which records the failure
 * and dead-letters an event that keeps failing (so one poison event cannot stop the consumer).
 */
export async function runSearchConsumerCycle(
  db: Database,
  options: { batch?: number; maxEvents?: number; now?: Date } = {},
): Promise<SearchCycleResult> {
  let events = 0;
  const maxEvents = options.maxEvents ?? Number.POSITIVE_INFINITY;
  for (;;) {
    const limit = Math.min(options.batch ?? 500, Math.max(1, maxEvents - events));
    let n: number;
    try {
      n = await deliverBatch(db, limit);
    } catch {
      // One event at a time; rights events, merges and splits are left for the next attempt and
      // the API's own delivery, never dead-lettered (re-audit N5).
      n = await drain(db, SEARCH_CONSUMER, [...DRAINABLE_TOPICS], writeAffected, { limit });
    }
    events += n;
    if (n === 0 || events >= maxEvents) break;
  }
  const expiryWorks = await timePass(db, options.now);
  return { events, expiryWorks };
}

/**
 * Re-evaluates the works whose rights changed by time since the last pass; returns how many. `at`
 * (tests) moves the end of the pass; rights are always evaluated at the writer lock's clock.
 */
async function timePass(db: Database, at?: Date, waitMs?: number): Promise<number> {
  return db.transaction(async (tx) => {
    const clock = await lockSearchWriter(tx, waitMs);
    const now = at ? at.toISOString() : clock;
    const state = await maybeOne<{ until: string }>(
      tx,
      "select expiries_checked_until::text as until from search_consumer_state where consumer = $1 for update",
      [SEARCH_CONSUMER],
    );
    // The first cycle starts from the epoch: a document built before then reflects any earlier change.
    const from = state?.until ?? "1970-01-01T00:00:00Z";
    const works = await worksWithRightsTimeChanges(tx, from, now);
    for (const id of works) await writeSearchDocument(tx, id, clock);
    await tx.query(
      `insert into search_consumer_state(consumer, expiries_checked_until) values ($1, $2)
       on conflict (consumer) do update set expiries_checked_until = greatest(search_consumer_state.expiries_checked_until, excluded.expiries_checked_until)`,
      [SEARCH_CONSUMER, now],
    );
    return works.length;
  });
}

/**
 * Applies every rights decision and revocation, merge and split recorded so far, and every rights
 * change by time up to now, to the search documents. The API calls it before answering a search or
 * a work page, so a revocation recorded before a request is never served by it (M03-end review
 * A-H1, founder decision: a consumer loop and a check at read time). When nothing is pending it
 * costs one read-only query of constant cost (migration 0011). Harvests and source policy changes
 * are left to the consumer loop. Raises RightsNotAppliedError when the changes cannot be applied
 * (an event that fails, or the writer lock not free within `waitMs`): the caller must then not
 * answer from the documents.
 */
export async function applyRecordedRightsChanges(
  db: Database,
  options: { batch?: number; waitMs?: number } = {},
): Promise<{ events: number; works: number }> {
  const pending = await one<{ events: boolean; timed: boolean }>(
    db,
    `with s as (select coalesce((select expiries_checked_until from search_consumer_state
                                  where consumer = $1), 'epoch'::timestamptz) as since)
     select exists (select 1 from search_read_time_event) as events,
            -- One range per indexed column (migration 0010), so each is an index scan, not a pass
            -- over every decision.
            exists (select 1 from rights_decision d
                     where d.expires_at > (select since from s) and d.expires_at <= now())
              or exists (select 1 from rights_decision d
                          where d.revoked_at > (select since from s) and d.revoked_at <= now())
              or exists (select 1 from rights_decision d
                          where d.decided_at > (select since from s) and d.decided_at <= now()) as timed`,
    [SEARCH_CONSUMER],
  );
  const waitMs = options.waitMs ?? READ_TIME_LOCK_WAIT_MS;
  try {
    let events = 0;
    if (pending.events)
      for (;;) {
        const n = await deliverReadTimeEvents(db, options.batch ?? 500, waitMs);
        events += n;
        if (n === 0) break;
      }
    const works = pending.timed ? await timePass(db, undefined, waitMs) : 0;
    return { events, works };
  } catch (e) {
    throw new RightsNotAppliedError(e);
  }
}

/**
 * Runs consumer cycles every `intervalMs`, one at a time, until stopped: harvests, source changes
 * and rights changes reach the documents without anyone running a cycle by hand (M03-end review
 * A-H1). A failed cycle is reported and the next one runs as usual.
 */
export function startSearchConsumerLoop(
  db: Database,
  options: { intervalMs?: number; onError?: (e: unknown) => void } = {},
): { stop: () => Promise<void> } {
  const intervalMs = options.intervalMs ?? 5000;
  let running: Promise<unknown> | null = null;
  const timer = setInterval(() => {
    if (running) return;
    running = runSearchConsumerCycle(db)
      .catch((e) => options.onError?.(e))
      .finally(() => {
        running = null;
      });
  }, intervalMs);
  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}

/** Hash of the whole document set: work ids and document hashes in work id order. */
export async function searchDocumentSetHash(sql: Sql): Promise<{ documents: number; sha256: string }> {
  const { rows } = await sql.query<{ work_id: string; doc_sha256: string; index_version: number }>(
    "select work_id::text, doc_sha256, index_version from search_document order by work_id",
  );
  return { documents: rows.length, sha256: sha256Json(rows) };
}

/**
 * Drops every search document and builds all of them again, in one transaction: readers see the
 * old set or the new one, never a mix. Recorded in search_index_build and the audit trail.
 */
export async function rebuildSearchDocuments(
  db: Database,
  actor: Actor,
): Promise<{ documents: number; sha256: string }> {
  authorize(actor, "search.rebuild");
  return db.transaction(async (tx) => {
    const at = await lockSearchWriter(tx);
    const started = (await one<{ now: Date }>(tx, "select clock_timestamp() as now")).now;
    await tx.query("delete from search_document");
    const { rows } = await tx.query<{ id: string }>(
      "select id::text from work where lifecycle = 'active' order by id",
    );
    for (const r of rows) await writeSearchDocument(tx, r.id, at);
    const set = await searchDocumentSetHash(tx);
    await tx.query(
      `insert into search_index_build(index_version, documents, set_sha256, started_at, finished_at)
       values ($1, $2, $3, $4, clock_timestamp())`,
      [SEARCH_INDEX_VERSION, set.documents, set.sha256, started],
    );
    await recordAudit(tx, {
      actor,
      action: "search.rebuild",
      objectKind: "search_index",
      objectId: String(SEARCH_INDEX_VERSION),
      after: set,
      details: { indexVersion: SEARCH_INDEX_VERSION, documents: set.documents, setSha256: set.sha256 },
    });
    return set;
  });
}
