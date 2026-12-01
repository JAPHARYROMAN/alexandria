// Runs the M03 gold query set once through the versioned HTTP search API and checks the founder's
// thresholds (verification/benchmarks/m03-search/thresholds.md). The database is named by
// DATABASE_URL; it must hold the working set with its search documents built.
//   node tools/m03/evaluate.ts <report.json>
// The API is served in-process on a loopback port and every gold query goes over HTTP, once, in
// order, with limit 10; latency is measured around that request. Three queries that are not in
// the gold set warm the server and the database first. Results are mapped to Open Library work
// ids with a map loaded before the run, so the mapping adds no time. The report is written as
// produced: the gold set, run metadata, every query's result, and the gates.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createApiServer } from "../../packages/core/src/api/http.ts";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import { SEARCH_INDEX_VERSION, searchDocumentSetHash } from "../../packages/core/src/search/documents.ts";
import {
  assessThresholds,
  evaluate,
  type GoldQuery,
  loadGoldSet,
} from "../../packages/core/src/search/evaluation.ts";
import type { SearchPage } from "../../packages/core/src/search/query.ts";

const out = process.argv[2];
if (!out || !process.env.DATABASE_URL) {
  console.error("usage: DATABASE_URL=postgres://… node tools/m03/evaluate.ts <report.json>");
  process.exit(2);
}
const GOLD = new URL("../../verification/benchmarks/m03-search/gold-queries.yaml", import.meta.url);
const goldText = readFileSync(GOLD, "utf8");
const gold = loadGoldSet(goldText);
const WARM_UP = ["library", "history of science", "OL1W"];

const db = await openFromEnv();
const server = createApiServer({ db, log: () => {} });
try {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/search`;

  const olids = new Map<string, string[]>();
  for (const r of (
    await db.query<{ work_id: string; value: string }>(
      "select work_id::text, value from identifier where type = 'olid_work' and work_id is not null order by value",
    )
  ).rows)
    olids.set(r.work_id, [...(olids.get(r.work_id) ?? []), r.value]);
  // A work with several Open Library ids (a merge) is named by the one the query judges, if any.
  const nameOf = (workId: string, q: GoldQuery) => {
    const ids = olids.get(workId) ?? [];
    return ids.find((id) => q.judgements.some((j) => j.work === id)) ?? ids[0] ?? `work:${workId}`;
  };

  const get = async (q: string): Promise<SearchPage> => {
    const res = await fetch(`${base}?${new URLSearchParams({ q, limit: "10" })}`);
    const body = (await res.json()) as SearchPage & { error?: { code: string; message: string } };
    if (res.status !== 200) throw new Error(`HTTP ${res.status} ${body.error?.code}: ${body.error?.message}`);
    return body;
  };
  for (const q of WARM_UP) await get(q);

  const startedAt = new Date().toISOString();
  const report = await evaluate(gold, async (q) => {
    const page = await get(q.query);
    const answer: { works: string[]; explanation?: string } = {
      works: page.results.map((r) => nameOf(r.work_id, q)),
    };
    if (page.explanation) answer.explanation = `${page.explanation.code}: ${page.explanation.message}`;
    return answer;
  });
  const gates = assessThresholds(gold, report);

  const meta = await db.query<{ server: string; documents: number }>(
    "select current_setting('server_version') as server, (select count(*)::int from search_document) as documents",
  );
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const run = {
    startedAt,
    database: new URL(process.env.DATABASE_URL).pathname.slice(1),
    postgres: meta.rows[0]?.server,
    node: process.version,
    commit: git(["rev-parse", "HEAD"]),
    uncommittedChanges: git(["status", "--porcelain"]).length > 0,
    indexVersion: SEARCH_INDEX_VERSION,
    searchDocuments: meta.rows[0]?.documents,
    documentSetSha256: (await searchDocumentSetHash(db)).sha256,
    goldFile: "verification/benchmarks/m03-search/gold-queries.yaml",
    goldSha256: (await import("node:crypto")).createHash("sha256").update(goldText).digest("hex"),
    via: "HTTP GET /api/v1/search?q=…&limit=10 on 127.0.0.1, in-process server",
    warmUp: WARM_UP,
  };
  writeFileSync(out, `${JSON.stringify({ run, gates, report }, null, 2)}\n`);

  const f = (x: number | null) => (x === null ? "n/a" : x.toFixed(3));
  console.log(`run ${run.startedAt} on ${run.database} (PostgreSQL ${run.postgres}), commit ${run.commit}`);
  console.log(`queries ${report.queries}, scored ${report.scored}, errors ${report.errors}`);
  console.log(`mean recall@10 ${f(report.meanRecallAt10)}, mean nDCG@10 ${f(report.meanNdcgAt10)}`);
  console.log(`latency p50 ${f(report.latencyP50Ms)} ms, p95 ${f(report.latencyP95Ms)} ms`);
  for (const [c, s] of Object.entries(report.byCategory))
    console.log(
      `  ${c}: ${s.queries} queries, recall@10 ${f(s.meanRecallAt10)}, nDCG@10 ${f(s.meanNdcgAt10)}`,
    );
  for (const g of gates)
    console.log(`${g.pass ? "PASS" : "MISS"}  ${g.gate}: required ${g.required}, actual ${g.actual}`);
  console.log(`report written to ${out}`);
} finally {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
}
