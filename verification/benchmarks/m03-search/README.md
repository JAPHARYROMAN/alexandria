# M03 search gold query set (M03-T03)

The gold set is `gold-queries.yaml`: 62 labelled queries and 107 judgements. It was committed before the first evaluation run. When it was written, no search ranking existed (M03-T02 had not started). The harness is `packages/core/src/search/evaluation.ts`. Thresholds are in `thresholds.md`. Requirements: AX-043.03 (a diverse gold query set; retrieval success, duplicates, latency, coverage) and AX-110.02 (representative benchmarks, not invented targets presented as measured).

## Working set
- **Database:** `alexandria_m03_working`. It is an offline replay of the M02-T06 live capture (`var/live/m02-t06`, 3,311 Open Library responses, kept outside the repository) and contains 997 active works.
- **Fingerprint:** the search document set sha256 `0e50578a…a7ff` (`verification/evidence/M03/search-documents-working-set.txt`).
- **Keys:** works are named by their Open Library work id, which is stable across rebuilds. Database ids are not.

## How the gold set was made
1. **Targets were drawn, not chosen.**
   - `tools/m03/gold-select.ts` defines one pool per category in SQL, ordered by Open Library id, and draws from it with a seeded generator (seed 20261201).
   - Its output is `selection.json` and reproduces byte for byte from the working set.
   - A provenance such as "isbn13 #2" means the second draw from the `isbn13` pool.
2. **The pool rules were corrected once, after the first draw and before any query was written:**
   - The surname rule now reads "Surname, Given" names correctly. The first rule took "George" as the surname of "Howe, George".
   - The surname rule now counts distinct names. One person recorded twice is not an ambiguity.
   - One early work is excluded with its reason, recorded in the tool: Sartor resartus entered the pool only through a source edition dated year 19; it was published in 1833–34.
   - These corrections changed only the ambiguous-name and early pools. Every other draw is identical to the first.
3. **Each query was written from its target by the category's fixed rule** (table below), not composed freely.
4. **Absent queries** name works that are in RECORDED Open Library fixtures (`packages/core/test/discovery/fixtures/open-library/`) but not in the working set. Their absence was checked by Open Library id, by title and by ISBN.
5. **Judgements:**
   - `tools/m03/gold-pool.ts` lists every candidate work for each query by simple rules that are independent of any ranking (though not of the indexed fields: a relevant work sharing none of the query's words in a title, edition title or creator is never judged; see the M03-end review correction in verification/evidence/M03/gold-set.txt): identifier containment, all or half of the query's content words in a title, edition title or creator, or the source's subject tag for topic queries. The full sheet is `pools.txt`.
   - Each candidate was graded by the scale below; every unlisted work counts as 0.
   - Same-creator siblings of each known-item target were also checked for separate catalogue records of the same work (found: Euclid's *Elements* ×3, Nisard's *Histoire des livres populaires* ×2, *Perspectives on African literature* ×2).
   - Every judged work was confirmed active in the working set (104 of 104).

| Category | Queries | Rule for the query text |
|---|---|---|
| identifier | 12 | The identifier as stored: 5 ISBN-13, 4 ISBN-10 (4 of the 9 with an "isbn" prefix), 2 work and 1 edition Open Library ids. |
| english_title | 10 | The most frequent English edition title, lowercased, with no leading article and no trailing punctuation. |
| non_english_title | 10 | The edition title as recorded, in German, French, Arabic (Latin script) or Latin, without trailing punctuation. |
| ambiguous_name | 4 | A surname shared by differently named creators, alone. |
| author | 4 | A creator of two or more works, by display name. |
| obscure | 6 | Works with the fewest editions in the set (two): the title up to its subtitle, lowercased. |
| topic | 8 | A source subject heading tagged on 3 to 10 works, lowercased, with dates and inversion commas removed. |
| early | 4 | Works with an edition before 1600: the title followed by the first creator's name. |
| absent | 4 | A title or ISBN from a recorded fixture of a work not in the working set. |

## Grades
| Grade | Meaning |
|---|---|
| 3 | The work the query identifies, including a separate catalogue record of the same work. For name queries: a work the named person or body is a recorded creator of. |
| 2 | A correct answer to a topic query: the source tags the work with the subject, or its title names the topic. |
| 1 | Related only by a word or a loose sense. Counts in nDCG, not in recall. |
| 0 | Not relevant. Also every unlisted work. |

## Metrics (as implemented in `evaluation.ts`)
- **recall@10:** the relevant works (grade 2 or 3) among the first 10 distinct results, divided by the number of relevant works or 10, whichever is smaller. A perfect ranking therefore scores 1 even when more than 10 works are relevant.
- **nDCG@10:** gains of 2^grade − 1, a log2(rank + 1) discount, normalized by the ideal ordering of all judged works.
- **Repeated works:** a work repeated in one result list counts once and is reported as a duplicate.
- **Scope of the means:** recall and nDCG are means over the 58 scored queries. Absent queries are not scored. The report counts how many of them returned works.
- **Failures:** a query whose search fails scores 0 and is reported with its error. It is not dropped.
- **Latency:** p50 and p95 by nearest rank over all 62 queries, each run once in order.
- **Reporting:** per-category means are reported next to the overall means.

## Limitations
- **The judge is an AI agent,** the same agent that will build the search (M03-T02). No human judge has reviewed the set. Freezing it before any ranking exists, drawing targets by seed and writing queries by rule limit the bias but do not remove it.
- **The queries are not from real users:** none exist yet. The set measures known-item retrieval, names, languages and topics on this working set, not user satisfaction.
- **Topic judgements follow the source's subject tags.** Subjects are not canonical fields and are not in the search documents (ADR-006), so topic retrieval is expected to be weak. This is a gap to measure, not hide.
- **Languages:** the working set is skewed to English (884 of 997 works have an English edition). Non-English queries cover German, French, Latin and an Arabic edition with a Latin-script title. There is no query in a non-Latin script.
- **One source:** every work comes from Open Library, so source coverage cannot be measured here. It is measured in T04 (federation) and T07.

## Runs
Each run is recorded as produced by `tools/m03/evaluate.ts` (JSON report and console output) and never edited. A run after any change to the search is a new run, reported next to the earlier ones.

| Run | Date (UTC) | Code | Index | Result |
|---|---|---|---|---|
| [1](runs/run-1.txt) | 2026-12-01 | `1c231d5` (committed before the run) | version 2, set `8f51f089…` | All 9 gates pass. Recall@10 0.891, nDCG@10 0.896, p50 35.7 ms, p95 55.5 ms. Topic 0.211. 3 of 4 absent queries returned approximate matches (D-09). |
