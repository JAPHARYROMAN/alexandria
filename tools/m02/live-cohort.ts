// M02-T06 live field test: a bounded Open Library cohort (≤ 1,000 works) through the
// M02-T05 harvest, over the M02-T03 transport built from the APPROVED source record.
//
// Usage (repo root; needs ALEXANDRIA_HTTP_CONTACT for run and quota):
//   node tools/m02/live-cohort.ts run     --db <url> --capture <dir> [--kill-in-transaction N] [--kill-after-commit N]
//   node tools/m02/live-cohort.ts replay  --db <url> --capture <dir> [--kill-in-transaction N] [--kill-after-commit N]
//                                         [--kill-in-request-step N]
//   node tools/m02/live-cohort.ts compare --db <url> --against <url>
//   node tools/m02/live-cohort.ts report  --db <url> --capture <dir>
//   node tools/m02/live-cohort.ts quota   --db <url> --capture <dir> --ceiling N
//
// run: live requests. Every response is captured (requests.jsonl, attempts.jsonl and the
//   body bytes under bodies/<sha256>), never the User-Agent. --kill-* SIGKILLs this process at
//   its Nth committed transition (after the commit, or inside the transaction); running the
//   same command again resumes.
// replay: no network. The same cohorts, uninterrupted, on a fresh database, served the
//   captured responses (the last one per URL); used to check the restarted live run. With
//   --kill-* it is the same restart test offline, against the same responses.
// compare: harvest state of two databases, ids and timestamps excluded.
// report: the M02-T06 measurements, raw counts with denominators.
// quota: a separate database whose approved daily budget is set to --ceiling; one cohort runs
//   live until the per-source quota pauses it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { parse } from "yaml";
import type { SourceTransport, TransportResponse } from "../../packages/core/src/discovery/connector.ts";
import { sha256Hex } from "../../packages/core/src/discovery/connector.ts";
import {
  OpenLibraryConnector,
  type OpenLibraryScope,
} from "../../packages/core/src/discovery/connectors/open-library/connector.ts";
import { olRef } from "../../packages/core/src/discovery/connectors/open-library/mapper.ts";
import { FixtureTransport } from "../../packages/core/src/discovery/fixture-transport.ts";
import {
  type CohortDefinition,
  createCohort,
  type HarvestSource,
  runHarvest,
} from "../../packages/core/src/discovery/harvest.ts";
import type { TransportEvent } from "../../packages/core/src/discovery/http-transport.ts";
import { dailyQuotaHook } from "../../packages/core/src/discovery/request-quota.ts";
import {
  approveSource,
  disableSource,
  importRegistry,
} from "../../packages/core/src/discovery/source-registry.ts";
import { transportForSource } from "../../packages/core/src/discovery/source-transport.ts";
import { type Actor, loadActor, systemActor } from "../../packages/core/src/identity/authz.ts";
import { type Database, openPostgres, type Sql } from "../../packages/core/src/platform/db.ts";
import { migrate } from "../../packages/core/src/platform/migrations.ts";

const SOURCE = "open-library";
const HARVESTER = systemActor("system:harvest");
const OPERATOR = "founder (M02-T06 operator tool)";

/** Four subjects, 250 works each, the first 20 editions of each work (one 50-entry page): at most 1,000 works. */
const COHORT = (subject: string): CohortDefinition => ({
  subjects: [subject],
  works: [],
  maxWorks: 250,
  maxEditionsPerWork: 20,
  maxRequests: 1500,
});
export const COHORTS: Array<{ id: string; def: CohortDefinition }> = [
  "philosophy",
  "mathematics",
  "african_literature",
  "medieval_literature",
].map((s) => ({ id: `m02t06-${s.replaceAll("_", "-")}`, def: COHORT(s) }));
const QUOTA_COHORT = { id: "m02t06-quota", def: { ...COHORT("astronomy"), maxWorks: 20 } };

// ───────────── arguments ─────────────

const [command, ...rest] = process.argv.slice(2);
const flags = new Map<string, string>();
for (let i = 0; i < rest.length; i += 2) {
  const k = rest[i];
  const v = rest[i + 1];
  if (!k?.startsWith("--") || v === undefined) throw new Error(`bad arguments near ${k ?? "(end)"}`);
  flags.set(k.slice(2), v);
}
const need = (k: string): string => {
  const v = flags.get(k);
  if (!v) throw new Error(`--${k} is required for ${command}`);
  return v;
};
const count = (k: string): number | null => {
  const v = flags.get(k);
  if (v === undefined) return null;
  if (!/^\d+$/.test(v) || Number(v) < 1) throw new Error(`--${k} must be a positive integer`);
  return Number(v);
};

