// Open Library record mapping (M02-T04; AX-035.02, AX-026.02).
//
// Pure functions from an Open Library JSON record (work, edition or author) to a
// canonical draft. Rules:
//   - Nothing is guessed. An omitted core field gives null/empty plus a
//     missing_field issue; an unusable value gives null plus an issue.
//   - A source field is "consumed" only when the draft represents it completely.
//     Every other field, including any field the mapper had to drop a value from,
//     is kept verbatim in `unmapped`. With the retained raw payload this makes the
//     mapping lossless (author records excepted: see minimiseAuthor).
//   - ISBN, OCLC, LCCN and Internet Archive identifiers are edition identifiers
//     and are only ever read from edition records.
import { type HistoricalDate, parseHistoricalDate } from "../../../catalogue/historical-date.ts";
import { type IdentifierType, normalizeIdentifier } from "../../../catalogue/identifiers.ts";
import type {
  AgentDraft,
  CanonicalDraft,
  EditionDraft,
  ExternalRef,
  IdentifierDraft,
  MappingIssue,
  MapResult,
  RecordKind,
  RecordRef,
  SourcePayload,
  WorkDraft,
} from "../../connector.ts";
import { OL_ORIGIN } from "./endpoints.ts";

export const OLID: Readonly<Record<RecordKind, RegExp>> = {
  work: /^OL[1-9]\d*W$/,
  edition: /^OL[1-9]\d*M$/,
  agent: /^OL[1-9]\d*A$/,
};
export const KEY_PREFIX: Readonly<Record<RecordKind, string>> = {
  work: "/works/",
  edition: "/books/",
  agent: "/authors/",
};
export const TYPE_KEY: Readonly<Record<RecordKind, string>> = {
  work: "/type/work",
  edition: "/type/edition",
  agent: "/type/author",
};
const OLID_TYPE: Readonly<Record<RecordKind, IdentifierType>> = {
  work: "olid_work",
  edition: "olid_edition",
  agent: "olid_author",
};

/** Ref for an Open Library id; `url` is the human-facing record page (attribution, AX-035.02). */
export function olRef(kind: RecordKind, olid: string): RecordRef {
  return { kind, externalId: olid, url: `${OL_ORIGIN}${KEY_PREFIX[kind]}${olid}` };
}

/** "/works/OL1W" → "OL1W" when `key` is a well-formed key of that kind; otherwise null. */
export function olidFromKey(kind: RecordKind, key: unknown): string | null {
  if (typeof key !== "string" || !key.startsWith(KEY_PREFIX[kind])) return null;
  const id = key.slice(KEY_PREFIX[kind].length);
  return OLID[kind].test(id) ? id : null;
}

/** The record type key ("/type/work"); Open Library writes it as {key} or, in older records, as a string. */
export function typeKey(o: Record<string, unknown>): string | null {
  const t = o.type;
  if (typeof t === "string") return t;
  if (t && typeof t === "object" && typeof (t as { key?: unknown }).key === "string")
    return (t as { key: string }).key;
  return null;
}

// ───────────── Personal-data minimisation (policy review §3.2) ─────────────

/**
 * Author fields bibliographic identity needs (policy review §3.2: name, key, life dates
 * as published, external identifiers) plus record bookkeeping. Everything else
 * (biography, photos, links, Wikipedia, location...) is withheld at fetch time and
 * never stored. This is an allowlist so new personal fields are withheld by default.
 */
export const AUTHOR_FIELDS_KEPT: ReadonlySet<string> = new Set([
  "key",
  "type",
  "name",
  "personal_name",
  "fuller_name",
  "alternate_names",
  "title",
  "birth_date",
  "death_date",
  "date",
  "entity_type",
  "remote_ids",
  "created",
  "last_modified",
  "revision",
  "latest_revision",
]);

/** Names (never values) of author fields withheld by minimiseAuthor, kept so schema drift stays visible. */
export const WITHHELD_FIELDS = "alexandria:withheld";

export function minimiseAuthor(o: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  const withheld: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (AUTHOR_FIELDS_KEPT.has(k)) kept[k] = v;
    else withheld.push(k);
  }
  if (withheld.length > 0) kept[WITHHELD_FIELDS] = withheld.sort();
  return kept;
}

