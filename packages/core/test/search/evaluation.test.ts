// M03-T03: the evaluation harness and the committed gold query set.
// Metric values below are computed by hand from the definitions in
// verification/benchmarks/m03-search/README.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assessThresholds,
  evaluate,
  GOLD_CATEGORIES,
  type GoldQuery,
  type GoldSet,
  GoldSetError,
  type Judgement,
  loadGoldSet,
  ndcgAt,
  percentile,
  recallAt,
} from "../../src/search/evaluation.ts";

const GOLD_FILE = new URL(
  "../../../../verification/benchmarks/m03-search/gold-queries.yaml",
  import.meta.url,
);
const J: Judgement[] = [
  { work: "OL1W", grade: 3, basis: "t" },
  { work: "OL2W", grade: 2, basis: "t" },
  { work: "OL3W", grade: 1, basis: "t" },
];
const close = (actual: number | null, expected: number) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

test("recall@k counts grade 2 and 3 works in the first k, capped at k", () => {
  assert.equal(recallAt(10, ["OL3W", "OL2W", "OL1W"], J), 1);
  assert.equal(recallAt(10, ["OL8W", "OL9W", "OL2W"], J), 0.5);
  assert.equal(recallAt(2, ["OL3W", "OL2W", "OL1W"], J), 0.5, "OL1W is at rank 3, outside k = 2");
  assert.equal(recallAt(10, ["OL3W"], J), 0, "grade 1 is not relevant for recall");
  assert.equal(recallAt(10, [], J), 0);
  assert.equal(recallAt(10, ["OL1W"], [{ work: "OL3W", grade: 1, basis: "t" }]), null);
  const many: Judgement[] = Array.from({ length: 12 }, (_, i) => ({
    work: `OL${i + 10}W`,
    grade: 2,
    basis: "t",
  }));
  assert.equal(
    recallAt(
      10,
      many.slice(0, 10).map((j) => j.work),
      many,
    ),
    1,
    "ten of twelve relevant works in the top 10 is a perfect ranking",
  );
  assert.equal(recallAt(10, ["OL2W", "OL2W", "OL2W"], J), 0.5, "a repeated work counts once");
});

test("nDCG@k uses gains 2^grade − 1 and a log2(rank + 1) discount", () => {
  close(ndcgAt(10, ["OL1W", "OL2W", "OL3W"], J), 1);
  // (1 + 3/log2 3 + 7/2) / (7 + 3/log2 3 + 1/2) = 6.392789 / 9.392789
  close(ndcgAt(10, ["OL3W", "OL2W", "OL1W"], J), 6.392789 / 9.392789);
  // Duplicates are dropped before scoring: [OL2W, OL1W] = (3 + 7/log2 3) / 9.392789
  close(ndcgAt(10, ["OL2W", "OL2W", "OL1W"], J), (3 + 7 / Math.log2(3)) / 9.392789);
  close(ndcgAt(10, ["OL9W"], J), 0);
  close(ndcgAt(1, ["OL2W"], J), 3 / 7);
  assert.equal(ndcgAt(10, ["OL1W"], []), null);
});

test("percentiles are nearest-rank", () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 95), 5);
  assert.equal(percentile([10], 95), 10);
  assert.equal(
    percentile(
      Array.from({ length: 100 }, (_, i) => i + 1),
      95,
    ),
    95,
  );
  assert.throws(() => percentile([], 50));
});

const q = (id: string, category: GoldQuery["category"], judgements: Judgement[]): GoldQuery => ({
  id,
  category,
  query: id,
  provenance: "test",
  judgements,
});

