# M03 search thresholds (Doc IX)

**Status:** set by the founder on 2026-12-01 ("Proposed set"), before any evaluation run and before any search ranking existed. These thresholds are not lowered after a run (Doc IX). A run that misses one is reported as missed, and its results are recorded unedited.

**Applies to:**
- gold set `gold-queries.yaml` version 1;
- the working set `alexandria_m03_working` (997 works);
- the M03 search (M03-T02) on local PostgreSQL 19.0 (Docker) on the development machine;
- queries run once each, in order, warm, one at a time.

The harness encodes these thresholds as `M03_THRESHOLDS` and checks them with `assessThresholds` (`packages/core/src/search/evaluation.ts`).

| # | Gate | Threshold | Queries |
|---|---|---|---|
| 1 | Identifier queries: a work judged grade 3 is the first result | 12 of 12 | identifier |
| 2 | Mean recall@10, all scored queries | ≥ 0.80 | 58 |
| 3 | Mean nDCG@10, all scored queries | ≥ 0.70 | 58 |
| 4 | Mean recall@10, known-item titles | ≥ 0.90 | english_title, non_english_title, obscure, early (30) |
| 5 | Mean recall@10, names | ≥ 0.80 | ambiguous_name, author (8) |
| 6 | Latency p50 | ≤ 100 ms | 62 |
| 7 | Latency p95 | ≤ 250 ms | 62 |
| 8 | Result lists with a repeated work | 0 | 62 |
| 9 | Queries whose search failed | 0 | 62 |

**Reported, not gated:**
- Topic queries (8): source subjects are not in the search documents (ADR-006), so topic retrieval is a known gap.
- Absent queries (4): how many returned works. The zero-result explanation is checked by the M03-T02 contract tests.
- Per-category means.