// ───────────── database ─────────────

async function openDb(url: string): Promise<Database> {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(name))
    throw new Error(`database name ${name} must be a plain identifier`);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  try {
    const exists = await c.query("select 1 from pg_database where datname = $1", [name]);
    if (exists.rows.length === 0) await c.query(`create database ${name}`);
  } finally {
    await c.end();
  }
  const db = await openPostgres({ connectionString: url, max: 2 });
  await migrate(db);
  return db;
}

interface RegistryEntry {
  name: string;
  status: string;
  policy_review: {
    reviewed_on: string;
    prepared_by: string;
    approved_by: string;
    live_request_preconditions: string[];
    policy_urls: Array<{ url: string }>;
    proposed_envelope: {
      permitted_operations: Array<"discover" | "index_metadata">;
      allowed_hosts: string[];
      rate_limit_per_minute: number;
      max_concurrency: number;
      daily_request_budget: number;
      federation_daily_request_budget?: number;
    };
  };
}

function registryEntry(): { text: string; entry: RegistryEntry } {
  const text = readFileSync("operations/source-registry.yaml", "utf8");
  const entry = (parse(text) as { sources: RegistryEntry[] }).sources.find((s) => s.name === "Open Library");
  if (entry?.status !== "APPROVED") throw new Error("Open Library is not APPROVED in the registry");
  const open = entry.policy_review.live_request_preconditions.filter((p) => !p.startsWith("MET"));
  if (open.length > 0) throw new Error(`live-request preconditions still open: ${open.join("; ")}`);
  return { text, entry };
}

/** The operator principal and Open Library approved with the registry envelope (budget overridable). */
async function setUp(db: Sql, dailyBudget?: number): Promise<Actor> {
  const { text, entry } = registryEntry();
  let id = (
    await db.query<{ id: string }>("select id::text from principal where display_name = $1", [OPERATOR])
  ).rows[0]?.id;
  if (!id) {
    // No sign-in exists yet (ADR-005); the operator tool acts for the founder, who approved the envelope.
    id = (
      await db.query<{ id: string }>(
        "insert into principal(kind, display_name) values ('user', $1) returning id::text",
        [OPERATOR],
      )
    ).rows[0]?.id as string;
    for (const role of ["admin", "reviewer"])
      await db.query("insert into principal_role(principal_id, role) values ($1, $2)", [id, role]);
  }
  const admin = await loadActor(db, id);
  await importRegistry(db, admin, text);
  const r = entry.policy_review;
  const e = r.proposed_envelope;
  const want = dailyBudget ?? e.daily_request_budget;
  const s = (
    await db.query<{
      status: string;
      daily_request_budget: number | null;
      federation_daily_request_budget: number | null;
    }>("select status, daily_request_budget, federation_daily_request_budget from source where id = $1", [
      SOURCE,
    ])
  ).rows[0];
  const share =
    e.federation_daily_request_budget === undefined
      ? undefined
      : Math.min(e.federation_daily_request_budget, want);
  if (
    s?.status !== "approved" ||
    s.daily_request_budget !== want ||
    s.federation_daily_request_budget !== (share ?? null)
  )
    await approveSource(db, admin, SOURCE, {
      policyUrls: r.policy_urls.map((p) => p.url),
      reviewedOn: String(r.reviewed_on).slice(0, 10),
      reviewer: `${r.prepared_by} (prepared); ${r.approved_by} (approved)`,
      permittedOperations: e.permitted_operations,
      allowedHosts: e.allowed_hosts,
      rateLimitPerMinute: e.rate_limit_per_minute,
      maxConcurrency: e.max_concurrency,
      dailyRequestBudget: want,
      ...(share !== undefined ? { federationDailyRequestBudget: share } : {}),
      ...(dailyBudget !== undefined
        ? { notes: `M02-T06 quota test: daily budget lowered from ${e.daily_request_budget} to ${want}` }
        : {}),
    });
  return admin;
}

