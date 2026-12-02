// M03-T04 live check: asks Open Library, through the production adapter and transport (approved
// registry record, User-Agent contact, rate limiter, daily request budget), for a few fixed
// identifiers the working set does not hold, and records what the search API would answer.
//   DATABASE_URL=postgres://…/alexandria_m03_working ALEXANDRIA_HTTP_CONTACT=… \
//     node tools/m03/federation-probe.ts <report.json>
// Queries, in order (at most three HTTP requests to openlibrary.org, all approved JSON endpoints):
//   1. an ISBN-13 the working set does not hold (gold query Q62)     → /isbn/{n}.json (+ redirect)
//   2. an Open Library work id the working set does not hold         → /works/{id}.json
//   3. an ISBN-13 the working set holds (gold query, identifier)     → not asked
//   4. a text query                                                  → not asked
//   5. query 1 again                                                 → answered from the cache
// The report holds each answer's coverage, external results (permitted metadata only), local
// result count, explanation and time, plus the requests counted against the daily budget. The
// User-Agent (which carries the contact) is never written.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";
import {
  Federation,
  federatedSearch,
  OpenLibraryFederation,
} from "../../packages/core/src/search/federation.ts";

const out = process.argv[2];
if (!out || !process.env.DATABASE_URL || !process.env.ALEXANDRIA_HTTP_CONTACT) {
  console.error(
    "usage: DATABASE_URL=postgres://… ALEXANDRIA_HTTP_CONTACT=… node tools/m03/federation-probe.ts <report.json>",
  );
  process.exit(2);
}
const QUERIES = ["9783451312229", "OL66554W", "9780618394784", "legenda aurea", "9783451312229"];

const db = await openFromEnv();
try {
  const requests = async () =>
    (
      await db.query<{ n: number }>(
        "select coalesce(sum(requests), 0)::int as n from source_request_day where source_id = 'open-library'",
      )
    ).rows[0]?.n ?? 0;
  const before = await requests();
  const federation = new Federation(db, { adapters: [OpenLibraryFederation.fromRegistry(db)] });
  const startedAt = new Date().toISOString();
  const answers = [];
  for (const q of QUERIES) {
    const t0 = performance.now();
    const page = await federatedSearch(db, { q, limit: 10 }, federation);
    const ms = Math.round(performance.now() - t0);
    answers.push({
      q,
      ms,
      interpreted_as: page.query.interpreted_as,
      identifiers: page.query.identifiers,
      local_results: page.results.length,
      total_matches: page.total_matches,
      partial_coverage: page.partial_coverage,
      coverage: page.coverage,
      external_results: page.external_results,
      explanation: page.explanation,
    });
    console.log(
      `${q}: ${ms} ms, local ${page.results.length}, external ${page.external_results.length}, ` +
        `partial ${page.partial_coverage}, ${page.coverage.map((c) => `${c.source_id} ${c.status}`).join(", ")}`,
    );
  }
  await federation.settled();
  const cache = (
    await db.query(
      "select source_id, lookup, adapter_version, outcome, records, retrieved_at, expires_at from federation_cache order by lookup",
    )
  ).rows;
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const report = {
    run: {
      startedAt,
      database: new URL(process.env.DATABASE_URL).pathname.slice(1),
      commit: git(["rev-parse", "HEAD"]),
      uncommittedChanges: git(["status", "--porcelain"]).length > 0,
      budgetMs: federation.budgetMs,
      requestsCountedAgainstDailyBudget: (await requests()) - before,
    },
    answers,
    cache,
  };
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`requests counted against the daily budget: ${report.run.requestsCountedAgainstDailyBudget}`);
  console.log(`report written to ${out}`);
} finally {
  await db.close();
}
