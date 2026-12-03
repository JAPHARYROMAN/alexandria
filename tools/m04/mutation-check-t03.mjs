// M04-T03 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// The T03 invariants: the output keeps only allowlisted structure, escapes all text, and references
// nothing a browser would fetch; hostile archives are quarantined; the parser process has no
// network, files, processes or environment, a deadline and a heap cap, and every failure is
// classified; a parse needs a granted transform decision, records its manifest, and leaves the
// original as it was. Each mutant applies exact replacements (each pattern must occur exactly once),
// runs the named tests and restores the original bytes.
//   node tools/m04/mutation-check-t03.mjs [name filter] > verification/evidence/M04/parser-mutation-checks.txt
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const T = "packages/core/test";
const HOSTILE = `${T}/parser/hostile-corpus.test.ts`;
const ISOLATION = `${T}/parser/isolation.test.ts`;
const READER = `${T}/parser/reader-document.test.ts`;
const JOB = `${T}/processing/parse-job.test.ts`;
const S = "packages/core/src";
const DOC = `${S}/parser/document.ts`;
const ZIP = `${S}/parser/zip.ts`;
const EPUB = `${S}/parser/epub.ts`;
const RUN = `${S}/processing/run-parser.ts`;
const PJOB = `${S}/processing/parse-job.ts`;
const ART = `${S}/storage/artifacts.ts`;
const MIG = "db/migrations/0013_m04_parsed_derivatives.sql";

/** [name, file, [[find, replace], ...], tests] */
const MUTATIONS = [
  // The safe representation.
  [
    "output: script content kept",
    DOC,
    [['const DROP_CONTENT = new Set([\n  "script",', "const DROP_CONTENT = new Set(["]],
    [HOSTILE],
  ],
  [
    "output: event handlers and styles kept",
    DOC,
    [
      ["} else countDropped(k, ctx);", "} else kept[k] = v;"],
      [
        'const ATTRIBUTE_ORDER = ["lang", "dir", "title", "colspan", "rowspan", "scope", "start", "type", "reversed"];',
        'const ATTRIBUTE_ORDER = ["lang", "dir", "title", "colspan", "rowspan", "scope", "start", "type", "reversed", "onclick", "style", "src"];',
      ],
    ],
    [HOSTILE],
  ],
  ["output: text not escaped", DOC, [['.replace(/</g, "&lt;")', ""]], [HOSTILE]],
  [
    "output: quotes in attributes not escaped",
    DOC,
    [['escapeText(s).replace(/"/g, "&quot;")', "escapeText(s)"]],
    [HOSTILE],
  ],
  [
    "output: any scheme kept as a link",
    DOC,
    [
      [
        'if (/^[a-z][a-z0-9+.-]*:/i.test(bare) || bare.startsWith("//")) {',
        'if (/^[a-z][a-z0-9+.-]*:/i.test(bare) || bare.startsWith("//")) {\n    return { kind: "external", url: v };',
      ],
    ],
    [HOSTILE],
  ],
  ["limits: no depth limit", DOC, [["if (!out || stack.length > LIMITS.depth) {", "if (!out) {"]], [HOSTILE]],
  [
    "limits: no element budget",
    DOC,
    [["if (++ctx.budget.elements > LIMITS.elements)", "if (false)"]],
    [HOSTILE],
  ],
  // Archives.
  ["zip: entry count unlimited", ZIP, [["if (count > LIMITS.zip.entries)", "if (false)"]], [HOSTILE]],
  ["zip: unsafe names accepted", ZIP, [["if (!safeName(name))", "if (false)"]], [HOSTILE]],
  [
    "zip: compression ratio unchecked",
    ZIP,
    [["if (uncompressedSize > MIB && uncompressedSize > compressedSize * LIMITS.zip.ratio)", "if (false)"]],
    [HOSTILE],
  ],
  [
    "zip: overlapping entries accepted",
    ZIP,
    [["if ((ordered[i] as ZipEntry).localOffset < prev.dataStart + prev.compressedSize)", "if (false)"]],
    [HOSTILE],
  ],
  [
    "zip: inflate not bounded by the declared size",
    ZIP,
    [["maxOutputLength: Math.max(1, e.uncompressedSize)", "maxOutputLength: LIMITS.zip.entryBytes"]],
    [HOSTILE],
  ],
  ["zip: CRC-32 unchecked", ZIP, [["if (crc32(out) >>> 0 !== e.crc32)", "if (false)"]], [HOSTILE]],
  [
    "epub: paths may leave the archive",
    EPUB,
    [["if (parts.length === 0) return null;", "if (parts.length === 0) continue;"]],
    [HOSTILE],
  ],
  // The process.
  ["process: permission model off", RUN, [['"--permission",', ""]], [ISOLATION]],
  ["process: environment inherited", RUN, [["env: EMPTY_ENV,", "env: process.env,"]], [ISOLATION]],
  [
    "process: no deadline",
    RUN,
    [['setTimeout(() => kill("timeout"), timeoutMs)', "setTimeout(() => {}, timeoutMs)"]],
    [ISOLATION],
  ],
  [
    "process: heap exhaustion reported as a crash",
    RUN,
    [["/heap out of memory|Reached heap limit|Allocation failed/i", "/no such message/"]],
    [ISOLATION],
  ],
  [
    "process: an outcome for other bytes accepted",
    RUN,
    [["|| document.input?.sha256 !== sha256)", ")"]],
    [ISOLATION],
  ],
  // The job.
  ["job: transform decision not checked", PJOB, [["if (!evaluation.allowed)", "if (false)"]], [JOB]],
  [
    "job: quarantined input retried",
    PJOB,
    [['!(options.retry && existing.status === "failed")', "!options.retry"]],
    [JOB],
  ],
  [
    "job: failure state not recorded",
    PJOB,
    [["set status = $4, reason = $5", "set status = 'pending', reason = $5"]],
    [JOB],
  ],
  [
    "manifest: input hash is the output's",
    ART,
    [
      [
        '      d.original.sha256,\n      JSON.stringify({ action: "transform"',
        '      d.sha256,\n      JSON.stringify({ action: "transform"',
      ],
    ],
    [JOB],
  ],
  ["manifest: no work.changed event", ART, [['{ change: "derivative_stored",', '{ change: "other",']], [JOB]],
  [
    "db: derivatives not unique per processor version",
    MIG,
    [["create unique index artifact_derivative_uq", "create index artifact_derivative_uq"]],
    [JOB],
  ],
  // Determinism.
  [
    "determinism: anchors not from document order",
    DOC,
    [
      [
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source text to find, not a template
        "c.anchor = `${section}-${++k}`;",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source text to write, not a template
        "c.anchor = `${section}-${++k}-${Math.random().toString(36).slice(2, 6)}`;",
      ],
    ],
    [READER],
  ],
];