function harvestSource(t: SourceTransport): HarvestSource<OpenLibraryScope> {
  return {
    connector: new OpenLibraryConnector(t),
    workListing: (subject) => ({ subject }),
    editionListing: (editionsOf) => ({ editionsOf }),
    ref: (kind, id) => olRef(kind, id),
  };
}

// ───────────── capture ─────────────

interface Captured {
  seq: number;
  pid: number;
  startedAt: string;
  url: string;
  ms: number;
  status?: number;
  finalUrl?: string;
  bytes?: number;
  sha256?: string;
  contentType?: string | null;
  error?: string;
}

/** Wraps the live transport: times each logical request and stores what came back. */
class CapturingTransport implements SourceTransport {
  readonly #inner: SourceTransport;
  readonly #dir: string;
  #seq = 0;
  constructor(inner: SourceTransport, dir: string) {
    this.#inner = inner;
    this.#dir = dir;
  }
  async get(url: string): Promise<TransportResponse> {
    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    const base = { seq: ++this.#seq, pid: process.pid, startedAt, url };
    try {
      const res = await this.#inner.get(url);
      const sha256 = sha256Hex(res.body);
      const file = `${this.#dir}/bodies/${sha256}`;
      if (!existsSync(file)) writeFileSync(file, res.body);
      const line: Captured = {
        ...base,
        ms: Math.round(performance.now() - t0),
        status: res.status,
        finalUrl: res.url,
        bytes: res.body.byteLength,
        sha256,
        contentType: res.contentType,
      };
      appendFileSync(`${this.#dir}/requests.jsonl`, `${JSON.stringify(line)}\n`);
      return res;
    } catch (e) {
      const line: Captured = { ...base, ms: Math.round(performance.now() - t0), error: (e as Error).message };
      appendFileSync(`${this.#dir}/requests.jsonl`, `${JSON.stringify(line)}\n`);
      throw e;
    }
  }
}

function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as T);
}

// ───────────── commands ─────────────

async function run(): Promise<void> {
  const db = await openDb(need("db"));
  const dir = need("capture");
  mkdirSync(`${dir}/bodies`, { recursive: true });
  const killIn = count("kill-in-transaction");
  const killAfter = count("kill-after-commit");
  const admin = await setUp(db);
  let forbidden = 0;
  let tooMany = 0;
  let stop: string | null = null;
  const live = await transportForSource(db, SOURCE, {
    observer: (e: TransportEvent) => {
      appendFileSync(`${dir}/attempts.jsonl`, `${JSON.stringify({ pid: process.pid, ...e })}\n`);
      if (e.type === "response" && e.status === 403) forbidden++;
      if (e.type === "response" && e.status === 429) tooMany++;
      // Policy review §4 kill switch: any block or a 403/429 pattern disables the source.
      if (stop === null && (forbidden > 0 || tooMany >= 3))
        stop = `Open Library answered ${forbidden} × 403 and ${tooMany} × 429 during M02-T06`;
    },
  });
  const source = harvestSource(new CapturingTransport(live, dir));
  let transitions = 0;
  const kill = (mode: string) => {
    appendFileSync(
      `${dir}/kills.jsonl`,
      `${JSON.stringify({ pid: process.pid, mode, transitions, at: new Date().toISOString() })}\n`,
    );
    console.log(`killed ${mode} at transition ${transitions}`);
    process.kill(process.pid, "SIGKILL");
  };
  try {
    for (const c of COHORTS) {
      await createCohort(db, HARVESTER, SOURCE, c.id, c.def, source);
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await runHarvest(db, {
            source,
            cohortId: c.id,
            beforeCommit: () => {
              if (stop !== null) throw new Error(stop);
              if (killIn !== null && transitions + 1 === killIn) kill("kill-in-transaction");
            },
            afterCommit: () => {
              transitions++;
              if (killAfter !== null && transitions === killAfter) kill("kill-after-commit");
            },
          });
          console.log(`${c.id}: ${r.status} (${r.transitions} transitions, ${r.requests} requests this run)`);
          if (r.status !== "completed") return;
          break;
        } catch (e) {
          if (stop !== null) {
            await disableSource(db, admin, SOURCE, stop);
            console.log(`source disabled: ${stop}`);
            return;
          }
          // A transient failure that outlived the transport's retries: wait, then resume the cohort.
          console.log(`${c.id}: attempt ${attempt} failed: ${(e as Error).message}`);
          if (attempt >= 3) throw e;
          await new Promise((r) => setTimeout(r, 30_000 * attempt));
        }
      }
    }
  } finally {
    live.close();
    await db.close();
  }
}

