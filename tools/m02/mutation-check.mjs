// M02 mutation checks (Doc IX: a test is evidence only if breaking the invariant makes it fail).
// Each mutation replaces exactly one occurrence of `find` in `file`, runs `test`, and restores
// the original bytes in a finally block. Run from the repo root on a committed tree:
//   node tools/m02/mutation-check.mjs > verification/evidence/M02/mutation-checks.txt
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const S = "packages/core/src/discovery";
const T = "packages/core/test/discovery";
const HTTP = `${T}/http-transport.test.ts`;
const SRC = `${T}/source-transport.test.ts`;
const OL = `${S}/connectors/open-library`;
const OLT = `${T}/open-library.test.ts`;
const HV = `${S}/harvest.ts`;
const HVT = `${T}/harvest.test.ts`;

const MUTATIONS = [
  [
    "address policy check removed",
    `${S}/http-transport.ts`,
    "if (!this.#o.addressPolicy(address, port))",
    "if (false)",
    HTTP,
  ],
  [
    "host allowlist check removed",
    `${S}/http-transport.ts`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    "if (!(this.#allowed.has(`${hostname}:${port}`) || (isDefaultPort && this.#allowed.has(hostname))))",
    "if (false)",
    HTTP,
  ],
  [
    "connect to hostname, not the vetted IP (no DNS pinning)",
    `${S}/http-transport.ts`,
    "host: t.address,",
    "host: t.hostname,",
    HTTP,
  ],
  [
    "scheme check removed",
    `${S}/http-transport.ts`,
    "if (!(this.#o.schemes as readonly string[]).includes(scheme))",
    "if (false)",
    HTTP,
  ],
  [
    "URL credentials check removed",
    `${S}/http-transport.ts`,
    'if (u.username !== "" || u.password !== "")',
    "if (false)",
    HTTP,
  ],
  [
    "redirect limit off by one",
    `${S}/http-transport.ts`,
    "hop >= this.#o.maxRedirects",
    "hop >= this.#o.maxRedirects + 1",
    HTTP,
  ],
  ["rate spacing removed", `${S}/http-transport.ts`, "await sleep(Math.ceil(wait));", "break;", HTTP],
  [
    "concurrency cap removed",
    `${S}/http-transport.ts`,
    "if (this.#active >= this.maxConcurrency)",
    "if (false)",
    HTTP,
  ],
  [
    "Retry-After ignored (backoff used instead)",
    `${S}/http-transport.ts`,
    "retryAfter !== null ? retryAfter * 1000 : this.#backoffMs(attempt)",
    "this.#backoffMs(attempt)",
    HTTP,
  ],
  [
    "one retry too many on 5xx",
    `${S}/http-transport.ts`,
    "if (!retryable || attempt >= total) return res;",
    "if (!retryable || attempt >= total + 1) return res;",
    HTTP,
  ],
  [
    "non-retryable errors retried",
    `${S}/http-transport.ts`,
    "if (!err.retryable || attempt >= total) throw err;",
    "if (attempt >= total) throw err;",
    HTTP,
  ],
  [
    "deadline 100x longer",
    `${S}/http-transport.ts`,
    "        this.#o.timeoutMs,\n",
    "        this.#o.timeoutMs * 100,\n",
    HTTP,
  ],
  [
    "body cap disabled",
    `${S}/http-transport.ts`,
    "const cap = this.#o.maxBodyBytes;",
    "const cap = Number.POSITIVE_INFINITY;",
    HTTP,
  ],
  [
    "decompressed-size check removed (gzip bomb)",
    `${S}/http-transport.ts`,
    "if (decoded > cap) {",
    "if (false) {",
    HTTP,
  ],
  [
    "IPv4-mapped IPv6 treated as public",
    `${S}/address-policy.ts`,
    "if (f === 0 && g === 0) return false; // ::, ::1 and ::0.0.x.y\n    return isPublicIPv4(embeddedV4(g, k));",
    "if (f === 0 && g === 0) return false; // ::, ::1 and ::0.0.x.y\n    return true;",
    HTTP,
  ],
  [
    "link-local / metadata range removed",
    `${S}/address-policy.ts`,
    "  [169, 254, 0, 0, 16], // link-local, incl. cloud metadata 169.254.169.254\n",
    "",
    HTTP,
  ],
  ["private 10/8 range removed", `${S}/address-policy.ts`, "  [10, 0, 0, 0, 8], // private\n", "", HTTP],
  [
    "User-Agent contact validation removed",
    `${S}/http-transport.ts`,
    'if (!ok) throw new Error("User-Agent contact must be an email address or an https URL");',
    "",
    HTTP,
  ],
  [
    "registry status gate removed",
    `${S}/source-transport.ts`,
    'if (row.status !== "approved")',
    "if (false)",
    SRC,
  ],
  [
    "registry rate limit ignored",
    `${S}/source-transport.ts`,
    "limiter: sourceLimiter(sourceId, row.rate_limit_per_minute, row.max_concurrency ?? 1),",
    "limiter: sourceLimiter(sourceId, 600_000, row.max_concurrency ?? 1),",
    SRC,
  ],
  // M02-T04: Open Library connector, mapper and the date forms it relies on.
  [
    "OL endpoint allowlist bypassed in the connector",
    `${OL}/connector.ts`,
    "if (!isPermittedOpenLibraryUrl(url))\n      return Promise.reject(",
    "if (false)\n      return Promise.reject(",
    OLT,
  ],
  [
    "OL listing: a full page ends the listing",
    `${OL}/connector.ts`,
    "if (items.length < limit) return { refs, ...(payloads ? { payloads } : {}), next: null };",
    "if (items.length <= limit) return { refs, ...(payloads ? { payloads } : {}), next: null };",
    OLT,
  ],
  [
    "OL tombstone (/type/delete) served as a record",
    `${OL}/connector.ts`,
    'if (type === "/type/delete")',
    "if (false)",
    OLT,
  ],
  ["OL HTTP redirect not detected", `${OL}/connector.ts`, "if (res.url !== url) {", "if (false) {", OLT],
  [
    "OL author biography/photos stored (no minimisation)",
    `${OL}/connector.ts`,
    'body: ref.kind === "agent" ? minimiseAuthor(o) : o,',
    "body: o,",
    OLT,
  ],
  [
    'OL "bio" admitted to the author allowlist',
    `${OL}/mapper.ts`,
    '  "personal_name",\n',
    '  "personal_name",\n  "bio",\n',
    OLT,
  ],
  [
    "OL record key not checked against the ref",
    `${OL}/mapper.ts`,
    "if (olidFromKey(ref.kind, o.key) !== ref.externalId)",
    "if (false)",
    OLT,
  ],
  [
    "OL ISBNs read from work records",
    `${OL}/mapper.ts`,
    "function mapWork(r: Reader, identifiers: IdentifierDraft[]): WorkDraft {\n",
    'function mapWork(r: Reader, identifiers: IdentifierDraft[]): WorkDraft {\n  r.identifiers("isbn_13", "isbn13", identifiers);\n',
    OLT,
  ],
  [
    "OL missing core list field not reported",
    `${OL}/mapper.ts`,
    'if (core) this.issues.push({ code: "missing_field", field });\n      if (Array.isArray(v))',
    "if (Array.isArray(v))",
    OLT,
  ],
  [
    "OL unparsed date marked consumed (source text lost)",
    `${OL}/mapper.ts`,
    "this.consumed.delete(field);",
    "",
    OLT,
  ],
  [
    "OL field with dropped values marked consumed",
    `${OL}/mapper.ts`,
    "void {\n    if (dropped === 0) this.consumed.add(field);",
    "void {\n    this.consumed.add(field);",
    OLT,
  ],
  [
    "OL publisher placeholder accepted as a publisher",
    `${OL}/mapper.ts`,
    "!PUBLISHER_PLACEHOLDER.test(p.trim())",
    "true",
    OLT,
  ],
  [
    "OL translator role collapsed to contributor",
    `${OL}/mapper.ts`,
    'role: known ? (stated as "translator" | "editor" | "illustrator") : "contributor",',
    'role: "contributor",',
    OLT,
  ],
  [
    "OL translated_from dropped",
    `${OL}/mapper.ts`,
    'translatedFrom: r.languages("translated_from", false),',
    "translatedFrom: [],",
    OLT,
  ],
  [
    'date form "Month D, YYYY" removed',
    "packages/core/src/catalogue/historical-date.ts",
    "m = /^([a-z]{3,9})\\.?\\s+(\\d{1,2}),?\\s+(\\d{1,4})$/.exec(s);",
    "m = null;",
    "packages/core/test/catalogue/historical-date.test.ts",
  ],
  // M02-T05: bounded harvest (cursor, guards, gates, rights, bounds, reuse).
  // Not listed: the completion guard (#complete). The planner proposes completion only when it has
  // read no open item and no open cursor, and nothing opens work after that; the guard covers only a
  // concurrent commit landing between those two reads, which no deterministic test can interleave.
  [
    "harvest transition guard ignored",
    HV,
    'if (c.status !== "running" || !(await guard(tx))) return false;',
    'if (c.status !== "running") return false;',
    HVT,
  ],
  [
    "harvest commits while the cohort is paused",
    HV,
    'if (c.status !== "running" || !(await guard(tx))) return false;',
    "if (!(await guard(tx))) return false;",
    HVT,
  ],
  [
    "harvest cursor checkpoint not persisted",
    HV,
    "set checkpoint = $3, done = $4,",
    "set checkpoint = case when false then $3 else checkpoint end, done = $4,",
    HVT,
  ],
  [
    "harvest source_record reuse dropped (on conflict)",
    HV,
    "on conflict (source_id, external_id) do nothing returning id::text",
    "returning id::text",
    HVT,
  ],
  [
    "harvest item admission not idempotent",
    HV,
    "on conflict (cohort_id, external_id) do nothing returning seq",
    "returning seq",
    HVT,
  ],
  [
    "harvest request budget gate removed",
    HV,
    "else if (c.requests_used + 1 > c.definition.maxRequests)",
    "else if (false)",
    HVT,
  ],
  [
    "harvest kill switch ignored (source status)",
    HV,
    'if (s.status !== "approved") reason',
    "if (false) reason",
    HVT,
  ],
  [
    "harvest rights evaluation not recorded",
    HV,
    "values ($1, $2, $3, $4, $5, $6) on conflict (source_record_id, action) do nothing",
    "select $1::uuid, $2::text, $3::boolean, $4::text, $5::uuid[], $6::text where false",
    HVT,
  ],
  ["harvest rights denial ignored", HV, "if (!rights.allowed) {", "if (false) {", HVT],
  [
    "harvest acquire rights ignored",
    HV,
    't.to = acquire.allowed ? "acquisition_authorized" : "external_only";',
    't.to = "acquisition_authorized";',
    HVT,
  ],
  [
    "harvest listing bound removed",
    HV,
    "const take = page.refs.slice(0, remaining);",
    "const take = page.refs;",
    HVT,
  ],
  ["harvest bounded stream not closed before listing", HV, "if (remaining <= 0) {", "if (false) {", HVT],
  [
    "harvest job idempotency key not stable",
    HV,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    "idempotencyKey: `harvest:${c.source_id}:${cohortId}:${c.definition_sha256}`,",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal replacement source text
    "idempotencyKey: `harvest:${c.source_id}:${cohortId}:${Date.now()}`,",
    HVT,
  ],
  // M02-T06: per-source daily quota and authorization.
  [
    "daily quota not reserved before a request",
    HV,
    "else reason = await this.#reserveDailyRequest(c.source_id);",
    "else reason = null;",
    HVT,
  ],
  [
    "daily quota ceiling ignored",
    HV,
    "where d.requests < coalesce((select daily_request_budget from source where id = $1), 2147483647)",
    "where d.requests < 2147483647",
    HVT,
  ],
  [
    "createCohort without authorization",
    HV,
    'authorize(actor, "job.enqueue");\n  validateDefinition(definition);',
    "validateDefinition(definition);",
    HVT,
  ],
  [
    "similarity pool unordered (arbitrary 50 scored)",
    "packages/core/src/catalogue/identity-resolution.ts",
    "order by (w.title_normalized = $1) desc,",
    "order by random(), (w.title_normalized = $1) desc,",
    "packages/core/test/catalogue/identity-resolution.test.ts",
  ],
  [
    "resumeCohort without authorization",
    HV,
    'authorize(actor, "job.enqueue");\n  return db.transaction(',
    "return db.transaction(",
    HVT,
  ],
];

