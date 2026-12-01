// M03-T03 evaluation harness (AX-043.03, AX-110.02): scores any search function against the gold
// query set (verification/benchmarks/m03-search/gold-queries.yaml). It does not search; the caller
// passes the system under test. Metric definitions are in the gold set's README.
import { parse } from "yaml";

export const GOLD_CATEGORIES = [
  "identifier",
  "english_title",
  "non_english_title",
  "ambiguous_name",
  "author",
  "obscure",
  "topic",
  "early",
  "absent",
] as const;
export type GoldCategory = (typeof GOLD_CATEGORIES)[number];

export interface Judgement {
  work: string;
  grade: 1 | 2 | 3;
  basis: string;
}

export interface GoldQuery {
  id: string;
  category: GoldCategory;
  query: string;
  provenance: string;
  subject?: string;
  expected?: string;
  judgements: Judgement[];
}

export interface GoldSet {
  version: number;
  queries: GoldQuery[];
}

/** A grade at or above this counts as relevant for recall. Grade 1 counts only in nDCG. */
export const RELEVANT_GRADE = 2;
const WORK_KEY = /^OL\d+W$/;

export class GoldSetError extends Error {}

/** Parses and validates a gold set; throws GoldSetError naming every problem found. */
export function loadGoldSet(text: string): GoldSet {
  const raw = parse(text) as { version?: unknown; queries?: unknown };
  const problems: string[] = [];
  if (typeof raw?.version !== "number") problems.push("version must be a number");
  if (!Array.isArray(raw?.queries)) throw new GoldSetError("queries must be a list");
  const seen = new Set<string>();
  const queries = raw.queries as GoldQuery[];
  for (const q of queries) {
    const at = `query ${q?.id ?? "?"}`;
    if (typeof q?.id !== "string" || q.id.length === 0) problems.push(`${at}: id missing`);
    else if (seen.has(q.id)) problems.push(`${at}: duplicate id`);
    else seen.add(q.id);
    if (!GOLD_CATEGORIES.includes(q?.category)) problems.push(`${at}: unknown category ${q?.category}`);
    if (typeof q?.query !== "string" || q.query.trim().length === 0) problems.push(`${at}: empty query`);
    if (typeof q?.provenance !== "string" || q.provenance.trim().length === 0)
      problems.push(`${at}: no provenance`);
    if (!Array.isArray(q?.judgements)) {
      problems.push(`${at}: judgements must be a list`);
      continue;
    }
    const works = new Set<string>();
    for (const j of q.judgements) {
      if (!WORK_KEY.test(String(j?.work)))
        problems.push(`${at}: work key ${j?.work} is not an Open Library work id`);
      if (works.has(j?.work)) problems.push(`${at}: ${j.work} judged twice`);
      works.add(j?.work);
      if (![1, 2, 3].includes(j?.grade))
        problems.push(`${at}: grade ${j?.grade} for ${j?.work} is not 1, 2 or 3`);
      if (typeof j?.basis !== "string" || j.basis.trim().length === 0)
        problems.push(`${at}: ${j?.work} has no basis`);
    }
    const relevant = q.judgements.filter((j) => j.grade >= RELEVANT_GRADE).length;
    if (q.category === "absent" && q.judgements.length > 0)
      problems.push(`${at}: an absent query has judgements`);
    if (q.category !== "absent" && relevant === 0) problems.push(`${at}: no relevant work (grade 2 or 3)`);
  }
  if (problems.length > 0) throw new GoldSetError(problems.join("\n"));
  return { version: raw.version as number, queries };
}

/** Works in rank order with their duplicates removed (a repeated work earns nothing twice). */
function distinct(ranked: readonly string[]): string[] {
  return [...new Set(ranked)];
}

/**
 * Recall at k, capped: relevant works (grade ≥ 2) in the first k results, divided by the number
 * of relevant works or k, whichever is smaller, so a perfect ranking scores 1 even when more than
 * k works are relevant. Null for a query with no relevant work.
 */
