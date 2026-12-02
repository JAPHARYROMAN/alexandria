// M03-end review mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it
// fail). One mutant per review fix (verification/evidence/M03/review-findings.md): each applies its
// edits (every `find` must occur exactly once in its file), rebuilds the web app when a file of it
// changed, runs the named test files and restores the original bytes. Core mutants need no build:
// the web test harness serves the API in-process from the core sources.
//   node tools/m03/mutation-check-review.mjs [name filter] > verification/evidence/M03/review-mutation-checks.txt
// DRY=1 only checks that every mutant applies (changes nothing).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const E2E = "packages/web/e2e";
const PAGES = `${E2E}/pages.test.ts`;
const NOMOCK = `${E2E}/no-mock-gate.test.ts`;
const T = "packages/core/test";
const QUERY = `${T}/search/query.test.ts`;
const FED = `${T}/search/federation.test.ts`;
const PASSPORT = `${T}/catalogue/passport.test.ts`;
const SLOT = `${T}/discovery/shared-send-slot.test.ts`;
const READ_TIME = `${T}/search/read-time-rights.test.ts`;
const MIG11 = "db/migrations/0011_m03_reaudit_read_time_events.sql";

const C = "packages/core/src";
const HTTP = `${C}/api/http.ts`;
const DOCS = `${C}/search/documents.ts`;
const QUERY_SRC = `${C}/search/query.ts`;
const PASSPORT_SRC = `${C}/catalogue/passport.ts`;
const FED_SRC = `${C}/search/federation.ts`;
const REGISTRY = `${C}/discovery/source-registry.ts`;
const QUOTA = `${C}/discovery/request-quota.ts`;
const TRANSPORT = `${C}/discovery/http-transport.ts`;
const SOURCE_T = `${C}/discovery/source-transport.ts`;
const SHARED = `${C}/discovery/shared-send-slot.ts`;
const API = "packages/web/lib/api.ts";
const PROXY = "packages/web/proxy.ts";
const SEARCH_PAGE = "packages/web/app/page.tsx";
const WORK_PAGE = "packages/web/app/works/[id]/page.tsx";
const GATE = "tools/check-no-mock-data.mjs";