test("evaluate scores each query, keeps errors as zeros, and reports latency, duplicates and absent queries", async () => {
  const gold: GoldSet = {
    version: 1,
    queries: [
      q("A", "identifier", [J[0] as Judgement]),
      q("B", "topic", J),
      q("C", "author", [J[0] as Judgement]),
      q("D", "absent", []),
    ],
  };
  const answers: Record<string, string[]> = { A: ["OL1W"], B: ["OL3W", "OL2W", "OL1W", "OL2W"], D: ["OL5W"] };
  let t = 0;
  const report = await evaluate(
    gold,
    async (query) => {
      t += query.id === "B" ? 30 : 10; // the clock advances while the search runs
      if (query.id === "C") throw new Error("search failed");
      return { works: answers[query.id] ?? [] };
    },
    { clock: () => t },
  );
  assert.equal(report.queries, 4);
  assert.equal(report.scored, 3, "the absent query is not scored");
  assert.equal(report.errors, 1);
  const byId = Object.fromEntries(report.results.map((r) => [r.id, r]));
  assert.equal(byId.A?.recallAt10, 1);
  assert.equal(byId.C?.recallAt10, 0, "a failed search scores 0, it is not dropped");
  assert.equal(byId.C?.error, "search failed");
  assert.equal(byId.B?.duplicates, 1);
  close(byId.B?.ndcgAt10 ?? null, 6.392789 / 9.392789);
  assert.equal(report.queriesWithDuplicates, 1);
  assert.equal(report.absentQueriesReturningWorks, 1);
  close(report.meanRecallAt10, (1 + 1 + 0) / 3);
  assert.deepEqual([byId.A?.latencyMs, byId.B?.latencyMs], [10, 30]);
  assert.equal(report.latencyP50Ms, 10);
  assert.equal(report.latencyP95Ms, 30);
  assert.equal(report.byCategory.topic?.queries, 1);
  assert.equal(report.byCategory.absent?.scored, 0);
});

test("a malformed gold set is refused with every problem named", () => {
  const bad = `version: 1
queries:
  - {id: Q1, category: identifier, query: "x", provenance: p, judgements: [{work: OL1W, grade: 3, basis: b}]}
  - {id: Q1, category: identifier, query: "y", provenance: p, judgements: [{work: OL1W, grade: 3, basis: b}]}
  - {id: Q2, category: absent, query: "z", provenance: p, judgements: [{work: OL1W, grade: 3, basis: b}]}
  - {id: Q3, category: topic, query: "w", provenance: p, judgements: [{work: OL1M, grade: 1, basis: b}]}
  - {id: Q4, category: shopping, query: "", provenance: "", judgements: []}
`;
  assert.throws(
    () => loadGoldSet(bad),
    (e: unknown) => {
      assert.ok(e instanceof GoldSetError);
      for (const m of [
        "query Q1: duplicate id",
        "query Q2: an absent query has judgements",
        "query Q3: work key OL1M is not an Open Library work id",
        "query Q3: no relevant work",
        "query Q4: unknown category shopping",
        "query Q4: empty query",
        "query Q4: no provenance",
      ])
        assert.ok(e.message.includes(m), `missing: ${m}`);
      return true;
    },
  );
});

test("the committed gold set is valid, diverse and internally consistent", async () => {
  const gold = loadGoldSet(readFileSync(GOLD_FILE, "utf8"));
  assert.ok(gold.queries.length >= 50, `${gold.queries.length} queries; the task asks for at least 50`);
  for (const c of GOLD_CATEGORIES) {
    const n = gold.queries.filter((x) => x.category === c).length;
    assert.ok(n >= 4, `category ${c} has ${n} queries`);
  }
  // AX-043.03 asks for exact identifiers, obscure works, multilingual terms, broad questions,
  // ambiguous names, ancient records and external-only resources.
  const queries = gold.queries.map((x) => x.query);
  assert.ok(
    queries.some((x) => /^(isbn )?97[89]\d{10}$/i.test(x)) && queries.some((x) => /^OL\d+[WM]$/.test(x)),
  );
  assert.ok(
    queries.some((x) => /[^\p{ASCII}]/u.test(x)),
    "some queries use non-ASCII letters",
  );
  // An oracle that returns the judged works best first scores 1 on every scored query.
  const report = await evaluate(gold, async (query) => ({
    works: [...query.judgements].sort((a, b) => b.grade - a.grade).map((j) => j.work),
  }));
  assert.equal(report.meanRecallAt10, 1);
  assert.equal(report.meanNdcgAt10, 1);
  assert.equal(report.scored, gold.queries.filter((x) => x.category !== "absent").length);
});