export function recallAt(
  k: number,
  ranked: readonly string[],
  judgements: readonly Judgement[],
): number | null {
  const relevant = new Set(judgements.filter((j) => j.grade >= RELEVANT_GRADE).map((j) => j.work));
  if (relevant.size === 0) return null;
  const hits = distinct(ranked)
    .slice(0, k)
    .filter((w) => relevant.has(w)).length;
  return hits / Math.min(relevant.size, k);
}

/**
 * Normalized discounted cumulative gain at k with graded gains 2^grade − 1 and a log2(rank + 1)
 * discount; the ideal ranking orders every judged work by grade. Null when nothing is judged.
 */
export function ndcgAt(
  k: number,
  ranked: readonly string[],
  judgements: readonly Judgement[],
): number | null {
  const grade = new Map(judgements.map((j) => [j.work, j.grade]));
  const gain = (g: number) => 2 ** g - 1;
  const dcg = (grades: number[]) => grades.slice(0, k).reduce((s, g, i) => s + gain(g) / Math.log2(i + 2), 0);
  const ideal = dcg([...grade.values()].sort((a, b) => b - a));
  if (ideal === 0) return null;
  return dcg(distinct(ranked).map((w) => grade.get(w) ?? 0)) / ideal;
}

/** Nearest-rank percentile (p in 0..100) of a non-empty list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) throw new Error("percentile of an empty list");
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

/** What the system under test returns for one query: Open Library work ids in rank order. */
export interface SearchAnswer {
  works: string[];
  explanation?: string;
}
export type SearchUnderTest = (query: GoldQuery) => Promise<SearchAnswer>;

export interface QueryResult {
  id: string;
  category: GoldCategory;
  query: string;
  latencyMs: number;
  returned: number;
  duplicates: number;
  recallAt10: number | null;
  ndcgAt10: number | null;
  top: string[];
  explanation?: string;
  error?: string;
}

export interface CategorySummary {
  queries: number;
  scored: number;
  meanRecallAt10: number | null;
  meanNdcgAt10: number | null;
}

export interface EvaluationReport {
  goldVersion: number;
  k: number;
  queries: number;
  scored: number;
  errors: number;
  meanRecallAt10: number | null;
  meanNdcgAt10: number | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  queriesWithDuplicates: number;
  absentQueriesReturningWorks: number;
  byCategory: Record<string, CategorySummary>;
  results: QueryResult[];
}

const mean = (xs: number[]) => (xs.length === 0 ? null : xs.reduce((s, x) => s + x, 0) / xs.length);

/**
 * Runs every gold query once, in order, through the search under test and scores it. A query
 * whose search throws is recorded with its error and scores 0 (it is not dropped).
 */
