# M03-T05 screenshots: VISUAL EVIDENCE ONLY

These images show how the search and work pages look at 375, 768 and 1440 px wide. They are **not**
evidence that the pages behave correctly. Behaviour is verified by the web state tests
(`packages/web/e2e/pages.test.ts`, run by `npm run test:web` and in CI). Accessibility, contrast and
the keyboard journey are verified in M03-T06, not here.

- **Taken by:** `tools/m03/web-screenshots.ts`, from the production build (`npm run build:web`, then
  `next start`), with Chromium driven by Playwright 1.65.2, full-page.
- **Data:** the M03 working set (`alexandria_m03_working`, 997 indexed works replayed from the M02
  live capture). The core API ran in the same process with federation **off**, so no request left the
  machine and no page shows external results or source coverage.
- **Pages** (each at 375×812, 768×1024 and 1440×900):

  | Page | File | What it shows |
  |---|---|---|
  | Empty search | `search-empty-<width>.png` | The search form before a query. |
  | Results | `search-results-<width>.png` | The results for "principia": each work's own source record is linked, and its edition records are counted. |
  | Approximate only | `search-approximate-<width>.png` | "canterbery tales": the D-09 notice that only similar spellings matched. |
  | Work page | `work-<width>.png` | The first result's passport: about, editions, sources and provenance, rights, assessments and links. |

- **Exact record:** `manifest.json` records, for each image, the query, the work id, the viewport, the
  page's width, its sha256, the Chromium version and the time taken. The tool fails if a page is
  wider than its viewport (no sideways scrolling on a phone).
- **Design:** the design tokens are a **DRAFT** pending the founder's approval of the brand identity
  (Doc VI). The colours, type and spacing shown here are not final.

Not shown: error, partial-source, external-result and 404 states. Those are covered by the web state
tests, not by images.
