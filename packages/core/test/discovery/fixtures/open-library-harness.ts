// Recorded Open Library fixtures and the contract harnesses built on them (M02-T04).
//
// RECORDED: files in ./open-library/ are real responses from openlibrary.org,
// fetched by tools/m02/ol-record.ts through the M02-T03 transport, with URL,
// retrieval time and the sha256 of the bytes received (also in
// verification/evidence/M02/ol-request-log.txt).
//
// SYNTHETIC: Open Library cannot be asked for a sparse, deleted or malformed record
// on demand, so the contract harnesses derive those variants from recorded bodies
// (or from Open Library's documented data model: /type/delete, /type/redirect). Each
// derived variant is marked SYNTHETIC where it is built. Complete records and listing
// entries are recorded data.
import { readdirSync, readFileSync } from "node:fs";
import type { RecordRef } from "../../../src/discovery/connector.ts";
import type { ContractHarness } from "../../../src/discovery/connector-contract.ts";
import {
  listingUrl,
  OpenLibraryConnector,
  type OpenLibraryScope,
  recordUrl,
} from "../../../src/discovery/connectors/open-library/connector.ts";
import { olidFromKey, olRef } from "../../../src/discovery/connectors/open-library/mapper.ts";
import type { FixtureTransport } from "../../../src/discovery/fixture-transport.ts";

export interface RecordedFixture {
  label: "RECORDED";
  source: string;
  url: string;
  final_url: string;
  retrieved_at: string;
  status: number;
  content_type: string | null;
  sha256: string;
  /** The response body exactly as received (UTF-8 text). */
  body: string;
}

const DIR = new URL("./open-library/", import.meta.url);