export async function evaluate(
  gold: GoldSet,
  search: SearchUnderTest,
  options: { k?: number; clock?: () => number } = {},
): Promise<EvaluationReport> {
  const k = options.k ?? 10;
  const clock = options.clock ?? (() => performance.now());
  const results: QueryResult[] = [];
  for (const q of gold.queries) {
    const t0 = clock();
    let answer: SearchAnswer = { works: [] };
    let error: string | undefined;
    try {
      answer = await search(q);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const latencyMs = clock() - t0;
    // A failed search has no answer (it scores 0), and an absent query has no judgements (it is
    // not scored: the metrics are null), so neither needs a case of its own.
    const r: QueryResult = {
      id: q.id,
      category: q.category,
      query: q.query,
      latencyMs,
      returned: answer.works.length,
      duplicates: answer.works.length - new Set(answer.works).size,
      recallAt10: recallAt(k, answer.works, q.judgements),
      ndcgAt10: ndcgAt(k, answer.works, q.judgements),
      top: answer.works.slice(0, k),
    };
    if (answer.explanation !== undefined) r.explanation = answer.explanation;
    if (error !== undefined) r.error = error;
    results.push(r);
  }
  const scoredResults = results.filter((r) => r.recallAt10 !== null);
  const byCategory: Record<string, CategorySummary> = {};
  for (const c of GOLD_CATEGORIES) {
    const rs = results.filter((r) => r.category === c);
    if (rs.length === 0) continue;
    const s = rs.filter((r) => r.recallAt10 !== null);
    byCategory[c] = {
      queries: rs.length,
      scored: s.length,
      meanRecallAt10: mean(s.map((r) => r.recallAt10 as number)),
      meanNdcgAt10: mean(s.map((r) => r.ndcgAt10 as number)),
    };
  }
  const latencies = results.map((r) => r.latencyMs);
  return {
    goldVersion: gold.version,
    k,
    queries: results.length,
    scored: scoredResults.length,
    errors: results.filter((r) => r.error !== undefined).length,
    meanRecallAt10: mean(scoredResults.map((r) => r.recallAt10 as number)),
    meanNdcgAt10: mean(scoredResults.map((r) => r.ndcgAt10 as number)),
    latencyP50Ms: latencies.length > 0 ? percentile(latencies, 50) : null,
    latencyP95Ms: latencies.length > 0 ? percentile(latencies, 95) : null,
    queriesWithDuplicates: results.filter((r) => r.duplicates > 0).length,
    absentQueriesReturningWorks: results.filter((r) => r.category === "absent" && r.returned > 0).length,
    byCategory,
    results,
  };
}

/** The M03 thresholds set by the founder on 2026-12-01 (verification/benchmarks/m03-search/thresholds.md). */
export const M03_THRESHOLDS = {
  identifierAtRank1: 1,
  meanRecallAt10: 0.8,
  meanNdcgAt10: 0.7,
  knownItemRecallAt10: 0.9,
  nameRecallAt10: 0.8,
  latencyP50Ms: 100,
  latencyP95Ms: 250,
  queriesWithDuplicates: 0,
  errors: 0,
} as const;

const KNOWN_ITEM: readonly GoldCategory[] = ["english_title", "non_english_title", "obscure", "early"];
const NAMES: readonly GoldCategory[] = ["ambiguous_name", "author"];

export interface GateResult {
  gate: string;
  required: string;
  actual: string;
  pass: boolean;
}

/** Checks a report against the M03 thresholds; every gate is listed, passed or not. */
export function assessThresholds(gold: GoldSet, report: EvaluationReport): GateResult[] {
  const t = M03_THRESHOLDS;
  const byId = new Map(gold.queries.map((q) => [q.id, q]));
  const meanOf = (cats: readonly GoldCategory[]) =>
    mean(
      report.results
        .filter((r) => cats.includes(r.category) && r.recallAt10 !== null)
        .map((r) => r.recallAt10 as number),
    );
  const ids = report.results.filter((r) => r.category === "identifier");
  const atRank1 = ids.filter(
    (r) =>
      r.error === undefined && byId.get(r.id)?.judgements.some((j) => j.grade === 3 && j.work === r.top[0]),
  ).length;
  const fmt = (x: number | null) => (x === null ? "none" : x.toFixed(3));
  const atLeast = (gate: string, required: number, actual: number | null): GateResult => ({
    gate,
    required: `≥ ${required}`,
    actual: fmt(actual),
    pass: actual !== null && actual >= required,
  });
  const atMost = (gate: string, required: number, actual: number | null, unit = ""): GateResult => ({
    gate,
    required: `≤ ${required}${unit}`,
    actual: actual === null ? "none" : `${Number(actual.toFixed(1))}${unit}`,
    pass: actual !== null && actual <= required,
  });
  return [
    {
      gate: "identifier queries with a grade-3 work first",
      required: `${ids.length} of ${ids.length}`,
      actual: `${atRank1} of ${ids.length}`,
      pass: ids.length > 0 && atRank1 / ids.length >= t.identifierAtRank1,
    },
    atLeast("mean recall@10 (scored queries)", t.meanRecallAt10, report.meanRecallAt10),
    atLeast("mean nDCG@10 (scored queries)", t.meanNdcgAt10, report.meanNdcgAt10),
    atLeast("mean recall@10 (known-item titles)", t.knownItemRecallAt10, meanOf(KNOWN_ITEM)),
    atLeast("mean recall@10 (names)", t.nameRecallAt10, meanOf(NAMES)),
    atMost("latency p50", t.latencyP50Ms, report.latencyP50Ms, " ms"),
    atMost("latency p95", t.latencyP95Ms, report.latencyP95Ms, " ms"),
    atMost("result lists with a repeated work", t.queriesWithDuplicates, report.queriesWithDuplicates),
    atMost("failed searches", t.errors, report.errors),
  ];
}
