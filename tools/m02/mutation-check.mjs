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
    "if (this.#active >= this.#maxConcurrency) await",
    "if (false) await",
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
    "\n        this.#o.timeoutMs,\n",
    "\n        this.#o.timeoutMs * 100,\n",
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
    'const stored = ref.kind === "agent" ? minimiseAuthor(o) : o;',
    "const stored = o;",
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
  ["harvest transition guard ignored", HV, "      if (!(await guard(tx))) return false;\n", "", HVT],
  [
    "harvest commits while the cohort is paused",
    HV,
    '      if (c.status !== "running") return false;\n      if (!anySourceStatus',
    "      if (!anySourceStatus",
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
    "harvest request budget gate removed (B-L1, B-L2)",
    HV,
    " and requests_used < (definition->>'maxRequests')::int",
    "",
    HVT,
  ],
  [
    // Since the M02-end review the kill switch is enforced per HTTP request in the quota
    // reservation (the harvest's own status checks are covered by the B-L3 mutations).
    // One status filter covers the day's first request and later ones: for a source that is not
    // approved the SELECT proposes no row, so the conflict update never runs. (A second status
    // check in the conflict clause survived at 345acea as an equivalent mutant and was removed.)
    "kill switch not enforced per request",
    `${S}/request-quota.ts`,
    "      where s.id = $1 and s.status = 'approved'\n",
    "      where s.id = $1\n",
    SRC,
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
  ["harvest listing bound removed", HV, "        if (admitted >= remaining) break;\n", "", HVT],
  [
    "harvest bounded stream not closed before listing",
    HV,
    "if ((await remainingIn(this.#db)) <= 0) {",
    "if (false) {",
    HVT,
  ],
  [
    "harvest job idempotency key not stable",
    HV,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    "idempotencyKey: `harvest:${c.source_id}:${cohortId}:${c.definition_sha256}${",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal replacement source text
    "idempotencyKey: `harvest:${c.source_id}:${cohortId}:${Date.now()}${",
    HVT,
  ],
  // M02-T06: per-source daily quota and authorization. Since the M02-end review the quota is
  // reserved per HTTP request inside the transport (request-quota.ts); the harvest only peeks.
  [
    "daily quota not reserved before a request",
    `${S}/http-transport.ts`,
    "    await this.#o.beforeRequest?.(u.href);\n",
    "",
    SRC,
  ],
  [
    "daily quota ceiling ignored",
    `${S}/request-quota.ts`,
    "where d.requests < coalesce((select daily_request_budget from source where id = $1), 2147483647)",
    "where d.requests < 2147483647",
    SRC,
  ],
  [
    "createCohort without authorization",
    HV,
    'authorize(actor, "job.enqueue");\n  validateDefinition(definition);',
    "validateDefinition(definition);",
    HVT,
  ],
  [
    "resumeCohort without authorization",
    HV,
    'authorize(actor, "job.enqueue");\n  return db.transaction(',
    "return db.transaction(",
    HVT,
  ],
  // M02-end review fixes (verification/evidence/M02/review-findings.md).
  [
    "A-M1 redirect hop not checked against the endpoint permit",
    `${S}/http-transport.ts`,
    "if (permit && !permit(current.href))",
    "if (false)",
    HTTP,
  ],
  [
    "A-M1 OL connector passes no endpoint permit",
    `${OL}/connector.ts`,
    "return this.#t.get(url, { permit: isPermittedOpenLibraryUrl });",
    "return this.#t.get(url);",
    OLT,
  ],
  [
    "A-L1 released slot not handed to the first waiter",
    `${S}/http-transport.ts`,
    "      if (next) next();\n      else this.#active--;",
    "      this.#active--;\n      if (next) queueMicrotask(next);",
    HTTP,
  ],
  [
    "A-L1 lowered cap not honoured on release",
    `${S}/http-transport.ts`,
    "this.#active <= this.#maxConcurrency ?",
    "this.#active <= this.#maxConcurrency + 1 ?",
    HTTP,
  ],
  [
    "A-L2 DNS lookup without its own deadline",
    `${S}/http-transport.ts`,
    "addresses = await within(",
    "addresses = await ((p) => p)(",
    HTTP,
  ],
  [
    "A-L3 redirect body read (connection not dropped)",
    `${S}/http-transport.ts`,
    "          res.destroy();\n          return;",
    "          res.resume();\n          return;",
    HTTP,
  ],
  [
    "A-L4 Retry-After parsed loosely (Date.parse)",
    `${S}/connector.ts`,
    "  const at = parseHttpDate(t);",
    "  const at = Number.isNaN(Date.parse(t)) ? null : Date.parse(t);",
    HTTP,
  ],
  [
    "A-L5 User-Agent contact with control characters accepted",
    `${S}/http-transport.ts`,
    "/^[\\x21-\\x7e]+$/",
    "/^[^ ]+$/",
    HTTP,
  ],
  [
    "A-L6 production options can widen the transport policy",
    `${S}/source-transport.ts`,
    "    ...overrides,\n    sourceId,",
    "    ...overrides,\n    ...options,\n    sourceId,",
    SRC,
  ],
  [
    "A-M2 unstorable text (U+0000) not malformed",
    `${S}/connector.ts`,
    "if (options.storable !== false) {",
    "if (false) {",
    OLT,
  ],
  [
    "A-M2 listing carries a record with unstorable text",
    `${OL}/connector.ts`,
    "            if (unstorableText(item) !== null) return null;\n",
    "",
    OLT,
  ],
  [
    "A-M1 redirect to another record judged by the target's status",
    `${OL}/connector.ts`,
    "      if (target.externalId !== ref.externalId)\n",
    "      if (target.externalId !== ref.externalId && res.status === 200)\n",
    OLT,
  ],
  [
    "A-L7 OL non-author role stated as author",
    `${OL}/mapper.ts`,
    '      if (role !== undefined && role !== "/type/author_role") continue;\n',
    "",
    OLT,
  ],
  [
    'A-L8 OL "__proto__" key lost from unmapped',
    `${OL}/mapper.ts`,
    "Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });",
    "out[k] = v;",
    OLT,
  ],
  [
    "B-L6 source without a daily budget gets a transport",
    `${S}/source-transport.ts`,
    "  if (row.daily_request_budget === null)\n",
    "  if (false)\n",
    SRC,
  ],
  [
    "B-M3 transport without the daily quota hook",
    `${S}/source-transport.ts`,
    "    beforeRequest: dailyQuotaHook(db, sourceId),\n",
    "",
    SRC,
  ],
  [
    "B-M3 harvest does not peek at the daily quota",
    HV,
    "else reason = await dailyQuotaExhausted(this.#db, c.source_id);",
    "else reason = null;",
    HVT,
  ],
  [
    "B-H2 source record not row-locked by the guard",
    HV,
    "and state = $2 for no key update",
    "and state = $2",
    HVT,
  ],
  // Not listed: #transition's "and state = $3". Every step reaches it through #commit with
  // #inState(id, t.from), which already checked the state under the row lock, so the condition
  // cannot fail while every step has that guard: an equivalent mutant (survived at 345acea). The
  // guard itself is listed ("harvest transition guard ignored", "B-H2 source record not row-locked by the guard").
  [
    "B-H1 settle does not admit the work's creators",
    HV,
    "    await this.#admitCreators(tx, c, workExternalId, (await this.#payload(sourceRecordId, tx)).mapped);\n",
    "",
    HVT,
  ],
  [
    "B-H1 settle does not open the editions stream",
    HV,
    '    await this.#openEditions(tx, c, workExternalId);\n    await tx.query("update harvest_item set settled = true',
    '    await tx.query("update harvest_item set settled = true',
    HVT,
  ],
  [
    "B-H1 settle step never planned",
    HV,
    "if (unsettled) return this.#settle(",
    "if (false) return this.#settle(",
    HVT,
  ],
  [
    "B-H1 reused finalized work not settled at observation",
    HV,
    "          await this.#applySettle(tx, c, item.external_id, known.id);\n",
    "          void 0;\n",
    HVT,
  ],
  [
    "B-H1 own finalized work not settled in the same transaction",
    HV,
    'if (item.record_kind === "work") await this.#applySettle(tx, c, item.external_id, id);',
    "",
    HVT,
  ],
  [
    "B-H1 resolve does not admit missing creators first",
    HV,
    'if (missing.length > 0) return this.#admitStep(c, item, mapped, "metadata_accepted");',
    "",
    HVT,
  ],
  [
    "B-L3 step commits after the source is disabled",
    HV,
    "      if (!anySourceStatus && (await this.#stopReason(tx, c)) !== null) return false;\n",
    "",
    HVT,
  ],
  [
    "B-L3 step does not pause on a disabled source",
    HV,
    "    if (stop) return this.#pause(c, stop);\n",
    "",
    HVT,
  ],
  [
    "B-L4 runHarvest without authorization",
    HV,
    'authorize(o.actor ?? systemActor(HARVEST_ACTOR), "job.enqueue");',
    "",
    HVT,
  ],
  [
    "B-L4 runHarvest accepts another source's connector",
    HV,
    "if (o.source.connector.capabilities.sourceId !== owner.source_id)",
    "if (false)",
    HVT,
  ],
  [
    "B-L5 refs already in the cohort count against the bound",
    HV,
    "        if (admitted >= remaining) break;\n",
    "        if (i >= remaining) break;\n",
    HVT,
  ],
  [
    "B-M1 resume run not in the job idempotency key",
    HV,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal source text the mutation looks for
    '${c.run > 1 ? `:run${c.run}` : ""}`,',
    "`,",
    HVT,
  ],
  [
    "B-M1 job failing its last attempt leaves the cohort running",
    HV,
    "const last = e instanceof PermanentJobError || job.attempts >= job.max_attempts;",
    "const last = false;",
    HVT,
  ],
  ["B-M1 runHarvest ignores shouldStop", HV, " || (o.shouldStop?.() ?? false)", "", HVT],
  [
    "B-M2 similarity pool not filtered by shared creator words",
    "packages/core/src/catalogue/identity-resolution.ts",
    "string_to_array(ca.name_normalized, ' ') && $5::text[])",
    "$5::text[] is not null)",
    "packages/core/test/catalogue/identity-resolution.test.ts",
  ],
  [
    "B-M2 similarity pool not ranked by similarity",
    "packages/core/src/catalogue/identity-resolution.ts",
    "        order by title_similarity desc, title_normalized, created_at, id\n        limit",
    "        order by title_normalized, created_at, id\n        limit",
    "packages/core/test/catalogue/identity-resolution.test.ts",
  ],
  // M02-end re-audit of the corrections.
  [
    "quota reserved between the rate slot and the send",
    `${S}/http-transport.ts`,
    "    await this.#o.beforeRequest?.(u.href);\n    const release = await this.#o.limiter.acquire();\n    try {\n",
    "    const release = await this.#o.limiter.acquire();\n    try {\n    await this.#o.beforeRequest?.(u.href);\n",
    HTTP,
  ],
  [
    "N1 decoded JSON depth not bounded",
    `${S}/connector.ts`,
    "  if (nestedDeeperThan(value, MAX_JSON_DEPTH))\n",
    "  if (false)\n",
    OLT,
  ],
  [
    "N3 redirect to a failing record recorded as a move",
    `${OL}/connector.ts`,
    "&& ![200, 404, 410].includes(res.status)) raiseForStatus(res);",
    "&& false) raiseForStatus(res);",
    OLT,
  ],
  [
    "N4 author storability judged before minimisation",
    `${OL}/connector.ts`,
    'const decoded = decodeJson(res.body, { storable: ref.kind !== "agent" });',
    "const decoded = decodeJson(res.body);",
    OLT,
  ],
  [
    "B-M1 lease loss not signalled to the handler",
    "packages/core/src/compute/jobs.ts",
    "    lost = true;\n    abort.abort();\n",
    "    lost = true;\n",
    "packages/core/test/compute/jobs.test.ts",
  ],
];

