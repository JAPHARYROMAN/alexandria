// M03-T05 web state tests: the real web app (`next start` on the production build) in front of the
// real core API on a database seeded through the real harvest, catalogue and rights code.
//
//   test ──HTTP──▶ next start ──ALEXANDRIA_API_URL──▶ fault proxy ──▶ core API ──▶ PGlite / PostgreSQL
//                                                                        └──▶ federation (recorded
//                                                                             Open Library answers)
//
// Data: the RECORDED Open Library incunabula subject cohort (M02 fixtures; the Principia records are
// left unharvested so that the federation has a recorded edition this library does not hold) and works made through
// createWork/createEdition with reviewer rights grants. Nothing here is imported by the app: the app
// only ever sees what the API answers. The proxy injects faults (an error status, a dropped
// connection, an unreadable body) so the error states are produced by real failures, not by flags.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { recordRightsDecision } from "../../core/src/admission/rights.ts";
import { createApiServer } from "../../core/src/api/http.ts";
import { parseHistoricalDate } from "../../core/src/catalogue/historical-date.ts";
import { mergeWorks } from "../../core/src/catalogue/identity-resolution.ts";
import { createEdition, createWork, type NewEdition, type NewWork } from "../../core/src/catalogue/works.ts";
import {
  ConnectorError,
  type GetOptions,
  type SourceTransport,
  type TransportResponse,
} from "../../core/src/discovery/connector.ts";
import { FixtureTransport } from "../../core/src/discovery/fixture-transport.ts";
import { createCohort, runHarvest } from "../../core/src/discovery/harvest.ts";
import { type Actor, loadActor, systemActor } from "../../core/src/identity/authz.ts";
import { addStaffMember, issueStaffToken, revokeStaffToken } from "../../core/src/identity/staff-auth.ts";
import type { Database } from "../../core/src/platform/db.ts";
import { type ParseWorker, startParseWorker } from "../../core/src/processing/parse-worker.ts";
import { runSearchConsumerCycle } from "../../core/src/search/documents.ts";
import { Federation, OpenLibraryFederation } from "../../core/src/search/federation.ts";
import type { StoreSet } from "../../core/src/storage/artifacts.ts";
import { FsObjectStore } from "../../core/src/storage/fs-store.ts";
import {
  approveOpenLibrary,
  openLibrarySource,
  recordedTransport,
} from "../../core/test/discovery/fixtures/harvest-fixtures.ts";
import { loadRecorded, serveRecorded } from "../../core/test/discovery/fixtures/open-library-harness.ts";
import { freshDb, insertPrincipal } from "../../core/test/helpers.ts";

export const BUDGET_MS = 600;
export const SLOW_MS = 900;

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

/** How long the web app waits for the API in these tests (ALEXANDRIA_API_TIMEOUT_MS). */
export const API_TIMEOUT_MS = 2500;

/**
 * Faults the proxy can put between the web app and the API. "gateway404": something in front of the
 * API answers 404 with an HTML page; "wrong_shape": an answer that is JSON but not the API's (version
 * skew, another service); "silent": the request is accepted and never answered (M03-end review);
 * "malformed": the API's real answer with one entry broken by `site.malform` (re-audit N10).
 */
export type Fault =
  | "none"
  | "unavailable"
  | "reset"
  | "unreadable"
  | "gateway404"
  | "wrong_shape"
  | "silent"
  | "malformed";

/**
 * Recorded Open Library answers. A request for an identifier in `slow` is answered SLOW_MS late,
 * after the federation budget (BUDGET_MS) has run out: the search reports the source as timed out,
 * and the late answer is still cached, as with Open Library's /isbn/ redirect (D-10).
 */