async function replay(): Promise<void> {
  const dir = need("capture");
  const db = await openDb(need("db"));
  await setUp(db);
  // Replayed requests count against the replay database's daily quota, as live ones do.
  const t = new FixtureTransport(undefined, dailyQuotaHook(db, SOURCE));
  for (const r of readJsonl<Captured>(`${dir}/requests.jsonl`)) {
    if (r.status === undefined || !r.sha256) continue; // failed requests were retried and captured later
    t.set(r.url, {
      status: r.status,
      body: new Uint8Array(readFileSync(`${dir}/bodies/${r.sha256}`)),
      contentType: r.contentType ?? null,
      ...(r.finalUrl && r.finalUrl !== r.url ? { finalUrl: r.finalUrl } : {}),
    });
  }
  const source = harvestSource(t);
  // Optional SIGKILL at this process's Nth committed transition, as in run (offline restart test).
  const killIn = count("kill-in-transaction");
  const killAfter = count("kill-after-commit");
  // --kill-in-request-step N: inside the transaction of this process's Nth step that made a request
  // (the request was sent and its quota and budget units reserved; the step's writes are lost).
  const killInRequest = count("kill-in-request-step");
  let transitions = 0;
  let requestSteps = 0;
  let seenCalls = 0;
  const kill = (mode: string) => {
    console.log(`killed ${mode} at transition ${transitions} (request step ${requestSteps})`);
    process.kill(process.pid, "SIGKILL");
  };
  try {
    for (const c of COHORTS) {
      await createCohort(db, HARVESTER, SOURCE, c.id, c.def, source);
      const r = await runHarvest(db, {
        source,
        cohortId: c.id,
        beforeCommit: () => {
          if (t.calls.length > seenCalls) {
            seenCalls = t.calls.length;
            requestSteps++;
            if (killInRequest !== null && requestSteps === killInRequest) kill("kill-in-request-step");
          }
          if (killIn !== null && transitions + 1 === killIn) kill("kill-in-transaction");
        },
        afterCommit: () => {
          transitions++;
          if (killAfter !== null && transitions === killAfter) kill("kill-after-commit");
        },
      });
      console.log(`${c.id}: ${r.status} (${r.transitions} transitions, ${r.requests} requests)`);
    }
    console.log(`replay served ${t.calls.length} requests from the capture`);
  } finally {
    await db.close();
  }
}

const CATALOGUE = [
  "source_record",
  "work",
  "edition",
  "agent",
  "agent_alias",
  "identifier",
  "work_agent",
  "edition_agent",
  "merge_candidate",
  "observation_rights",
  "harvest_cohort",
  "harvest_cursor",
  "harvest_item",
];

async function snapshot(db: Sql) {
  const q = async (text: string) => (await db.query(text)).rows;
  const counts: Record<string, number> = {};
  for (const t of CATALOGUE)
    counts[t] = (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0]?.n ?? -1;
  return {
    counts,
    records: await q(
      `select record_kind, external_id, state, raw_sha256, work_id is not null as w, edition_id is not null as e,
              agent_id is not null as a from source_record order by external_id`,
    ),
    items: await q(
      "select cohort_id, external_id, record_kind, seq, status, discovered_from from harvest_item order by cohort_id, seq",
    ),
    cursors: await q(
      "select cohort_id, stream, checkpoint, pages_committed, admitted, done from harvest_cursor order by cohort_id, ordinal",
    ),
    rights: await q(
      `select sr.external_id, o.action, o.allowed, o.reason from observation_rights o
         join source_record sr on sr.id = o.source_record_id order by 1, 2`,
    ),
    trail: await q(
      `select e.action, e.details->>'cohortId' as cohort, e.details->>'subject' as subject, e.details->>'from' as "from",
              e.details->>'to' as "to" from audit_event e where e.action like 'harvest.%' order by e.id`,
    ),
    // requests_used is compared separately: since the M02 review it counts calls reserved before they
    // are made, so a run restarted inside a transaction counts the repeated call (B-L1/B-L2).
    cohorts: await q("select id, status, paused_reason from harvest_cohort order by id"),
  };
}