const status = () =>
  spawnSync("git", ["status", "--porcelain", "--", "packages", "db"], { encoding: "utf8" }).stdout;
if (status().trim() !== "") throw new Error("packages/ or db/ has uncommitted changes; commit first");
const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).stdout.trim();
console.log(`# M02 mutation checks, ${new Date().toISOString().slice(0, 10)}, commit ${head}.`);
console.log("# Each invariant is broken in source; the named test file must then FAIL (non-zero exit).");
console.log(
  "# Original bytes restored after each run; git status for packages/ and db/ verified clean at the end.",
);
console.log(`# Database: ${process.env.DATABASE_URL ? "real PostgreSQL (DATABASE_URL)" : "PGlite"}`);
let survived = 0;
// Optional argument: run only mutations whose name contains it (for iteration; evidence runs use all).
const only = process.argv[2];
for (const [name, file, find, replace, test] of MUTATIONS.filter(([n]) => !only || n.includes(only))) {
  const original = readFileSync(file, "utf8");
  const count = original.split(find).length - 1;
  if (count !== 1) {
    console.log(`${name.padEnd(58)} -> NOT APPLIED (pattern found ${count} times)`);
    survived++;
    continue;
  }
  let code;
  try {
    writeFileSync(file, original.replace(find, replace));
    code = spawnSync(process.execPath, ["--test", test], { encoding: "utf8", timeout: 180_000 }).status;
  } finally {
    writeFileSync(file, original);
  }
  const caught = code !== 0;
  if (!caught) survived++;
  console.log(
    `${name.padEnd(58)} -> ${test.replace(`${T}/`, "")} exit ${code}  ${caught ? "CAUGHT" : "SURVIVED"}`,
  );
}
const clean = status().trim() === "";
console.log(
  `# restored tree clean: ${clean}; mutations not caught or not applied: ${survived}/${MUTATIONS.length}`,
);
process.exitCode = survived === 0 && clean ? 0 : 1;