test("the founder's thresholds are checked gate by gate", async () => {
  const gold = loadGoldSet(readFileSync(GOLD_FILE, "utf8"));
  const oracle = async (query: GoldQuery) => ({
    works: [...query.judgements].sort((a, b) => b.grade - a.grade).map((j) => j.work),
  });
  let t = 0;
  const fast = await evaluate(
    gold,
    async (query) => {
      t += 20;
      return oracle(query);
    },
    { clock: () => t },
  );
  const passing = assessThresholds(gold, fast);
  assert.equal(passing.length, 9);
  assert.deepEqual(
    passing.filter((g) => !g.pass),
    [],
    "an oracle at 20 ms passes every gate",
  );

  // One identifier query answered second, slow searches, repeated works and one failure.
  const first = gold.queries.find((x) => x.category === "identifier") as GoldQuery;
  const name = gold.queries.find((x) => x.category === "author") as GoldQuery;
  t = 0;
  const degraded = await evaluate(
    gold,
    async (query) => {
      t += query.category === "topic" ? 400 : 120;
      if (query.id === name.id) throw new Error("timeout");
      const a = await oracle(query);
      if (query.id === first.id) return { works: ["OL1W", ...a.works] };
      if (query.category === "absent") return { works: ["OL1W", "OL1W"] };
      return a;
    },
    { clock: () => t },
  );
  const gate = Object.fromEntries(assessThresholds(gold, degraded).map((g) => [g.gate, g]));
  assert.equal(gate["identifier queries with a grade-3 work first"]?.actual, "11 of 12");
  assert.equal(gate["identifier queries with a grade-3 work first"]?.pass, false);
  assert.equal(gate["latency p50"]?.actual, "120 ms");
  assert.equal(gate["latency p50"]?.pass, false);
  assert.equal(gate["latency p95"]?.actual, "400 ms");
  assert.equal(gate["latency p95"]?.pass, false);
  assert.equal(gate["result lists with a repeated work"]?.actual, "4");
  assert.equal(gate["failed searches"]?.pass, false);
  assert.equal(gate["mean recall@10 (known-item titles)"]?.pass, true);
  // 7 of 8 name queries are perfect and one failed: 7/8 = 0.875 passes 0.80.
  assert.equal(gate["mean recall@10 (names)"]?.actual, "0.875");
  assert.equal(gate["mean recall@10 (names)"]?.pass, true);

  // The category gates use their own queries. Every English-title query finding nothing leaves the
  // overall mean at 48/58 = 0.828 (passes) and known-item titles at 20/30 (fails); every author
  // query finding nothing leaves 54/58 = 0.931 (passes) and names at 4/8 (fails).
  const without = async (category: GoldQuery["category"]) =>
    Object.fromEntries(
      assessThresholds(
        gold,
        await evaluate(gold, async (query) => (query.category === category ? { works: [] } : oracle(query))),
      ).map((g) => [g.gate, g]),
    );
  const titles = await without("english_title");
  assert.equal(titles["mean recall@10 (scored queries)"]?.actual, "0.828");
  assert.equal(titles["mean recall@10 (scored queries)"]?.pass, true);
  assert.equal(titles["mean recall@10 (known-item titles)"]?.actual, "0.667");
  assert.equal(titles["mean recall@10 (known-item titles)"]?.pass, false);
  const authors = await without("author");
  assert.equal(authors["mean recall@10 (scored queries)"]?.pass, true);
  assert.equal(authors["mean recall@10 (names)"]?.actual, "0.500");
  assert.equal(authors["mean recall@10 (names)"]?.pass, false);
});

test("the identifier gate needs the identified work (grade 3) first, not any judged work", async () => {
  const gold: GoldSet = {
    version: 1,
    queries: [
      q("I", "identifier", [
        { work: "OL1W", grade: 3, basis: "t" },
        { work: "OL2W", grade: 2, basis: "t" },
      ]),
    ],
  };
  const gateFor = async (works: string[]) =>
    assessThresholds(gold, await evaluate(gold, async () => ({ works }))).find((g) =>
      g.gate.startsWith("identifier"),
    );
  assert.equal((await gateFor(["OL1W", "OL2W"]))?.pass, true);
  assert.equal((await gateFor(["OL2W", "OL1W"]))?.pass, false);
});
