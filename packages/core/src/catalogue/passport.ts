// M03-T05 Knowledge Passport subset for the work page (AX-024.02): a user-facing and machine-readable
// view generated from the normalised records, never stored separately.
//
// It is read from the work's derived search document (so it shows only what may be indexed: rights
// are applied field by field there, ADR-006), the source records the document lists (retrieval time
// and the hash of the bytes received), the work's domains and current assessments, and the work's
// rights evaluated for every action. Missing information is explicit: every optional field is either
// { status: "known", value } or { status: <why it is missing>, note }, never a silent null. Raw
// source payloads, private contributor details and restricted source records are never included.
import { evaluateRights, RIGHTS_ACTIONS, type RightsAction, type RightsReason } from "../admission/rights.ts";
import type { Sql } from "../platform/db.ts";
import type { SearchDocument } from "../search/documents.ts";
import { keyYear } from "./historical-date.ts";

export const PASSPORT_VERSION = 1;

/** Why a field has no value. */
export type MissingReason =
  | "unknown" // the sources do not state it
  | "not_assessed" // nobody has assessed it yet
  | "not_held" // this library holds no content for it
  | "not_yet_available"; // the library cannot provide it yet (feature not built)

export type Field<T> = { status: "known"; value: T } | { status: MissingReason; note: string };

const known = <T>(value: T): Field<T> => ({ status: "known", value });
const missing = <T>(status: MissingReason, note: string): Field<T> => ({ status, note });
const orUnknown = <T>(value: T | null | undefined, note: string): Field<T> =>
  value === null || value === undefined || (Array.isArray(value) && value.length === 0)
    ? missing("unknown", note)
    : known(value);

export interface PassportDate {
  /** The statement as the source gave it. */
  text: string | null;
  earliest_year: number | null;
  latest_year: number | null;
  precision: string | null;
  circa: boolean;
}

export interface PassportEdition {
  title: string;
  language: Field<string>;
  publisher: Field<string>;
  edition_statement: Field<string>;
  relation_to_original: string;
  translated_from: Field<string>;
  published: Field<PassportDate>;
  identifiers: Array<{ type: string; value: string }>;
  contributors: Array<{ name: string; role: string }>;
}

export interface PassportSource {
  source_id: string;
  source_name: string;
  external_id: string;
  record_kind: string;
  /** The source's own page for the record. */
  url: string | null;
  /** When the record was retrieved from the source. */
  retrieved_at: string;
  /** sha256 of the bytes received from the source. */
  record_sha256: string;
  connector_version: string;
  state: string;
}

export interface WorkPassport {
  passport_version: number;
  work_id: string;
  title: string;
  original_title: Field<string>;
  creators: Field<Array<{ name: string; role: string }>>;
  domains: Field<Array<{ code: string; label: string; assigned_by: string }>>;
  form: Field<string>;
  original_language: Field<string>;
  created: Field<PassportDate>;
  languages: Field<string[]>;
  editions: PassportEdition[];
  identifiers: Array<{ type: string; value: string }>;
  sources: PassportSource[];
  /**
   * True when some of the work's source records are not listed because they may not be indexed: the
   * page must not then say the work has no outside source (M03-end review B-M1).
   */
  sources_withheld: boolean;
  /** The work's rights for every action, as evaluated now with no jurisdiction (any denial applies). */
  rights: Array<{ action: RightsAction; allowed: boolean; basis: RightsReason }>;
  access_status: { value: SearchDocument["accessStatus"]; note: string };
  content_hashes: Field<string[]>;
  related_works: Field<string[]>;
  citations: Field<string[]>;
  assessments: Field<
    Array<{ dimension: string; value: string; rationale: string; assessor_kind: string; assessed_at: string }>
  >;
  preservation_priority: Field<{ value: string; rationale: string; assessed_at: string }>;
}