/** [name, [[file, find, replace], ...], tests] */
const MUTATIONS = [
  // A-H1: a revocation is never served after it is recorded.
  [
    "A-H1: rights not applied before a read",
    [[HTTP, "    await applyRecordedRightsChanges(options.db);\n", ""]],
    [PASSPORT],
  ],
  [
    "A-H1: time pass skipped at read",
    [[DOCS, "const works = pending.timed ? await timePass(db, undefined, waitMs) : 0;", "const works = 0;"]],
    [PASSPORT],
  ],
  [
    "A-H1: consumer loop runs nothing",
    [[DOCS, "    running = runSearchConsumerCycle(db)\n", "    running = Promise.resolve()\n"]],
    [PASSPORT],
  ],
  // A-L4: a merged work is redirected only to a work that is shown.
  [
    "A-L4: merge target not required to be shown",
    [
      [
        PASSPORT_SRC,
        'if (into !== workId && row.shown) return { kind: "merged", into };',
        'if (into !== workId) return { kind: "merged", into };',
      ],
    ],
    [PASSPORT],
  ],
  // A-L1..A-L3 and the language filter.
  [
    "A-L1: prototype names read as scopes",
    [
      [QUERY_SRC, "Object.hasOwn(IDENTIFIER_SCOPES, p)", "p in IDENTIFIER_SCOPES"],
      // Both guards: an unknown type is also refused by normalizeIdentifier, so either alone suffices.
      [
        "packages/core/src/catalogue/identifiers.ts",
        '    default:\n      return fail("not a known identifier type");\n',
        "",
      ],
    ],
    [QUERY],
  ],
  [
    "A-L2: control characters accepted",
    [[QUERY_SRC, String.raw`if (/[\u0000-\u001f\u007f]/.test(q))`, "if (false)"]],
    [QUERY],
  ],
  [
    "A-L2: unknown route not named",
    [[HTTP, 'throw new ApiError("unknown_route", ', 'throw new ApiError("not_found", ']],
    [QUERY],
  ],
  [
    "A-L2: bad request target unhandled",
    [
      [
        HTTP,
        'throw new ApiError("invalid_parameter", "the request target is not a valid URL");',
        'throw new Error("bad target");',
      ],
    ],
    [QUERY],
  ],
  [
    "A-L3: language tags not matched by primary subtag",
    [[DOCS, 'const c = code.toLowerCase().split("-")[0] ?? "";', "const c = code.toLowerCase();"]],
    [QUERY],
  ],
  // A-M3: withdrawn sources leave nothing cached.
  [
    "A-M3: policy change keeps the cache",
    [
      [
        REGISTRY,
        '      await tx.query("delete from federation_cache where source_id = $1", [sourceId]);\n    await recordAudit',
        "      void 0;\n    await recordAudit",
      ],
    ],
    [FED],
  ],
  [
    "A-M3: disabling keeps the cache",
    [
      [
        REGISTRY,
        '    await tx.query("delete from federation_cache where source_id = $1", [sourceId]);\n    // Kill switch',
        "    // Kill switch",
      ],
    ],
    [FED],
  ],
  [
    "A-M3: late answer stored after withdrawal",
    [[FED_SRC, "      if (rows.length === 0) return;\n", ""]],
    [FED],
  ],
  // A-M2: federation's share, its deadline and its in-flight cap.
  [
    "A-M2: share not enforced",
    [
      [
        QUOTA,
        "        and ($2::int = 0 or d.federation_requests",
        "        and (true or d.federation_requests",
      ],
    ],
    [FED],
  ],
  [
    "A-M2: no share means unlimited",
    [[QUOTA, "and ($2::int = 0 or coalesce(s.federation_daily_request_budget, 0) >= 1)", "and true"]],
    [FED],
  ],
  [
    "A-M2: unit not refunded",
    [[TRANSPORT, 'if (!sent && typeof refund === "function")', 'if (false && typeof refund === "function")']],
    [SLOT, FED],
  ],
  [
    "A-M2: sent after the deadline (all three checks)",
    [
      [
        SHARED,
        "    if (deadline !== undefined && performance.now() + pollMs >= deadline) return null;\n",
        "",
      ],
      [SHARED, "    if (deadline !== undefined && performance.now() + wait >= deadline) return null;\n", ""],
      [TRANSPORT, "      if (deadline !== undefined && performance.now() >= deadline) throw late();\n", ""],
    ],
    [SLOT, FED],
  ],
  [
    "A-M2: no in-flight cap",
    [[FED_SRC, "if (!p && this.#inflightOf(a.sourceId) >= MAX_LOOKUPS_IN_FLIGHT)", "if (!p && false)"]],
    [FED],
  ],
  [
    "A-M2: unsent lookup reported as failed",
    [[FED_SRC, "if (e instanceof SendDeadlineError) return TIMED_OUT;", "if (false) return TIMED_OUT;"]],
    [FED],
  ],
  // A-M4: the envelope holds across processes.
  [
    "A-M4: registry transport without the shared slot",
    [[SOURCE_T, "    sendSlot: sharedSendSlot(db, sourceId, { leaseMs }),\n", ""]],
    [SLOT],
  ],
  [
    "A-M4: slot not exclusive",
    [[SHARED, "and (c.holder is null or c.held_until < clock_timestamp())", "and true"]],
    [SLOT],
  ],
  [
    "A-M4: lease never ends",
    [[SHARED, "and (c.holder is null or c.held_until < clock_timestamp())", "and (c.holder is null)"]],
    [SLOT],
  ],
  [
    "A-M4: start not paced",
    [
      [SHARED, "    if (wait > 0) await sleep(Math.ceil(wait));\n", ""],
      [SHARED, "where source_id = $1 and next_start <= clock_timestamp()", "where source_id = $1"],
    ],
    [SLOT],
  ],
  // B findings: the web app.
  [
    "B-M1: withheld sources not flagged",
    [[DOCS, "sourcesWithheld: allRecords.n > listedNotWithdrawn,", "sourcesWithheld: false,"]],
    [PAGES],
  ],
  [
    "B-M1: withheld work reads as entered directly",
    [[WORK_PAGE, "        w.sources_withheld ? null : (", "        false ? null : ("]],
    [PAGES],
  ],
  [
    "B-M2: count back in the filtered message",
    [
      [
        QUERY_SRC,
        '" matches works in the catalogue, but none pass the filters.',
        '" matches 3 works in the catalogue, but none pass the filters.',
      ],
    ],
    [PAGES],
  ],
  [
    "B-M2: no link to search without the filters",
    [[SEARCH_PAGE, '{page.explanation.code === "filtered_out" ? (', "{false ? ("]],
    [PAGES],
  ],
  [
    "B-M3: gateway 404 read as a missing work",
    [
      [
        API,
        'return f.status === 404 && f.code === "not_found" && !f.movedTo;',
        "return f.status === 404 && !f.movedTo;",
      ],
    ],
    [PAGES],
  ],
  [
    "B-M4: answer of the wrong shape accepted",
    [
      [
        API,
        '    if (shape(body)) return { kind: "ok", body, correlationId };',
        '    if (isObject(body)) return { kind: "ok", body: body as T, correlationId };',
      ],
    ],
    [PAGES],
  ],
  [
    "B-M4: forged failure header passed through",
    [[PROXY, "  headers.delete(WORK_FAILURE_HEADER);\n", ""]],
    [PAGES],
  ],
  [
    "B-L1: check again offered after a policy refusal",
    [
      [
        FED_SRC,
        'e instanceof ConnectorError && (e.errorClass === "transient" || e.errorClass === "rate_limited"),',
        "true,",
      ],
    ],
    [PAGES],
  ],
  [
    "B-L2: API timeout not configurable",
    [[API, "return Number.isInteger(n) && n > 0 ? n : 8000;", "return 8000;"]],
    [PAGES],
  ],
  [
    "B-L3: start again repeats a refused query",
    [[SEARCH_PAGE, ': result.field === "q"', ": false"]],
    [PAGES],
  ],
  [
    "B-L4: failed search page indexable",
    [
      [
        SEARCH_PAGE,
        "...(failed ? { robots: { index: false } } : {})",
        "...(false ? { robots: { index: false } } : {})",
      ],
    ],
    [PAGES],
  ],
  [
    "B-L4: failed work page indexable",
    [[WORK_PAGE, 'return { title: "Work", robots: { index: false } };', 'return { title: "Work" };']],
    [PAGES],
  ],
  // B-M5: the no-mock gate.
  [
    "B-M5: gate skips unread file types",
    [[GATE, "  if (!READ.test(path)) {", "  if (!READ.test(path)) return;\n  if (false) {"]],
    [NOMOCK],
  ],
  [
    "B-M5: gate reads one line at a time",
    [
      [
        GATE,
        "    for (const m of text.matchAll(rule.pattern)) {",
        '    for (const m of text.split("\\n").flatMap((l) => [...l.matchAll(rule.pattern)])) {',
      ],
    ],
    [NOMOCK],
  ],
  ["B-M5: gate passes an empty scan", [[GATE, "if (scanned.length === 0) {", "if (false) {"]], [NOMOCK]],
  [
    "B-M5: gate misses split arrays",
    [[GATE, String.raw`pattern: /([=:(,?]|\breturn|=>)\s*\[\s*\{/g,`, String.raw`pattern: /=\s*\[\{/g,`]],
    [NOMOCK],
  ],
  // Re-audit of the fixes (R-): each fix of a re-audit finding or mutation survivor. The race tests
  // in read-time-rights.test.ts and the S2b test need PostgreSQL: run with DATABASE_URL.
  [
    "R-N1: no document writer lock",
    [[DOCS, '  await tx.query("select pg_advisory_xact_lock($1)", [SEARCH_WRITER_LOCK]);\n', ""]],
    [READ_TIME],
  ],
  [
    "R-N1: rights evaluated at the transaction's start",
    [[DOCS, '"select clock_timestamp()::text as at"', '"select now()::text as at"']],
    [READ_TIME],
  ],
  [
    "R-N2: merges and splits not applied before reads",
    [
      [
        MIG11,
        "\n        or (new.topic = 'work.changed' and new.payload ->> 'change' in ('merged', 'split')))\n  execute",
        ")\n  execute",
      ],
    ],
    [READ_TIME],
  ],
  [
    "R-N6: rights events not marked for the read",
    [[MIG11, "when (new.topic in ('rights.decided', 'rights.revoked')", "when (new.topic in ('none')"]],
    [READ_TIME, PASSPORT],
  ],
  [
    "R-S1: only the first batch applied before a read",
    [[DOCS, "        if (n === 0) break;\n", "        break;\n"]],
    [READ_TIME],
  ],
  [
    "R-N5: the loop dead-letters rights events",
    [[DOCS, "[...DRAINABLE_TOPICS]", "[...SEARCH_TOPICS]"]],
    [READ_TIME],
  ],
  [
    "R-N5: unapplied rights answered as a server error",
    [[HTTP, "else if (e instanceof RightsNotAppliedError)", "else if (e === null)"]],
    [READ_TIME],
  ],
  [
    "R-N7: no limit on the wait for the writer lock",
    [
      [
        DOCS,
        "  if (waitMs !== undefined) await tx.query(`set local lock_timeout",
        "  if (false) await tx.query(`set local lock_timeout",
      ],
    ],
    [READ_TIME],
  ],
  [
    "R-N8: start taken for a source disabled during the wait",
    [
      [
        SHARED,
        "\n          and exists (select 1 from source s where s.id = $1 and s.status = 'approved')",
        "",
      ],
      [SHARED, 'if (r && r.status !== "approved")', "if (r === null)"],
    ],
    [SLOT],
  ],
  [
    "R-S2a: registry transports get a 1 ms lease",
    [
      [
        SOURCE_T,
        "const leaseMs = 2 * (timeoutMs ?? 30_000)",
        "const leaseMs = 1 || 2 * (timeoutMs ?? 30_000)",
      ],
    ],
    [SLOT],
  ],
  [
    "R-S4: the transport ignores the deadline after the in-process slot",
    [[TRANSPORT, "      if (deadline !== undefined && performance.now() >= deadline) throw late();\n", ""]],
    [SLOT],
  ],
  ["R-S2b: cache stored without the share lock", [[FED_SRC, "\n          for share`,", "`,"]], [FED]],
  [
    "R-S3: redirect follow-up sent without the query's deadline",
    [[FED_SRC, ".json`, deadline);", ".json`, Number.POSITIVE_INFINITY);"]],
    [FED],
  ],
  [
    "R-N9: a lookup's transport is not closed",
    [[FED_SRC, "      (t as { close?: () => void }).close?.();\n", ""]],
    [FED],
  ],
  ["R-N4: a held identifier is looked up", [[FED_SRC, "        if (held)\n", "        if (false)\n"]], [FED]],
  [
    "R-N4: cached answers kept after a rights change",
    [
      [
        DOCS,
        "  if (ids.length === 0) return;\n  await tx.query(\n    `delete from federation_cache c",
        "  if (ids.length >= 0) return;\n  await tx.query(\n    `delete from federation_cache c",
      ],
    ],
    [FED],
  ],
  [
    "R-N4: a held identifier said to be absent",
    [[QUERY_SRC, "if (ids.length > 0 && held)", "if (false)"]],
    [FED],
  ],
  [
    "R-N12: records the source withdrew counted as withheld",
    [[DOCS, "\n        and state <> 'withdrawn'`,", "`,"]],
    [PASSPORT],
  ],
  [
    "R-N10: search answer entries not checked",
    [
      [API, "    results: arrayOf(searchResult),", "    results: (v: unknown) => isArray(v),"],
      [API, "    coverage: arrayOf(coverage),", "    coverage: (v: unknown) => isArray(v),"],
    ],
    [PAGES],
  ],
  [
    "R-N10: nested fields not checked",
    [
      [
        API,
        "    isObject(v) && Object.entries(fields).every(([k, c]) => c(v[k]));",
        "    isObject(v) && fields !== null;",
      ],
    ],
    [PAGES],
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, { ...options, encoding: "utf8", timeout: 900_000 });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const inApp = (file) =>
  file.startsWith("packages/web/app/") || file.startsWith("packages/web/lib/") || file === PROXY;
const build = () => run(process.execPath, ["next-cli.mjs", "build"], { cwd: "packages/web" });

const files = [...new Set(MUTATIONS.flatMap((m) => m[1].map((e) => e[0])))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();
console.log(
  `# M03-end review mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted review fixes.`,
);
console.log(
  "# Each fix is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(
  "# Mutants in the web app (app/, lib/, proxy.ts) rebuild it first; core, test-side and gate mutants do not.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);

const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
let built = true; // the build on disk matches the sources (the caller built before running)
for (const [name, edits, tests] of chosen) {
  const originals = new Map(edits.map(([f]) => [f, readFileSync(f, "utf8")]));
  const texts = new Map(originals);
  const missing = edits.filter(([f, find]) => (texts.get(f) ?? "").split(find).length - 1 !== 1);
  if (missing.length > 0) {
    console.log(
      `${name.padEnd(52)} -> NOT APPLIED (a pattern is not found exactly once in ${missing.map((m) => m[0]).join(", ")})`,
    );
    survived++;
    continue;
  }
  if (process.env.DRY) {
    console.log(`${name.padEnd(52)} -> applies`);
    continue;
  }
  let result;
  let note = "";
  try {
    for (const [f, find, replace] of edits)
      texts.set(
        f,
        (texts.get(f) ?? "").replace(find, () => replace),
      );
    for (const [f, text] of texts) writeFileSync(f, text);
    if (edits.some(([f]) => inApp(f))) {
      built = false;
      const b = build();
      if (b.status !== 0) note = " (build failed)";
      result = b.status !== 0 ? b : run(process.execPath, ["--test", ...tests]);
    } else {
      if (!built) {
        if (build().status !== 0) throw new Error("rebuild from restored sources failed");
        built = true;
      }
      result = run(process.execPath, ["--test", ...tests]);
    }
  } finally {
    for (const [f, text] of originals) writeFileSync(f, text);
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const which = tests.map((t) => t.replace(`${E2E}/`, "").replace(`${T}/`, "")).join(" + ");
  const first = /^✖ (.+?) \(\d[\d.]*ms\)$/m.exec(result.stdout ?? "")?.[1] ?? "";
  console.log(
    `${name.padEnd(52)} -> ${which}: exit ${result.status}, ${failed} failed${note}  ${caught ? "CAUGHT" : "SURVIVED"}${first ? `\n    first failing test: ${first}` : ""}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
const rebuilt = built || build().status === 0;
console.log(
  `# files byte-identical after the run: ${restored}; web app rebuilt from restored sources: ${rebuilt}`,
);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored && rebuilt ? 0 : 1;