async function compare(): Promise<void> {
  const a = await openPostgres({ connectionString: need("db"), max: 1 });
  const b = await openPostgres({ connectionString: need("against"), max: 1 });
  try {
    const [x, y] = [await snapshot(a), await snapshot(b)];
    let differ = 0;
    for (const k of Object.keys(x) as Array<keyof typeof x>) {
      const same = JSON.stringify(x[k]) === JSON.stringify(y[k]);
      if (!same) differ++;
      const size = Array.isArray(x[k])
        ? `${(x[k] as unknown[]).length} vs ${(y[k] as unknown[]).length} rows`
        : "";
      console.log(`${k.padEnd(8)} ${same ? "EQUAL" : "DIFFERENT"} ${size}`);
    }
    console.log(`counts: ${JSON.stringify(x.counts)}`);
    for (const [label, db] of [
      ["db", a],
      ["against", b],
    ] as const) {
      const r = await db.query<{ calls: number; units: number }>(
        `select (select coalesce(sum(requests_used), 0)::int from harvest_cohort) as calls,
                (select coalesce(sum(requests), 0)::int from source_request_day) as units`,
      );
      console.log(
        `${label}: connector calls reserved ${r.rows[0]?.calls}; daily quota units ${r.rows[0]?.units} (not compared)`,
      );
    }
    const dupes = await a.query<{ n: number }>(
      "select count(*)::int as n from (select 1 from source_record group by source_id, external_id having count(*) > 1) d",
    );
    console.log(`duplicate (source, external_id) source_records in the live database: ${dupes.rows[0]?.n}`);
    console.log(
      differ === 0 ? "RESULT: live (restarted) = replay (uninterrupted)" : `RESULT: ${differ} parts differ`,
    );
    process.exitCode = differ === 0 ? 0 : 1;
  } finally {
    await a.close();
    await b.close();
  }
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] as number;
}

