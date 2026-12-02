// M02-T05 harvest fixtures: every RECORDED Open Library response served at the URL
// the connector requests, and Open Library approved exactly as the registry's
// founder-approved envelope states (operations/source-registry.yaml).
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { RecordKind } from "../../../src/discovery/connector.ts";
import {
  listingUrl,
  OpenLibraryConnector,
  type OpenLibraryScope,
} from "../../../src/discovery/connectors/open-library/connector.ts";
import { olRef } from "../../../src/discovery/connectors/open-library/mapper.ts";
import { FixtureTransport } from "../../../src/discovery/fixture-transport.ts";
import type { HarvestSource } from "../../../src/discovery/harvest.ts";
import { dailyQuotaHook } from "../../../src/discovery/request-quota.ts";
import { approveSource, importRegistry } from "../../../src/discovery/source-registry.ts";
import { loadActor } from "../../../src/identity/authz.ts";
import type { Sql } from "../../../src/platform/db.ts";
import { loadRecorded, recordedNames, serveRecorded } from "./open-library-harness.ts";

/**
 * All recorded fixtures; listings keyed by the connector's limit/offset form. Given `db`, every
 * request reserves a unit of Open Library's daily quota first, as transportForSource does.
 */
export function recordedTransport(db?: Sql): FixtureTransport {
  const t = new FixtureTransport(undefined, db ? dailyQuotaHook(db, "open-library") : undefined);
  for (const name of recordedNames()) {
    const fx = loadRecorded(name);
    const u = new URL(fx.url);
    const limit = Number(u.searchParams.get("limit") ?? 50);
    const offset = Number(u.searchParams.get("offset") ?? 0);
    const subject = /^\/subjects\/([a-z0-9_]+)\.json$/.exec(u.pathname)?.[1];
    const editionsOf = /^\/works\/(OL\d+W)\/editions\.json$/.exec(u.pathname)?.[1];
    if (subject) serveRecorded(t, fx, listingUrl({ subject }, offset, limit));
    else if (editionsOf) serveRecorded(t, fx, listingUrl({ editionsOf }, offset, limit));
    else if (!u.pathname.startsWith("/isbn/")) serveRecorded(t, fx);
  }
  return t;
}

export function openLibrarySource(t: FixtureTransport): HarvestSource<OpenLibraryScope> {
  return {
    connector: new OpenLibraryConnector(t),
    workListing: (subject) => ({ subject }),
    editionListing: (editionsOf) => ({ editionsOf }),
    ref: (kind: RecordKind, id: string) => olRef(kind, id),
  };
}

interface RegistryEntry {
  name: string;
  policy_review: {
    reviewed_on: string;
    prepared_by: string;
    approved_by: string;
    policy_urls: Array<{ url: string }>;
    proposed_envelope: {
      permitted_operations: Array<"discover" | "index_metadata">;
      allowed_hosts: string[];
      rate_limit_per_minute: number;
      max_concurrency: number;
      daily_request_budget: number;
      federation_daily_request_budget: number;
    };
  };
}

/** Imports the real registry file and approves Open Library with its recorded envelope. Returns the admin id. */
export async function approveOpenLibrary(db: Sql, adminId: string): Promise<void> {
  const text = readFileSync(
    new URL("../../../../../operations/source-registry.yaml", import.meta.url),
    "utf8",
  );
  const admin = await loadActor(db, adminId);
  await importRegistry(db, admin, text);
  const entry = (parse(text) as { sources: RegistryEntry[] }).sources.find((s) => s.name === "Open Library");
  if (!entry) throw new Error("Open Library missing from the registry");
  const r = entry.policy_review;
  const e = r.proposed_envelope;
  await approveSource(db, admin, "open-library", {
    policyUrls: r.policy_urls.map((p) => p.url),
    reviewedOn: String(r.reviewed_on).slice(0, 10),
    reviewer: `${r.prepared_by} (prepared); ${r.approved_by} (approved)`,
    permittedOperations: e.permitted_operations,
    allowedHosts: e.allowed_hosts,
    rateLimitPerMinute: e.rate_limit_per_minute,
    maxConcurrency: e.max_concurrency,
    dailyRequestBudget: e.daily_request_budget,
    federationDailyRequestBudget: e.federation_daily_request_budget,
  });
}