// ───────────── Mapping ─────────────

/** Cataloguers' placeholders meaning "no publisher stated"; they are not publisher names. */
const PUBLISHER_PLACEHOLDER =
  /^\[?(?:s\.\s?n\.?|sine nomine|publisher not identified|unknown publisher|publisher unknown|n\.\s?p\.?)\]?\.?$/i;

const CONTRIBUTOR_ROLES: ReadonlySet<string> = new Set(["translator", "editor", "illustrator"]);

const LANGUAGE = /^\/languages\/([a-z]{3})$/;

type Rejected = Extract<MapResult, { status: "rejected" }>;

class Reader {
  readonly o: Record<string, unknown>;
  readonly issues: MappingIssue[] = [];
  /** Source fields the draft represents completely. */
  readonly consumed = new Set<string>();

  constructor(o: Record<string, unknown>) {
    this.o = o;
  }

  /** Optional trimmed string; `core` fields report missing_field when absent. */
  text(field: string, core: boolean): string | null {
    const v = this.o[field];
    if (v === undefined || v === null) {
      if (core) this.issues.push({ code: "missing_field", field });
      return null;
    }
    if (typeof v !== "string" || v.trim() === "") {
      this.issues.push({ code: "invalid_value", field, detail: "not a non-empty string" });
      return null;
    }
    this.consumed.add(field);
    return v.trim();
  }

  /** Array field as a list; missing or empty is reported for `core` fields and yields []. */
  list(field: string, core: boolean): unknown[] | null {
    const v = this.o[field];
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) {
      if (core) this.issues.push({ code: "missing_field", field });
      if (Array.isArray(v)) this.consumed.add(field); // an empty list loses nothing
      return null;
    }
    if (!Array.isArray(v)) {
      this.issues.push({ code: "invalid_value", field, detail: "not an array" });
      return null;
    }
    return v;
  }

  /** Marks `field` consumed when no element was dropped; otherwise records why it stays unmapped. */
  settle(field: string, dropped: number, detail: string): void {
    if (dropped === 0) this.consumed.add(field);
    else this.issues.push({ code: "invalid_value", field, detail: `${dropped} ${detail}` });
  }

  strings(field: string, core: boolean): string[] {
    const v = this.list(field, core);
    if (v === null) return [];
    const out = v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
    this.settle(field, v.length - out.length, "element(s) not non-empty strings");
    return dedupe(out);
  }

  /** [{key: "/languages/lat"}] → ["lat"]. */
  languages(field: string, core: boolean): string[] {
    const v = this.list(field, core);
    if (v === null) return [];
    const out: string[] = [];
    for (const x of v) {
      const m = LANGUAGE.exec(String((x as { key?: unknown } | null)?.key ?? ""));
      if (m?.[1]) out.push(m[1]);
    }
    this.settle(field, v.length - out.length, "element(s) not {key: /languages/xxx}");
    return dedupe(out);
  }

  date(field: string, core: boolean): HistoricalDate | null {
    const raw = this.o[field];
    const s = this.text(field, core);
    if (s === null) return null;
    try {
      return parseHistoricalDate(raw as string);
    } catch (e) {
      this.consumed.delete(field); // the draft holds null; the source text stays in unmapped
      this.issues.push({ code: "unparsed_date", field, detail: (e as Error).message });
      return null;
    }
  }

  /** Identifier values from a string or string[] field; invalid values are dropped and reported. */
  identifiers(field: string, type: IdentifierType, into: IdentifierDraft[]): void {
    const v = this.o[field];
    if (v === undefined || v === null) return;
    const values = typeof v === "string" ? [v] : Array.isArray(v) ? v : null;
    if (values === null) {
      this.issues.push({ code: "invalid_value", field, detail: "not a string or array" });
      return;
    }
    let dropped = 0;
    for (const raw of values) {
      try {
        if (typeof raw !== "string") throw new Error("not a string");
        addIdentifier(into, type, normalizeIdentifier(type, raw));
      } catch (e) {
        dropped++;
        this.issues.push({ code: "invalid_identifier", field, detail: (e as Error).message });
      }
    }
    if (dropped === 0) this.consumed.add(field);
  }

  unmapped(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    // defineProperty, not assignment: a "__proto__" key from the source is kept as data, not a prototype.
    for (const [k, v] of Object.entries(this.o))
      if (!this.consumed.has(k))
        Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
    return out;
  }
}

