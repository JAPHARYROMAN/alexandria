# ADR-008 — Web app: Next.js pinned and validated (M03-T05)

Status: **ACCEPTED within delegated authority.** ADR-002 named Next.js/React as the web candidate, "validate in M03-T06; pin there". M03-T05 needs the web app, so the founder approved installing Next.js and React with exact pins at M03 start. This ADR records the pins and the validation, done in T05 instead of T06. Listed for founder visibility in the M03 handover.
Date: 2026-12-02 · Milestone: M03 (T05) · Requirements: AX-065.02, AX-065.03, AX-024.02, AX-043.01 · Amends: ADR-002 (web UI row)

## Decision
1. **Pins** (exact; `packages/web/package.json` and the lockfile)
   - Runtime: `next` 16.4.6 and `react`/`react-dom` 19.3.1.
   - Dev only: `@types/react` 19.3.3, `@types/react-dom` 19.3.0, and `playwright` 1.65.2 (screenshots).
   - No other runtime dependency, no CSS framework, no web fonts (system font stacks).
2. **The web app is a client of the core HTTP API** (ADR-002, modular monolith)
   - Pages read `GET /api/v1/search` and `GET /api/v1/works/{id}` at `ALEXANDRIA_API_URL`.
   - They never read the database and import only types from `packages/core`.
   - Pages are rendered on the server for each request (`force-dynamic`, `cache: "no-store"`) and work without JavaScript. The exception was the 404 body (D-11), which is fixed in M03-T06 (see the addendum).
3. **Build and type checking**
   - Next.js 16 builds with Turbopack.
   - Its own type check is off (`typescript.ignoreBuildErrors`). Types are checked by the repository's TypeScript 7.0.2 (`tsc -p packages/web/tsconfig.json`, part of `npm run typecheck`), which the Next.js check does not run.
   - Next.js rewrote `tsconfig.json` on its first build (`allowJs`, `incremental`, `esModuleInterop`, `.next/types` includes). The rewrite is kept so later builds do not change the file.
4. **Telemetry off**
   - `packages/web/next-cli.mjs` runs the Next.js CLI with `NEXT_TELEMETRY_DISABLED=1`, so nothing about this project is sent to a third party.
   - Every script and test starts Next.js through it (`next telemetry status` reports Disabled).
5. **Gates**
   - `npm run check:no-mock` (`tools/check-no-mock-data.mjs`) fails on made-up-data words, fixture or test imports, data-file imports or literal record arrays in app code.
   - `npm run test:web` builds the app and runs `packages/web/e2e` against `next start`, the real API and a seeded database.
   - Both run in `npm run verify` and in CI. The state tests also run on PostgreSQL 19.0.

## Validation (2026-12-02, Windows 11, Node 26.13.1)
- `next build` exits 0 with this configuration, and `next start` serves the search and work pages.
- The 13 state tests pass on PGlite and on PostgreSQL 19.0.
- Screenshots were taken at 375, 768 and 1440 px with Chromium through Playwright.
- `npm audit` after install reported 0 vulnerabilities. The lockfile carries the Linux `@next/swc` binaries for CI.

## Consequences
- **404 body needs JavaScript (D-11; fixed in M03-T06 by the Proxy in the addendum).** In Next.js 16.4.6, a page that calls `notFound()` answers HTTP 404 with an empty HTML shell, and the not-found text is drawn by the browser from the React payload. This happens even for a one-line page. A missing work is still a correct 404 with `noindex`, but without JavaScript its body is blank. An address that matches no route is fully rendered on the server.
- A second toolchain (Turbopack/SWC) builds the web app; the core stays without a build step.
- The tsconfig rewrite and `next-env.d.ts` are Next.js conventions. `next-env.d.ts` and `.next/` are git-ignored.

## Addendum: M03-T06 (2026-12-02)
- **D-11 fixed with Next.js Proxy (founder decision).** `packages/web/proxy.ts` (matcher `/works/:id`) asks the API for the work before the page renders. When the API answers 404 without `moved_to`, the request is rewritten to an address that matches no route (`/_missing`, a private folder name). Next.js renders that not-found page in full on the server, with HTTP 404, `noindex` and the title "Not found · Alexandria", and the browser keeps the original address. Every other answer goes on to the page unchanged, and the page's own `notFound()` remains as the fallback. Cost: one extra API request per work-page view. With this, every page, including a missing work, works without JavaScript.
- **axe-core 4.14.1 (dev only, founder-approved).** It is MPL-2.0 and has no dependencies. It is injected into the page by the web tests through the already pinned Playwright; the `@axe-core/playwright` wrapper is not used.
- **CI** installs Playwright's pinned Chromium (`npx playwright install --with-deps chromium`) in both jobs, because the accessibility tests drive a browser.

## Alternatives considered
- **Plain server-rendered HTML from the core API:** fewer dependencies, but it would rebuild what Next.js provides (routing, streaming, client navigation) before M03-T06/T07 need it, and depart from ADR-002 without a measured reason.
- **Next.js's own type check during `next build`:** not evaluated. Kept off so that one command, run the same way locally and in CI, owns type checking for core and web.

## Verification
- `npm run verify` (typecheck of core and web, lint, no-mock gate, core suite, web build, web state tests).
- `verification/evidence/M03/web.txt`.

## Rollback
- Remove `packages/web`, its lockfile entries and the CI steps. The core API is unaffected.

## Approver
Founder (install approved at M03 start; this ADR is for visibility).