const run = (cmd, args, options = {}) =>
  spawnSync(cmd, args, { ...options, encoding: "utf8", timeout: 900_000 });
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const files = [...new Set(MUTATIONS.map((m) => m[1]))];
const before = new Map(files.map((f) => [f, hash(f)]));
const head = run("git", ["rev-parse", "--short", "HEAD"]).stdout.trim();
console.log(
  `# M04-T03 mutation checks, ${new Date().toISOString().slice(0, 10)}, HEAD ${head} plus the uncommitted T03 work.`,
);
console.log(
  "# Each invariant is broken in source; its tests must then FAIL: a non-zero exit with at least one failed test.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);

const only = process.argv[2];
const chosen = MUTATIONS.filter(([n]) => !only || n.includes(only));
let survived = 0;
for (const [name, file, edits, tests] of chosen) {
  const original = readFileSync(file, "utf8");
  const counts = edits.map(([find]) => original.split(find).length - 1);
  if (counts.some((c) => c !== 1)) {
    console.log(`${name.padEnd(50)} -> NOT APPLIED (pattern counts ${counts.join(",")})`);
    survived++;
    continue;
  }
  let result;
  try {
    writeFileSync(
      file,
      edits.reduce((text, [find, replace]) => text.replace(find, () => replace), original),
    );
    // --test-force-exit: a test that times out because a mutant left a child running still ends
    // the run with its tally (without it, "process: no deadline" hangs until the outer timeout).
    const started = Date.now();
    result = run(process.execPath, ["--test", "--test-force-exit", ...tests]);
    result.seconds = Math.round((Date.now() - started) / 1000);
  } finally {
    writeFileSync(file, original);
  }
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = result.status !== 0 && failed > 0;
  if (!caught) survived++;
  const which = tests.map((t) => t.replace(`${T}/`, "")).join(" + ");
  const first = /^\s*✖ (.+?) \(\d[\d.]*ms\)$/m.exec(result.stdout ?? "")?.[1] ?? "";
  console.log(
    `${name.padEnd(50)} -> ${which}: exit ${result.status}, ${failed} failed, ${result.seconds} s${result.error ? `, ${result.error.code ?? result.error.message}` : ""}  ${caught ? "CAUGHT" : "SURVIVED"}${first ? `\n    first failing test: ${first}` : ""}`,
  );
}
const restored = files.every((f) => hash(f) === before.get(f));
console.log(`# files byte-identical after the run: ${restored}`);
console.log(`# not caught or not applied: ${survived}/${chosen.length}`);
process.exitCode = survived === 0 && restored ? 0 : 1;