export type PassportLookup =
  | { kind: "found"; passport: WorkPassport }
  | { kind: "merged"; into: string }
  | { kind: "not_found" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type DocDate = SearchDocument["created"];

function date(d: DocDate): Field<PassportDate> {
  if (!d || (d.earliest === null && d.latest === null && !d.text))
    return missing("unknown", "The sources do not state a date.");
  return known({
    text: d.text,
    earliest_year: d.earliest === null ? null : keyYear(d.earliest),
    latest_year: d.latest === null ? null : keyYear(d.latest),
    precision: d.precision,
    circa: d.circa === true,
  });
}

const ACCESS_NOTE: Record<SearchDocument["accessStatus"], string> = {
  metadata_only: "This library holds a description of the work, not the work itself.",
  unknown: "Whether the work can be read here has not been determined.",
};

/** The work's passport, or why there is none: unknown, not indexable, or merged into another work. */
export async function workPassport(sql: Sql, workId: string): Promise<PassportLookup> {
  if (!UUID.test(workId)) return { kind: "not_found" };
  return sql.transaction(async (tx) => {
    await tx.exec("set transaction read only");
    const { rows } = await tx.query<{ document: SearchDocument }>(
      "select document from search_document where work_id = $1",
      [workId],
    );
    const doc = rows[0]?.document;
    if (!doc) {
      // A merged work points to the work it now lives in, following later merges, but only when that
      // work is itself shown: otherwise the answer would confirm a work search does not show, and name
      // its survivor (M03-end review A-L4).
      let into: string | null = workId;
      for (let hop = 0; hop < 32 && into; hop++) {
        const w: { rows: Array<{ merged_into: string | null; shown: boolean }> } = await tx.query<{
          merged_into: string | null;
          shown: boolean;
        }>(
          `select merged_into::text,
                  exists (select 1 from search_document d where d.work_id = work.id) as shown
             from work where id = $1`,
          [into],
        );
        const row: { merged_into: string | null; shown: boolean } | undefined = w.rows[0];
        if (!row) return { kind: "not_found" };
        if (into !== workId && row.shown) return { kind: "merged", into };
        into = row.merged_into;
      }
      return { kind: "not_found" };
    }

    const pairs = doc.sources;
    const sourceRows =
      pairs.length === 0
        ? []
        : (
            await tx.query<{
              source_id: string;
              source_name: string;
              external_id: string;
              observed_at: Date | string;
              raw_sha256: string;
              connector_version: string;
              state: string;
            }>(
              `select r.source_id, s.name as source_name, r.external_id, r.observed_at, r.raw_sha256,
                      r.connector_version, r.state
                 from source_record r
                 join source s on s.id = r.source_id
                 join unnest($1::text[], $2::text[]) as p(source_id, external_id)
                   on r.source_id = p.source_id and r.external_id = p.external_id`,
              [pairs.map((p) => p.sourceId), pairs.map((p) => p.externalId)],
            )
          ).rows;
    const byKey = new Map(sourceRows.map((r) => [`${r.source_id} ${r.external_id}`, r]));
    const sources: PassportSource[] = [];
    for (const p of pairs) {
      const r = byKey.get(`${p.sourceId} ${p.externalId}`);
      if (!r) continue;
      sources.push({
        source_id: p.sourceId,
        source_name: r.source_name,
        external_id: p.externalId,
        record_kind: p.recordKind,
        url: p.url,
        retrieved_at: new Date(r.observed_at).toISOString(),
        record_sha256: r.raw_sha256,
        connector_version: r.connector_version,
        state: r.state,
      });
    }

    const domains = (
      await tx.query<{ code: string; label: string; assigned_by: string }>(
        `select d.domain_code as code, k.label, d.assigned_by
           from work_domain d join knowledge_domain k on k.code = d.domain_code
          where d.work_id = $1 order by d.domain_code`,
        [workId],
      )
    ).rows;
    const assessed = (
      await tx.query<{
        dimension: string;
        value: string;
        rationale: string;
        assessor_kind: string;
        assessed_at: Date | string;
      }>(
        `select dimension, value, rationale, assessor_kind, assessed_at from work_assessment
          where work_id = $1 and superseded_by is null order by dimension, assessed_at`,
        [workId],
      )
    ).rows.map((a) => ({ ...a, assessed_at: new Date(a.assessed_at).toISOString() }));
    const priority = assessed.find((a) => a.dimension === "preservation_priority");
    const others = assessed.filter((a) => a.dimension !== "preservation_priority");

    const rights = [];
    for (const action of RIGHTS_ACTIONS) {
      const e = await evaluateRights(tx, { kind: "work", id: workId }, action);
      rights.push({ action, allowed: e.allowed, basis: e.reason });
    }

    const passport: WorkPassport = {
      passport_version: PASSPORT_VERSION,
      work_id: workId,
      title: doc.title,
      original_title: orUnknown(doc.originalTitle, "The sources do not state an original title."),
      creators: orUnknown(doc.creators, "The sources do not name a creator."),
      domains:
        domains.length > 0
          ? known(domains)
          : missing("not_assessed", "No knowledge domain has been assigned."),
      form:
        doc.form === "unknown"
          ? missing("unknown", "The sources do not state what kind of work this is.")
          : known(doc.form),
      original_language: orUnknown(doc.originalLanguage, "The sources do not state the original language."),
      created: date(doc.created),
      languages: orUnknown(doc.languages, "No edition states a language."),
      editions: doc.editions.map((e) => ({
        title: e.title,
        language: orUnknown(e.language, "Not stated."),
        publisher: orUnknown(e.publisher, "Not stated."),
        edition_statement: orUnknown(e.editionStatement, "Not stated."),
        relation_to_original: e.relationToOriginal,
        translated_from: orUnknown(e.translatedFrom, "Not stated."),
        published: date(e.published),
        identifiers: e.identifiers,
        contributors: e.contributors,
      })),
      identifiers: doc.identifiers,
      sources,
      sources_withheld: doc.sourcesWithheld === true,
      rights,
      access_status: { value: doc.accessStatus, note: ACCESS_NOTE[doc.accessStatus] },
      content_hashes: missing(
        "not_held",
        "No content of this work is stored here, so there is nothing to hash.",
      ),
      related_works: missing("not_yet_available", "Related works are not recorded yet."),
      citations: missing("not_yet_available", "Citations are not recorded yet."),
      assessments:
        others.length > 0 ? known(others) : missing("not_assessed", "This work has not been assessed."),
      preservation_priority: priority
        ? known({ value: priority.value, rationale: priority.rationale, assessed_at: priority.assessed_at })
        : missing("not_assessed", "No preservation priority has been assigned."),
    };
    return { kind: "found", passport };
  });
}