async function report(): Promise<void> {
  const dir = need("capture");
  const db = await openPostgres({ connectionString: need("db"), max: 1 });
  const one = async (text: string) => Number((await db.query<{ n: number }>(text)).rows[0]?.n ?? 0);
  const out: string[] = [];
  const say = (s = "") => out.push(s);
  try {
    const reqs = readJsonl<Captured>(`${dir}/requests.jsonl`);
    const attempts = readJsonl<TransportEvent & { pid: number }>(`${dir}/attempts.jsonl`);
    const kills = readJsonl<{ pid: number; mode: string; transitions: number; at: string }>(
      `${dir}/kills.jsonl`,
    );
    const ok = reqs.filter((r) => r.status !== undefined && r.status >= 200 && r.status < 300);
    const other = reqs.filter((r) => r.status !== undefined && (r.status < 200 || r.status >= 300));
    const errors = reqs.filter((r) => r.error !== undefined);
    const sent = attempts.filter((e) => e.type === "request").length;
    const responses = attempts.filter(
      (e): e is Extract<TransportEvent, { type: "response" }> & { pid: number } => e.type === "response",
    );
    const retries = attempts.filter((e) => e.type === "retry").length;
    const blocked = attempts.filter((e) => e.type === "blocked").length;
    const byStatus = new Map<number, number>();
    for (const r of responses) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
    const ms = reqs
      .filter((r) => r.status !== undefined)
      .map((r) => r.ms)
      .sort((a, b) => a - b);
    const attemptMs = responses.map((r) => Math.round(r.ms)).sort((a, b) => a - b);
    const bytes = reqs.reduce((n, r) => n + (r.bytes ?? 0), 0);
    const times = reqs.map((r) => Date.parse(r.startedAt)).sort((a, b) => a - b);
    const elapsed = times.length > 1 ? ((times.at(-1) as number) - (times[0] as number)) / 1000 : 0;
    const urls = new Set(reqs.map((r) => r.url));
    const processes = new Set(reqs.map((r) => r.pid)).size;

    say("# M02-T06 live cohort report (raw measured counts; denominators stated; no targets)");
    say(`# Source: Open Library (openlibrary.org), approved envelope: 60/min, concurrency 1, 10,000/day.`);
    say(
      `# Cohorts: ${COHORTS.map((c) => `${c.id} (subject ${c.def.subjects[0]}, ≤${c.def.maxWorks} works, ≤${c.def.maxEditionsPerWork} editions/work)`).join("; ")}`,
    );
    say();
    say("## Requests");
    say(
      `logical requests attempted: ${reqs.length} (${urls.size} distinct URLs; ${reqs.length - urls.size} repeats)`,
    );
    say(`  succeeded (2xx): ${ok.length} of ${reqs.length}`);
    say(
      `  other HTTP status: ${other.length} of ${reqs.length}${other.length ? ` (${[...new Set(other.map((r) => r.status))].join(", ")})` : ""}`,
    );
    say(`  failed (no response after retries): ${errors.length} of ${reqs.length}`);
    say(
      `HTTP attempts sent: ${sent}; responses: ${responses.length} (${[...byStatus].map(([s, n]) => `${s}: ${n}`).join(", ")}); retries: ${retries}; blocked before sending: ${blocked}`,
    );
    say(
      `processes: ${processes} (kills: ${kills.map((k) => `${k.mode} at transition ${k.transitions}`).join("; ") || "none"})`,
    );
    say(`elapsed from first to last request: ${elapsed.toFixed(0)} s (${(elapsed / 60).toFixed(1)} min)`);
    say(
      `bytes received (decoded bodies): ${bytes} (${(bytes / 1024 / 1024).toFixed(1)} MiB) over ${ok.length + other.length} responses`,
    );
    say(
      `latency per logical request (incl. rate spacing waits, n=${ms.length}): p50 ${pct(ms, 50)} ms, p95 ${pct(ms, 95)} ms, max ${ms.at(-1)} ms`,
    );
    say(
      `latency per HTTP attempt (network only, n=${attemptMs.length}): p50 ${pct(attemptMs, 50)} ms, p95 ${pct(attemptMs, 95)} ms, max ${attemptMs.at(-1)} ms`,
    );
    say();
    say("## Rate (envelope: 60/min, concurrency 1)");
    // Send times are per-process monotonic clocks, so gaps are measured within each process.
    const sendsByPid = new Map<number, number[]>();
    for (const e of attempts)
      if (e.type === "request") sendsByPid.set(e.pid, [...(sendsByPid.get(e.pid) ?? []), e.at]);
    for (const [pid, at] of sendsByPid) {
      const gaps = at.slice(1).map((x, i) => x - (at[i] as number));
      say(
        `process ${pid}: ${at.length} sends; minimum gap ${Math.round(Math.min(...gaps))} ms; gaps under 1,000 ms: ${gaps.filter((g) => g < 1000).length} of ${gaps.length}`,
      );
    }
    for (let i = 1; i < reqs.length; i++) {
      const a = reqs[i - 1] as Captured;
      const b = reqs[i] as Captured;
      if (a.pid === b.pid) continue;
      say(
        `restart ${a.pid} -> ${b.pid}: ${Date.parse(b.startedAt) - (Date.parse(a.startedAt) + a.ms)} ms from the end of the last response to the next request (the limiter is per process)`,
      );
    }
    const perMinute = new Map<string, number>();
    for (const r of reqs)
      perMinute.set(r.startedAt.slice(0, 16), (perMinute.get(r.startedAt.slice(0, 16)) ?? 0) + 1);
    say(`busiest calendar minute: ${Math.max(...perMinute.values())} logical requests`);
    say();
    say("## Catalogue");
    const items = await db.query<{ record_kind: string; status: string; n: number }>(
      "select record_kind, status, count(*)::int as n from harvest_item group by 1, 2 order by 1, 2",
    );
    say(
      `cohort items (kind/status: n): ${items.rows.map((r) => `${r.record_kind}/${r.status}: ${r.n}`).join("; ")}`,
    );
    const states = await db.query<{ record_kind: string; state: string; n: number }>(
      "select record_kind, state, count(*)::int as n from source_record group by 1, 2 order by 1, 2",
    );
    say(
      `source_records by kind/state: ${states.rows.map((r) => `${r.record_kind}/${r.state}: ${r.n}`).join("; ")}`,
    );
    const srWorks = await one("select count(*)::int as n from source_record where record_kind = 'work'");
    const works = await one("select count(*)::int as n from work");
    const editions = await one("select count(*)::int as n from edition");
    const agents = await one("select count(*)::int as n from agent");
    say(`unique works: ${works} canonical works from ${srWorks} work source_records`);
    say(
      `editions: ${editions} canonical editions from ${await one("select count(*)::int as n from source_record where record_kind = 'edition'")} edition source_records`,
    );
    say(
      `agents: ${agents} canonical agents from ${await one("select count(*)::int as n from source_record where record_kind = 'agent'")} author source_records`,
    );
    say();
    say("## Identity");
    const linked = await db.query<{ record_kind: string; linked: number; total: number }>(
      `select record_kind, count(*) filter (where coalesce(work_id, edition_id, agent_id) is not null)::int as linked,
              count(*)::int as total from source_record group by 1 order by 1`,
    );
    say(
      `source_records linked to a canonical entity: ${linked.rows.map((r) => `${r.record_kind} ${r.linked} of ${r.total}`).join("; ")}`,
    );
    say(
      `work-agent links: ${await one("select count(*)::int as n from work_agent")}; edition-agent links: ${await one("select count(*)::int as n from edition_agent")}; identifiers: ${await one("select count(*)::int as n from identifier")}`,
    );
    const editionsWithWork = await one("select count(*)::int as n from edition where work_id is not null");
    say(`editions linked to a work: ${editionsWithWork} of ${editions}`);
    const outcomes = await db.query<{ step: string; kind: string; outcome: string | null; n: number }>(
      `select e.action as step, sr.record_kind as kind, e.details->>'outcome' as outcome, count(*)::int as n
         from audit_event e join source_record sr on sr.id::text = e.object_id
        where e.action = 'harvest.resolve' group by 1, 2, 3 order by 2, 3`,
    );
    say(
      `resolution outcomes (kind/outcome: n): ${outcomes.rows.map((r) => `${r.kind}/${r.outcome}: ${r.n}`).join("; ")}`,
    );
    const to = await db.query<{ kind: string; state: string; n: number }>(
      `select sr.record_kind as kind, e.details->>'to' as state, count(*)::int as n
         from audit_event e join source_record sr on sr.id::text = e.object_id
        where e.action = 'harvest.resolve' group by 1, 2 order by 1, 2`,
    );
    say(
      `resolution results (kind/state: n): ${to.rows.map((r) => `${r.kind}/${r.state}: ${r.n}`).join("; ")}`,
    );
    const mc = await db.query<{ status: string; n: number }>(
      "select status, count(*)::int as n from merge_candidate group by 1 order by 1",
    );
    say(`merge candidates: ${mc.rows.map((r) => `${r.status}: ${r.n}`).join("; ") || "0"}`);
    say();
    say("## Duplicates prevented");
    const pages = await db.query<{ listed: number; admitted: number; n: number }>(
      `select coalesce(sum((details->>'listed')::int), 0)::int as listed, coalesce(sum((details->>'admitted')::int), 0)::int as admitted,
              count(*)::int as n from audit_event where action = 'harvest.page' and details ? 'listed'`,
    );
    const p = pages.rows[0];
    say(
      `listing entries admitted: ${p?.admitted ?? 0} of ${p?.listed ?? 0} listed over ${p?.n ?? 0} pages; the other ${(p?.listed ?? 0) - (p?.admitted ?? 0)} were beyond a cohort bound or already admitted (the page audit does not separate the two)`,
    );
    say(
      `observations reused from an earlier cohort by fetch step (no request, no new source_record): ${await one("select count(*)::int as n from audit_event where action = 'harvest.observe' and details->>'reused' = 'true'")} of ${await one("select count(*)::int as n from harvest_item where status = 'observed'")} observed items`,
    );
    // Editions carried by a listing page are deduplicated at insert, without a "reused" audit, so the
    // line above undercounts sharing (M02 review B-L7). This counts it from the data.
    const shared = await db.query<{ record_kind: string; n: number }>(
      `select record_kind, count(*)::int as n from (
         select sr.record_kind, sr.id from source_record sr join harvest_item i on i.source_record_id = sr.id
          group by sr.record_kind, sr.id having count(distinct i.cohort_id) > 1) s
        group by record_kind order by record_kind`,
    );
    say(
      `source records shared by two or more cohorts (one row each): ${shared.rows.reduce((n, r) => n + r.n, 0)} (${shared.rows.map((r) => `${r.record_kind} ${r.n}`).join(", ") || "none"})`,
    );
    say(
      `resolutions matched to an existing canonical entity (no new row): ${outcomes.rows.filter((r) => r.outcome === "matched").reduce((n, r) => n + r.n, 0)} of ${outcomes.rows.reduce((n, r) => n + r.n, 0)}`,
    );
    say(
      `duplicate (source, external_id) source_records: ${await one("select count(*)::int as n from (select 1 from source_record group by source_id, external_id having count(*) > 1) d")}`,
    );
    say();
    say("## Rights (recorded evaluation per observation)");
    const rights = await db.query<{ action: string; allowed: boolean; reason: string; n: number }>(
      "select action, allowed, reason, count(*)::int as n from observation_rights group by 1, 2, 3 order by 1, 2, 3",
    );
    say(
      rights.rows
        .map((r) => `${r.action} ${r.allowed ? "allowed" : "denied"} (${r.reason}): ${r.n}`)
        .join("; "),
    );
    say();
    say("## Cohorts");
    for (const c of (
      await db.query<{ id: string; status: string; requests_used: number; paused_reason: string | null }>(
        "select id, status, requests_used, paused_reason from harvest_cohort order by id",
      )
    ).rows)
      say(
        `${c.id}: ${c.status}; committed requests ${c.requests_used}${c.paused_reason ? `; paused: ${c.paused_reason}` : ""}`,
      );
    const day = await db.query<{ day: string; requests: number }>(
      "select to_char(day, 'YYYY-MM-DD') as day, requests from source_request_day where source_id = $1 order by day",
      [SOURCE],
    );
    say(
      `daily quota units reserved (UTC day: units, of 10,000): ${day.rows.map((r) => `${r.day}: ${r.requests}`).join("; ")}`,
    );
    console.log(out.join("\n"));
  } finally {
    await db.close();
  }
}

