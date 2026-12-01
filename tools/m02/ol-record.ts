// Records Open Library responses as RECORDED fixtures (M02-T04), through the
// M02-T03 transport configured from the APPROVED registry envelope.
//
// Usage (repo root; needs ALEXANDRIA_HTTP_CONTACT):
//   node tools/m02/ol-record.ts [--save <name>] <path> [<path> ...]
// Paths must be approved endpoints (endpoints.ts). Every request is appended to
// verification/evidence/M02/ol-request-log.txt (time, URL, status, bytes, ms;
// never the User-Agent value). --save writes one fixture per path to
// packages/core/test/discovery/fixtures/open-library/<name>[-n].json.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { sha256Hex } from "../../packages/core/src/discovery/connector.ts";
import {
  isPermittedOpenLibraryUrl,
  OL_ORIGIN,
} from "../../packages/core/src/discovery/connectors/open-library/endpoints.ts";
import {
  HttpTransport,
  sourceLimiter,
  type TransportEvent,
  userAgentFromEnv,
} from "../../packages/core/src/discovery/http-transport.ts";

const MAX_REQUESTS_PER_RUN = 25;
const LOG = "verification/evidence/M02/ol-request-log.txt";
const FIXTURES = "packages/core/test/discovery/fixtures/open-library";

const args = process.argv.slice(2);
let save: string | null = null;
if (args[0] === "--save") {
  save = args[1] ?? null;
  args.splice(0, 2);
  if (!save || !/^[a-z0-9-]+$/.test(save)) throw new Error("--save needs a kebab-case name");
}
if (args.length === 0 || args.length > MAX_REQUESTS_PER_RUN)
  throw new Error(`give 1..${MAX_REQUESTS_PER_RUN} paths`);

// Policy from the registry: only an APPROVED entry, only its envelope.
const registry = parse(readFileSync("operations/source-registry.yaml", "utf8")) as {
  sources: Array<{
    name: string;
    status: string;
    policy_review?: { proposed_envelope?: Record<string, unknown> };
  }>;
};
const ol = registry.sources.find((s) => s.name === "Open Library");
if (ol?.status !== "APPROVED") throw new Error("Open Library is not APPROVED in the registry");
const env = ol.policy_review?.proposed_envelope as {
  allowed_hosts: string[];
  rate_limit_per_minute: number;
  max_concurrency: number;
};

// An argument "name=/path" saves that response as <name>.json (one run keeps the rate spacing).
const names = args.map((a) => (a.includes("=") ? (a.split("=")[0] ?? null) : null));
for (const n of names) if (n !== null && !/^[a-z0-9-]+$/.test(n)) throw new Error(`bad fixture name ${n}`);
const urls = args.map((a) => `${OL_ORIGIN}${a.includes("=") ? a.slice(a.indexOf("=") + 1) : a}`);
for (const url of urls)
  if (!isPermittedOpenLibraryUrl(url)) throw new Error(`not an approved endpoint: ${url}`);

const events: TransportEvent[] = [];
const transport = new HttpTransport({
  sourceId: "open-library",
  userAgent: userAgentFromEnv(),
  allowedHosts: env.allowed_hosts,
  limiter: sourceLimiter("open-library", env.rate_limit_per_minute, env.max_concurrency),
  maxRetries: 1,
  observer: (e) => events.push(e),
});

mkdirSync(FIXTURES, { recursive: true });
try {
  for (const [i, url] of urls.entries()) {
    const started = performance.now();
    const res = await transport.get(url);
    const ms = Math.round(performance.now() - started);
    const sha = sha256Hex(res.body);
    appendFileSync(
      LOG,
      `${res.retrievedAt.toISOString()} GET ${url} -> ${res.status} final=${res.url} bytes=${res.body.byteLength} ms=${ms} sha256=${sha}\n`,
    );
    console.log(
      `${res.status} ${url} ${res.body.byteLength}B ${ms}ms${res.url !== url ? ` -> ${res.url}` : ""}`,
    );
    const named = names[i] ?? null;
    if (save || named) {
      const name = named ?? (urls.length === 1 ? save : `${save}-${i + 1}`);
      const fixture = {
        label: "RECORDED",
        source: "open-library",
        url,
        final_url: res.url,
        retrieved_at: res.retrievedAt.toISOString(),
        status: res.status,
        content_type: res.contentType,
        sha256: sha,
        body: new TextDecoder().decode(res.body),
      };
      writeFileSync(`${FIXTURES}/${name}.json`, `${JSON.stringify(fixture, null, 2)}\n`);
    } else {
      // Exploration: print a compact view for choosing fixtures.
      console.log(new TextDecoder().decode(res.body).slice(0, 4000));
    }
  }
} finally {
  transport.close();
  const retries = events.filter((e) => e.type === "retry").length;
  const blocked = events.filter((e) => e.type === "blocked").length;
  console.log(
    `# requests issued: ${events.filter((e) => e.type === "request").length}; retries: ${retries}; blocked: ${blocked}`,
  );
}