const status = () =>
  spawnSync("git", ["status", "--porcelain", "--", "packages", "db"], { encoding: "utf8" }).stdout;
if (status().trim() !== "") throw new Error("packages/ or db/ has uncommitted changes; commit first");
const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).stdout.trim();
console.log(`# M02 mutation checks, ${new Date().toISOString().slice(0, 10)}, commit ${head}.`);
console.log(
  "# Each invariant is broken in source; the named test file must then FAIL: a non-zero exit with at least one failed or cancelled test.",
);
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
    console.log(`${name.padEnd(64)} -> NOT APPLIED (pattern found ${count} times)`);
    survived++;
    continue;
  }
  let run;
  try {
    writeFileSync(file, original.replace(find, replace));
    run = spawnSync(process.execPath, ["--test", test], { encoding: "utf8", timeout: 180_000 });
  } finally {
    writeFileSync(file, original);
  }
  const code = run.status;
  // Caught only when tests ran and some failed (or were cancelled, e.g. by a test timeout): a
  // mutant that stops the file from loading at all fails without any test having caught it.
  const tally = (label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(run.stdout ?? "")?.[1] ?? 0);
  const failed = tally("fail") + tally("cancelled");
  const caught = code !== 0 && failed > 0;
  if (!caught) survived++;
  console.log(
    `${name.padEnd(64)} -> ${test.replace(`${T}/`, "").replace("packages/core/test/", "")} exit ${code}, ${failed} failed  ${caught ? "CAUGHT" : "SURVIVED"}`,
  );
}
const clean = status().trim() === "";
console.log(
  `# restored tree clean: ${clean}; mutations not caught or not applied: ${survived}/${MUTATIONS.length}`,
);
process.exitCode = survived === 0 && clean ? 0 : 1;