async function quota(): Promise<void> {
  const ceiling = count("ceiling");
  if (ceiling === null || ceiling > 10) throw new Error("--ceiling must be 1..10 (a low ceiling, live)");
  const db = await openDb(need("db"));
  const dir = need("capture");
  mkdirSync(`${dir}/bodies`, { recursive: true });
  await setUp(db, ceiling);
  const live = await transportForSource(db, SOURCE, {
    observer: (e) =>
      appendFileSync(`${dir}/attempts.jsonl`, `${JSON.stringify({ pid: process.pid, ...e })}\n`),
  });
  const t = new CapturingTransport(live, dir);
  try {
    await createCohort(db, HARVESTER, SOURCE, QUOTA_COHORT.id, QUOTA_COHORT.def, harvestSource(t));
    const r = await runHarvest(db, { source: harvestSource(t), cohortId: QUOTA_COHORT.id });
    const c = (
      await db.query<{ status: string; paused_reason: string | null; requests_used: number }>(
        "select status, paused_reason, requests_used from harvest_cohort where id = $1",
        [QUOTA_COHORT.id],
      )
    ).rows[0];
    const used = (
      await db.query<{ requests: number }>(
        "select requests from source_request_day where source_id = $1 and day = (now() at time zone 'utc')::date",
        [SOURCE],
      )
    ).rows[0]?.requests;
    const sent = readJsonl<Captured>(`${dir}/requests.jsonl`).length;
    console.log(`ceiling (approved daily_request_budget): ${ceiling}`);
    console.log(`run status: ${r.status}; cohort status: ${c?.status}; reason: ${c?.paused_reason}`);
    console.log(
      `requests sent (captured): ${sent}; quota units reserved today: ${used}; committed: ${c?.requests_used}`,
    );
    const again = await runHarvest(db, { source: harvestSource(t), cohortId: QUOTA_COHORT.id });
    const after = readJsonl<Captured>(`${dir}/requests.jsonl`).length;
    console.log(`second run: ${again.status}; requests sent by it: ${after - sent}`);
    process.exitCode = r.status === "paused" && sent === ceiling && after === sent ? 0 : 1;
  } finally {
    live.close();
    await db.close();
  }
}

const commands: Record<string, () => Promise<void>> = { run, replay, compare, report, quota };
const fn = command ? commands[command] : undefined;
if (!fn) throw new Error(`usage: live-cohort.ts ${Object.keys(commands).join("|")} [--flags]`);
await fn();