class SourceUnderTest implements SourceTransport {
  readonly slow = new Set<string>();
  /**
   * A source outage (M03-T07): "503", the source answers HTTP 503 Service Unavailable; "reset",
   * the connection fails, as the transport reports a network error; "policy", the request is
   * refused before it is sent (the daily budget is spent: M03-end review B-L1). null: the source is up.
   */
  outage: null | "503" | "reset" | "policy" = null;
  readonly #recorded = new FixtureTransport();
  constructor() {
    for (const name of ["isbn-redirect", "edition-isbn-1966", "principia-work"])
      serveRecorded(this.#recorded, loadRecorded(name));
  }
  get(url: string, options?: GetOptions): Promise<TransportResponse> {
    if (this.outage === "policy")
      return Promise.reject(new ConnectorError("policy", "daily request budget reached (10000 of 10000)"));
    if (this.outage === "reset")
      return Promise.reject(new ConnectorError("transient", `connection reset by ${new URL(url).host}`));
    if (this.outage === "503")
      return Promise.resolve({
        url,
        status: 503,
        retrievedAt: new Date(),
        contentType: "text/html",
        retryAfter: null,
        body: new TextEncoder().encode("<html><body>Service Unavailable</body></html>"),
      });
    const late = [...this.slow].some((id) => url.includes(id));
    if (!late) return this.#recorded.get(url, options);
    return new Promise((r) => setTimeout(r, SLOW_MS)).then(() => this.#recorded.get(url, options));
  }
}

export interface Site {
  /** Base URL of the web app. */
  web: string;
  /** Base URL of the core API (bypassing the proxy), to compare pages with what the API answers. */
  api: string;
  ids: Record<string, string>;
  source: SourceUnderTest;
  fault: Fault;
  /** For the "malformed" fault: changes the API's parsed answer in place. */
  malform: (body: Record<string, unknown>) => void;
  /** With startSite({ staff: true }) (M04-T06): staff sign-in, contribution and parsing. */
  staff: StaffUnderTest | null;
  close(): Promise<void>;
}

export interface StaffUnderTest {
  /** Two named reviewers (each may review the other's contribution) and a principal with no staff role. */
  ids: { uploader: string; reviewer: string; contributor: string };
  /** A token for each, issued as the command line issues them. Never printed by the tests. */
  tokens: { uploader: string; reviewer: string; contributor: string };
  /** Parses what was uploaded, as the API server's worker would; resolves when the queue is idle. */
  drain(): Promise<number>;
  issue(principalId: string, ttlSeconds?: number): Promise<{ token: string; tokenId: string }>;
  revoke(tokenId: string): Promise<void>;
  db: Database;
}

/** Two filesystem stores in new temporary directories. */
async function tempStores(): Promise<StoreSet> {
  const dir = () => mkdtemp(join(tmpdir(), "alexandria-e2e-store-"));
  return [new FsObjectStore(await dir(), "primary"), new FsObjectStore(await dir(), "replica")];
}

async function startStaff(
  db: Database,
): Promise<{ options: { secret: Buffer; stores: StoreSet }; staff: StaffUnderTest; worker: ParseWorker }> {
  const secret = randomBytes(32);
  const stores = await tempStores();
  const worker = startParseWorker(db, stores, { autostart: false });
  const ids = {
    uploader: await addStaffMember(db, { name: "Ada Uploader (test)", roles: ["reviewer"], addedBy: "e2e" }),
    reviewer: await addStaffMember(db, { name: "Ben Reviewer (test)", roles: ["reviewer"], addedBy: "e2e" }),
    contributor: await insertPrincipal(db, ["contributor"], "Cy Contributor (test)"),
  };
  const issue = async (principalId: string, ttlSeconds = 3600) => {
    const t = await issueStaffToken(db, secret, { principalId, ttlSeconds, issuedBy: "e2e" });
    return { token: t.token, tokenId: t.tokenId };
  };
  const tokens = {
    uploader: (await issue(ids.uploader)).token,
    reviewer: (await issue(ids.reviewer)).token,
    contributor: (await issue(ids.contributor)).token,
  };
  return {
    options: { secret, stores },
    worker,
    staff: {
      ids,
      tokens,
      drain: () => worker.drain(),
      issue,
      async revoke(tokenId) {
        await revokeStaffToken(db, tokenId, "e2e");
      },
      db,
    },
  };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  const port = (s.address() as AddressInfo).port;
  await new Promise((resolve) => s.close(resolve));
  return port;
}

async function seed(db: Database): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const adminId = await insertPrincipal(db, ["admin", "reviewer"], "founder (test)");
  const admin: Actor = await loadActor(db, adminId);
  await approveOpenLibrary(db, adminId);
  const source = openLibrarySource(recordedTransport(db));
  await createCohort(
    db,
    systemActor("system:harvest"),
    "open-library",
    "incunabula",
    { subjects: ["incunabula"], works: [], maxWorks: 3, maxEditionsPerWork: 2, maxRequests: 30 },
    source,
  );
  await runHarvest(db, { source, cohortId: "incunabula" });

  const grant = (kind: "work" | "edition", id: string) =>
    recordRightsDecision(db, admin, {
      object: { kind, id },
      action: "index_metadata",
      decision: "granted",
      basis: "test: reviewer grant",
    });
  async function work(key: string, w: NewWork, editions: Array<Omit<NewEdition, "workId">> = []) {
    const id = await createWork(db, admin, w);
    await grant("work", id);
    for (const e of editions) await grant("edition", await createEdition(db, admin, { ...e, workId: id }));
    ids[key] = id;
  }

  await work("bleak", { title: "Bleak House", form: "book", creators: [{ name: "Charles Dickens" }] }, [
    { title: "Bleak House", language: "eng", published: parseHistoricalDate("1853") },
  ]);
  await work(
    "controlled",
    {
      title: "Tractatus de sphaera",
      originalTitle: "De sphaera mundi",
      originalLanguage: "lat",
      created: parseHistoricalDate("c. 1230"),
      creators: [{ name: "Johannes de Sacrobosco" }],
      domains: ["F.02"],
    },
    [
      {
        title: "Sphaera mundi",
        language: "lat",
        publisher: "Ratdolt",
        published: parseHistoricalDate("1482"),
        identifiers: [{ type: "oclc", value: "12345678" }],
      },
    ],
  );
  // Never granted: must not appear anywhere.
  await createEdition(db, admin, {
    workId: ids.controlled as string,
    title: "Withheld Sphaera",
    publisher: "Secret Press",
  });
  await db.query(
    `insert into work_assessment (work_id, dimension, value, rationale, assessor_id, assessor_kind)
     values ($1, 'preservation_priority', 'high', 'test: only early printed copy', $2, 'reviewer')`,
    [ids.controlled, adminId],
  );
  await work("bare", { title: "Anonymous fragment" });
  ids.hidden = await createWork(db, admin, { title: "Not indexable" });
  await work("survivor", { title: "Merged survivor" });
  await work("merged", { title: "Merged duplicate" });
  await mergeWorks(db, admin, ids.survivor as string, ids.merged as string, "test: same work");
  await runSearchConsumerCycle(db);

  const r = await db.query<{ id: string }>(
    "select work_id::text as id from identifier where type = 'olid_work' and value = 'OL15314568W'",
  );
  ids.harvested = r.rows[0]?.id ?? "";

  // M03-end review B-M1: another harvested work, kept by a reviewer's grant, whose every source
  // record is withheld: its pages must not say it was entered here directly.
  const other = await db.query<{ id: string }>(
    `select w.id::text as id from work w
      where exists (select 1 from source_record s where s.work_id = w.id) and w.id <> $1
      order by w.id limit 1`,
    [ids.harvested],
  );
  ids.withheld = other.rows[0]?.id ?? "";
  await grant("work", ids.withheld);
  const records = await db.query<{ id: string }>(
    `select s.id::text as id from source_record s
      where s.work_id = $1 or s.edition_id in (select id from edition where work_id = $1)`,
    [ids.withheld],
  );
  for (const rec of records.rows)
    await recordRightsDecision(db, admin, {
      object: { kind: "source_record", id: rec.id },
      action: "index_metadata",
      decision: "denied",
      basis: "test: rights holder objection",
    });
  await runSearchConsumerCycle(db);
  assert.ok(ids.harvested, "Summa Theologica harvested");
  assert.ok(ids.withheld, "a second harvested work");
  return ids;
}

/** Forwards to the API unless a fault is set. */
function proxy(
  api: string,
  site: { fault: Fault; malform: (body: Record<string, unknown>) => void },
): Server {
  return createServer((req, res) => {
    switch (site.fault) {
      case "unavailable":
        res.writeHead(503, { "content-type": "application/json", "x-correlation-id": "proxy-fault-0001" });
        res.end(
          JSON.stringify({ error: { code: "unavailable", message: "injected: database unreachable" } }),
        );
        return;
      case "reset":
        req.socket.destroy();
        return;
      case "unreadable":
        res.writeHead(200, { "content-type": "application/json", "x-correlation-id": "proxy-fault-0002" });
        res.end("{ this is not json");
        return;
      case "gateway404":
        res.writeHead(404, { "content-type": "text/html" });
        res.end("<html><body><h1>404 Not Found</h1><hr>gateway</body></html>");
        return;
      case "wrong_shape":
        res.writeHead(200, { "content-type": "application/json", "x-correlation-id": "proxy-fault-0003" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      case "silent":
        return; // closed with the server (closeAllConnections)
      case "malformed": {
        const upstream = request(`${api}${req.url}`, { method: req.method, headers: req.headers }, (up) => {
          const chunks: Buffer[] = [];
          up.on("data", (c: Buffer) => chunks.push(c));
          up.on("end", () => {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
            try {
              site.malform(body);
            } catch {
              // An answer the case cannot break is sent unchanged: the test then fails on what it shows.
            }
            const text = JSON.stringify(body);
            res.writeHead(up.statusCode ?? 502, {
              "content-type": "application/json",
              "x-correlation-id": "proxy-fault-0004",
              "content-length": Buffer.byteLength(text),
            });
            res.end(text);
          });
        });
        upstream.on("error", () => req.socket.destroy());
        req.pipe(upstream);
        return;
      }
      case "none": {
        const upstream = request(`${api}${req.url}`, { method: req.method, headers: req.headers }, (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        });
        upstream.on("error", () => req.socket.destroy());
        req.pipe(upstream);
      }
    }
  });
}

async function waitFor(url: string, child: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next start exited ${child.exitCode}:\n${log()}`);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      await res.arrayBuffer();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`next start did not answer within 60 s:\n${log()}`);
}

/** Seeds a database, starts the API, the proxy and `next start` (needs `next build` first). */
export async function startSite(options: { staff?: boolean } = {}): Promise<Site> {
  const db = await freshDb();
  const ids = await seed(db);
  const staff = options.staff ? await startStaff(db) : null;
  const source = new SourceUnderTest();
  const federation = new Federation(db, {
    adapters: [new OpenLibraryFederation(async () => source)],
    budgetMs: BUDGET_MS,
  });
  const apiServer = createApiServer({ db, federation, log: () => {}, staff: staff?.options ?? null });
  const api = await listen(apiServer);
  const site = { fault: "none" as Fault, malform: (_body: Record<string, unknown>) => {} };
  const proxyServer = proxy(api, site);
  const proxied = await listen(proxyServer);

  const next = join(WEB_DIR, "next-cli.mjs");
  const port = await freePort();
  let output = "";
  const child = spawn(process.execPath, [next, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: WEB_DIR,
    env: { ...process.env, ALEXANDRIA_API_URL: proxied, ALEXANDRIA_API_TIMEOUT_MS: String(API_TIMEOUT_MS) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => {
    output += d;
  });
  child.stderr?.on("data", (d) => {
    output += d;
  });
  const web = `http://127.0.0.1:${port}`;
  await waitFor(`${web}/`, child, () => output);

  return Object.assign(site, {
    web,
    api,
    ids,
    source,
    staff: staff?.staff ?? null,
    async close() {
      child.kill();
      await staff?.worker.stop();
      if (child.exitCode === null) await new Promise((r) => child.once("exit", r));
      proxyServer.closeAllConnections();
      await new Promise((r) => proxyServer.close(r));
      await new Promise((r) => apiServer.close(r));
      await db.close();
    },
  });
}

export interface Page {
  status: number;
  html: string;
  /** Visible text: tags removed, entities decoded, whitespace collapsed. */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'" };

export function visibleText(html: string): string {
  return html
    .replace(/<(script|style|template)[\s\S]*?<\/\1>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, e: string) => ENTITIES[e] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function page(site: Site, path: string): Promise<Page> {
  const res = await fetch(`${site.web}${path}`, { redirect: "manual" });
  const html = await res.text();
  return { status: res.status, html, text: visibleText(html) };
}

/** The API's own answer for a path, straight from the API (no proxy, no web app). */
export async function apiJson<T>(site: Site, path: string): Promise<T> {
  const res = await fetch(`${site.api}${path}`);
  return (await res.json()) as T;
}

/** href values of <a> elements, decoded. */
export function links(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) =>
    (m[1] ?? "").replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, e: string) => ENTITIES[e] ?? ""),
  );
}

/** href of each <a> whose visible text matches. */
export function linksNamed(html: string, name: RegExp): string[] {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .filter((m) => name.test(visibleText(m[2] ?? "")))
    .map((m) => (m[1] ?? "").replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, e: string) => ENTITIES[e] ?? ""));
}