function dedupe(xs: string[]): string[] {
  return [...new Set(xs)];
}

function addIdentifier(into: IdentifierDraft[], type: IdentifierType, value: string): void {
  if (!into.some((i) => i.type === type && i.value === value)) into.push({ type, value });
}

function rejected(ref: RecordRef, reason: Rejected["reason"], issue: MappingIssue): Rejected {
  return { status: "rejected", ref, reason, issues: [issue] };
}

/** Maps one Open Library record. Pure and synchronous. */
export function mapOpenLibrary(payload: SourcePayload): MapResult {
  const { ref } = payload;
  const body = payload.body;
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return rejected(ref, "malformed", { code: "invalid_value", field: "", detail: "body is not an object" });
  const o = body as Record<string, unknown>;

  const type = typeKey(o);
  const kindOfType = (Object.keys(TYPE_KEY) as RecordKind[]).find((k) => TYPE_KEY[k] === type);
  if (kindOfType === undefined)
    return rejected(ref, "unsupported_kind", { code: "invalid_value", field: "type", detail: String(type) });
  if (kindOfType !== ref.kind)
    return rejected(ref, "malformed", {
      code: "invalid_value",
      field: "type",
      detail: `${type} record for a ${ref.kind} ref`,
    });
  if (olidFromKey(ref.kind, o.key) !== ref.externalId)
    return rejected(ref, "malformed", {
      code: "invalid_value",
      field: "key",
      detail: `expected ${KEY_PREFIX[ref.kind]}${ref.externalId}`,
    });

  const titleField = ref.kind === "agent" ? "name" : "title";
  const title = o[titleField];
  if (title === undefined || title === null)
    return rejected(ref, "missing_required", { code: "missing_field", field: titleField });
  if (typeof title !== "string" || title.trim() === "")
    return rejected(ref, "malformed", {
      code: "invalid_value",
      field: titleField,
      detail: "not a non-empty string",
    });

  const r = new Reader(o);
  r.consumed.add("key");
  r.consumed.add("type");
  const identifiers: IdentifierDraft[] = [{ type: OLID_TYPE[ref.kind], value: ref.externalId }];
  let draft: CanonicalDraft;
  if (ref.kind === "work") draft = mapWork(r, identifiers);
  else if (ref.kind === "edition") draft = mapEdition(r, identifiers);
  else draft = mapAgent(r, identifiers);
  return { status: "mapped", ref, draft, unmapped: r.unmapped(), issues: r.issues };
}

function mapWork(r: Reader, identifiers: IdentifierDraft[]): WorkDraft {
  const title = r.text("title", true) as string;
  const subtitle = r.text("subtitle", false);
  const created = r.date("first_publish_date", true);
  const creators: WorkDraft["creators"] = [];
  const authors = r.list("authors", true);
  if (authors !== null) {
    let partial = 0;
    for (const a of authors) {
      const entry = (a ?? {}) as Record<string, unknown>;
      const id = olidFromKey("agent", (entry.author as { key?: unknown } | null | undefined)?.key);
      const role =
        typeof entry.type === "string" ? entry.type : (entry.type as { key?: unknown } | undefined)?.key;
      const extra = Object.keys(entry).filter((k) => k !== "author" && k !== "type");
      if (id === null) {
        partial++;
        continue;
      }
      // Any role other than the plain author role, or extra keys, keeps the whole field in unmapped.
      if ((role !== undefined && role !== "/type/author_role") || extra.length > 0) partial++;
      // Only a plain author entry becomes a creator: another role is not stated as "author" (Doc V,
      // no fabrication); it stays in unmapped with the issue.
      if (role !== undefined && role !== "/type/author_role") continue;
      if (!creators.some((c) => c.ref.externalId === id))
        creators.push({ ref: { kind: "agent", externalId: id }, role: "author" });
    }
    r.settle("authors", partial, "author entries not represented exactly");
  }
  return {
    kind: "work",
    title,
    subtitle,
    // Open Library works carry no language; languages are stated on editions.
    originalLanguage: null,
    created,
    creators,
    identifiers,
    subjects: r.strings("subjects", true),
  };
}