export function recordedNames(): string[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

export function loadRecorded(name: string): RecordedFixture {
  return JSON.parse(readFileSync(new URL(`${name}.json`, DIR), "utf8")) as RecordedFixture;
}

export function recordedBody(name: string): Record<string, unknown> {
  return JSON.parse(loadRecorded(name).body) as Record<string, unknown>;
}

/**
 * Same request? Path and limit must match; an absent offset is Open Library's default, 0
 * (some listings were recorded without the parameter the connector always sends).
 */
function sameRequest(a: string, b: string): boolean {
  const ua = new URL(a);
  const ub = new URL(b);
  const q = (u: URL) => `${u.searchParams.get("limit")}|${u.searchParams.get("offset") ?? "0"}`;
  return ua.origin === ub.origin && ua.pathname === ub.pathname && q(ua) === q(ub);
}

/** Serves a recorded response, byte for byte, at the URL the connector will request. */
export function serveRecorded(t: FixtureTransport, fx: RecordedFixture, asUrl: string = fx.url): void {
  if (!sameRequest(fx.url, asUrl)) throw new Error(`fixture ${fx.url} was not recorded for ${asUrl}`);
  t.set(asUrl, {
    status: fx.status,
    body: fx.body,
    contentType: fx.content_type,
    ...(fx.final_url !== fx.url ? { finalUrl: fx.final_url } : {}),
  });
}

export const HARNESS_PAGE_SIZE = 3;

function serveJson(t: FixtureTransport, url: string, value: unknown): void {
  t.set(url, { body: JSON.stringify(value, null, 2), contentType: "application/json" });
}

interface KindSetup {
  scope: OpenLibraryScope;
  /** Recorded listing whose entries feed the synthetic page wrappers. */
  listingEntries: () => Array<Record<string, unknown>>;
  listingField: "works" | "entries";
  listingKind: "work" | "edition";
  complete: () => {
    ref: RecordRef;
    fixture: RecordedFixture;
    body: Record<string, unknown>;
    recordedAsIs: boolean;
  };
  sparse: { body: Record<string, unknown>; omitted: Array<{ field: string; draftPath: string }> };
}

const EDITION = "OL25646536M"; // the 1687 first edition, recorded
const OTHER_EDITION = "OL7708128M"; // the 1966 California edition, recorded
const WORK = "OL104736W"; // the Principia work, recorded

const SETUPS: Record<"edition" | "work", KindSetup> = {
  edition: {
    scope: { editionsOf: WORK },
    listingEntries: () => recordedBody("principia-editions-1").entries as Array<Record<string, unknown>>,
    listingField: "entries",
    listingKind: "edition",
    complete: () => {
      const fixture = loadRecorded("edition-first-1687");
      return { ref: olRef("edition", EDITION), fixture, body: JSON.parse(fixture.body), recordedAsIs: true };
    },
    sparse: {
      // SYNTHETIC: the recorded 1687 edition reduced to key, type and title.
      body: {
        key: `/books/${EDITION}`,
        type: { key: "/type/edition" },
        title: "Philosophiae naturalis principia mathematica",
      },
      omitted: [
        { field: "works", draftPath: "works" },
        { field: "languages", draftPath: "languages" },
        { field: "publishers", draftPath: "publishers" },
        { field: "publish_date", draftPath: "published" },
      ],
    },
  },
  work: {
    scope: { subject: "incunabula" },
    listingEntries: () => recordedBody("subject-incunabula").works as Array<Record<string, unknown>>,
    listingField: "works",
    listingKind: "work",
    complete: () => {
      // SYNTHETIC: the recorded Principia work has no first_publish_date; the contract's
      // "complete record" needs every core field, so "1687" is added here.
      const fixture = loadRecorded("principia-work");
      const body = { ...JSON.parse(fixture.body), first_publish_date: "1687" };
      return { ref: olRef("work", WORK), fixture, body, recordedAsIs: false };
    },
    sparse: {
      // SYNTHETIC: a work with no authors, subjects or date (no such real work was found:
      // verification/evidence/M02/ol-no-author-search.txt).
      body: {
        key: `/works/${WORK}`,
        type: { key: "/type/work" },
        title: "Philosophiae naturalis principia mathematica",
      },
      omitted: [
        { field: "authors", draftPath: "creators" },
        { field: "subjects", draftPath: "subjects" },
        { field: "first_publish_date", draftPath: "created" },
      ],
    },
  },
};

export function openLibraryHarness(kind: "edition" | "work"): ContractHarness<OpenLibraryScope> {
  const s = SETUPS[kind];
  const recordKind = kind;
  const ref = (id: string) => olRef(recordKind, id);
  const target = recordKind === "edition" ? EDITION : WORK;
  const deletedId = recordKind === "edition" ? "OL22175933M" : "OL2821504W";
  const malformedId = recordKind === "edition" ? "OL49359454M" : "OL813733W";
  const typeKey = recordKind === "edition" ? "/type/edition" : "/type/work";
  return {
    connect: (t: FixtureTransport) => new OpenLibraryConnector(t, { pageSize: HARNESS_PAGE_SIZE }),
    scope: s.scope,
    pageSize: HARNESS_PAGE_SIZE,
    seedListing(t, total) {
      // SYNTHETIC page wrappers around recorded entries (any offset answers, empty past the end).
      const entries = s.listingEntries().slice(0, total);
      if (entries.length < total) throw new Error(`only ${entries.length} recorded entries`);
      for (let offset = 0; offset <= total + HARNESS_PAGE_SIZE + 1; offset++)
        serveJson(t, listingUrl(s.scope, offset, HARNESS_PAGE_SIZE), {
          [s.listingField]: entries.slice(offset, offset + HARNESS_PAGE_SIZE),
        });
      return entries.map((e) => olRef(s.listingKind, olidFromKey(s.listingKind, e.key) as string));
    },
    seedRecord(t, extra) {
      const c = s.complete();
      if (!extra && c.recordedAsIs) serveRecorded(t, c.fixture, recordUrl(c.ref));
      else serveJson(t, recordUrl(c.ref), extra ? { ...c.body, [extra.name]: extra.value } : c.body);
      return c.ref;
    },
    seedSparseRecord(t) {
      serveJson(t, recordUrl(ref(target)), s.sparse.body);
      return { ref: ref(target), omitted: s.sparse.omitted };
    },
    deletedForms: ["http_404", "http_410", "type_delete", "type_redirect", "http_redirect"],
    seedDeleted(t, form) {
      const url = recordUrl(ref(deletedId));
      const other = recordKind === "edition" ? OTHER_EDITION : "OL66554W";
      if (form === "http_404") t.set(url, { status: 404, body: "not found" });
      else if (form === "http_410") t.set(url, { status: 410, body: "gone" });
      // SYNTHETIC, from Open Library's data model (not yet observed live).
      else if (form === "type_delete")
        serveJson(t, url, {
          key: `/${recordKind === "edition" ? "books" : "works"}/${deletedId}`,
          type: { key: "/type/delete" },
        });
      else if (form === "type_redirect")
        serveJson(t, url, {
          key: `/${recordKind === "edition" ? "books" : "works"}/${deletedId}`,
          type: { key: "/type/redirect" },
          location: `/${recordKind === "edition" ? "books" : "works"}/${other}`,
        });
      // SYNTHETIC: an HTTP redirect the transport followed (Open Library redirects /isbn/ → /books/, recorded).
      else t.set(url, { finalUrl: recordUrl(ref(other)), body: JSON.stringify({ key: other }) });
      return {
        ref: ref(deletedId),
        redirectTo: form.startsWith("http_4") || form === "type_delete" ? null : ref(other),
      };
    },
    malformedForms: [
      "invalid_json",
      "invalid_utf8",
      "not_an_object",
      "title_not_string",
      "key_mismatch",
      "type_mismatch",
      "redirect_without_location",
      "empty_body",
    ],
    seedMalformed(t, form) {
      // SYNTHETIC malformed bodies.
      const url = recordUrl(ref(malformedId));
      const key = `/${recordKind === "edition" ? "books" : "works"}/${malformedId}`;
      if (form === "invalid_json")
        t.set(url, { body: `{"key": "${key}", "title": `, contentType: "application/json" });
      else if (form === "invalid_utf8") t.set(url, { body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]) });
      else if (form === "not_an_object") serveJson(t, url, [key]);
      else if (form === "title_not_string") serveJson(t, url, { key, type: { key: typeKey }, title: 42 });
      else if (form === "key_mismatch")
        serveJson(t, url, { key: `${key}9`, type: { key: typeKey }, title: "Other" });
      else if (form === "type_mismatch")
        serveJson(t, url, { key, type: { key: "/type/author" }, title: "Wrong type" });
      else if (form === "redirect_without_location")
        serveJson(t, url, { key, type: { key: "/type/redirect" } });
      else t.set(url, { body: "" });
      return ref(malformedId);
    },
    seedHealthy(t) {
      serveRecorded(t, loadRecorded("principia-work"));
    },
  };
}