function mapEdition(r: Reader, identifiers: IdentifierDraft[]): EditionDraft {
  const title = r.text("title", true) as string;
  const subtitle = r.text("subtitle", false);
  const editionStatement = r.text("edition_name", false);
  const published = r.date("publish_date", true);

  const works: ExternalRef[] = [];
  const ws = r.list("works", true);
  if (ws !== null) {
    let dropped = 0;
    for (const w of ws) {
      const id = olidFromKey("work", (w as { key?: unknown } | null)?.key);
      if (id === null) dropped++;
      else if (!works.some((x) => x.externalId === id)) works.push({ kind: "work", externalId: id });
    }
    r.settle("works", dropped, "element(s) not {key: /works/OL…W}");
  }

  const publishers: string[] = [];
  const ps = r.list("publishers", true);
  if (ps !== null) {
    let dropped = 0;
    for (const p of ps) {
      if (typeof p === "string" && p.trim() !== "" && !PUBLISHER_PLACEHOLDER.test(p.trim()))
        publishers.push(p.trim());
      else dropped++;
    }
    r.settle("publishers", dropped, "placeholder or empty publisher value(s)");
  }

  const contributors: EditionDraft["contributors"] = [];
  const cs = r.list("contributors", false);
  if (cs !== null) {
    let partial = 0;
    for (const c of cs) {
      const entry = (c ?? {}) as Record<string, unknown>;
      const name = typeof entry.name === "string" && entry.name.trim() !== "" ? entry.name.trim() : null;
      const stated = typeof entry.role === "string" ? entry.role.trim().toLowerCase() : null;
      const known = stated !== null && CONTRIBUTOR_ROLES.has(stated);
      const extra = Object.keys(entry).filter((k) => k !== "name" && k !== "role");
      if (name === null) {
        partial++;
        continue;
      }
      if (!known || extra.length > 0) partial++;
      contributors.push({
        ref: null,
        name,
        role: known ? (stated as "translator" | "editor" | "illustrator") : "contributor",
      });
    }
    r.settle("contributors", partial, "contributor entries not represented exactly");
  }

  r.identifiers("isbn_10", "isbn10", identifiers);
  r.identifiers("isbn_13", "isbn13", identifiers);
  r.identifiers("oclc_numbers", "oclc", identifiers);
  r.identifiers("oclc_number", "oclc", identifiers); // a variant spelling seen in real records
  r.identifiers("lccn", "lccn", identifiers);
  r.identifiers("ocaid", "ia", identifiers);

  return {
    kind: "edition",
    works,
    title,
    subtitle,
    editionStatement,
    languages: r.languages("languages", true),
    publishers: dedupe(publishers),
    published,
    contributors,
    translatedFrom: r.languages("translated_from", false),
    identifiers,
  };
}

function mapAgent(r: Reader, identifiers: IdentifierDraft[]): AgentDraft {
  const name = r.text("name", true) as string;
  const born = r.date("birth_date", true);
  const died = r.date("death_date", true);
  // Only the source's own statement decides person vs organisation.
  const entity = r.o.entity_type;
  const agentKind = entity === "person" ? "person" : entity === "org" ? "organization" : "unknown";
  if (agentKind !== "unknown") r.consumed.add("entity_type");
  const remote = r.o.remote_ids;
  if (remote && typeof remote === "object" && !Array.isArray(remote)) {
    const wikidata = (remote as Record<string, unknown>).wikidata;
    if (typeof wikidata === "string") {
      try {
        addIdentifier(identifiers, "wikidata", normalizeIdentifier("wikidata", wikidata));
      } catch (e) {
        r.issues.push({
          code: "invalid_identifier",
          field: "remote_ids.wikidata",
          detail: (e as Error).message,
        });
      }
    }
    // remote_ids also holds VIAF, ISNI and others with no canonical type yet: it stays in unmapped.
  }
  return { kind: "agent", name, agentKind, born, died, identifiers };
}
