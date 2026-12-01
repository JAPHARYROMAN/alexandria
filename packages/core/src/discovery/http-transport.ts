// M02-T03 outbound HTTP client (AX-039.02, AX-103): the only way connectors
// reach the network. For every hop of every request it:
//   1. checks the scheme, refuses credentials in URLs, and checks host[:port]
//      against the source's allowlist (exact match, no wildcards);
//   2. resolves the name itself and checks EVERY returned address against the
//      address policy (public unicast only), refusing the host if any answer
//      is private, loopback, link-local or otherwise special;
//   3. connects to the vetted IP literal (TLS still verifies the hostname), so a
//      second DNS answer cannot swap in a private address (rebinding);
//   4. sends an identifying User-Agent and no cookies or credentials;
//   5. enforces a whole-attempt deadline and a body-size cap (compressed and
//      decompressed);
//   6. takes a slot from the per-source rate limiter (redirects and retries
//      included).
// Redirects are followed manually up to a limit. 429 honours Retry-After when
// it is short enough to wait; 5xx, timeouts and network errors are retried with
// jittered exponential backoff a bounded number of times. When retries run out,
// the last HTTP response is returned so the connector can classify it.
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import zlib from "node:zlib";
import { type AddressPolicy, PUBLIC_ONLY } from "./address-policy.ts";
import { ConnectorError, type SourceTransport, type TransportResponse } from "./connector.ts";

export type Resolver = (hostname: string) => Promise<string[]>;

export const systemResolver: Resolver = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);

export type TransportEvent =
  | { type: "request"; url: string; address: string; port: number; attempt: number; at: number }
  | { type: "response"; url: string; status: number; bytes: number; ms: number }
  | { type: "retry"; url: string; reason: string; delayMs: number }
  | { type: "blocked"; url: string; reason: string };

// ───────────── Rate limiter ─────────────

/**
 * Spaces request starts at least 60000/ratePerMinute ms apart and caps
 * concurrent requests. Spacing is measured from each request's actual start,
 * so timer lateness never lets two requests start closer than the interval.
 */
export class RateLimiter {
  readonly ratePerMinute: number;
  readonly maxConcurrency: number;
  readonly intervalMs: number;
  #nextStart = 0;
  #active = 0;
  readonly #waiting: Array<() => void> = [];
  #reservation: Promise<void> = Promise.resolve();

  constructor(ratePerMinute: number, maxConcurrency = 1) {
    if (!(ratePerMinute > 0) || !Number.isFinite(ratePerMinute)) throw new Error("ratePerMinute must be > 0");
    if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 1)
      throw new Error("maxConcurrency must be >= 1");
    this.ratePerMinute = ratePerMinute;
    this.maxConcurrency = maxConcurrency;
    this.intervalMs = 60_000 / ratePerMinute;
  }

  /** Waits for a concurrency slot and the next start time; returns a release function. */
  async acquire(): Promise<() => void> {
    if (this.#active >= this.maxConcurrency) await new Promise<void>((r) => this.#waiting.push(r));
    this.#active++;
    // Starts are serialized: each caller waits until the previous one has stamped its own
    // start (in its own continuation), so a delayed resumption can never let the next
    // caller start less than one interval after it.
    const previous = this.#reservation;
    let stamped: () => void = () => {};
    this.#reservation = new Promise<void>((r) => {
      stamped = r;
    });
    await previous;
    // Timers may fire a fraction of a millisecond early; re-check until the slot is reached.
    for (let wait = this.#nextStart - performance.now(); wait > 0; wait = this.#nextStart - performance.now())
      await sleep(Math.ceil(wait));
    this.#nextStart = performance.now() + this.intervalMs;
    stamped();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#active--;
      this.#waiting.shift()?.();
    };
  }
}

const limiters = new Map<string, RateLimiter>();

/** One limiter per source per process, replaced if the approved limits change. */
export function sourceLimiter(sourceId: string, ratePerMinute: number, maxConcurrency = 1): RateLimiter {
  const existing = limiters.get(sourceId);
  if (existing && existing.ratePerMinute === ratePerMinute && existing.maxConcurrency === maxConcurrency)
    return existing;
  const created = new RateLimiter(ratePerMinute, maxConcurrency);
  limiters.set(sourceId, created);
  return created;
}

// ───────────── User-Agent ─────────────

const EMAIL = /^[^\s@()<>;,]+@[^\s@()<>;,]+\.[^\s@()<>;,]+$/;

/** "Alexandria/<version> (<contact>)": the identification Open Library asks for. */
export function buildUserAgent(version: string, contact: string): string {
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) throw new Error(`bad User-Agent version "${version}"`);
  const c = contact.trim();
  let ok = EMAIL.test(c);
  if (!ok && /^https:\/\//.test(c)) {
    try {
      ok = new URL(c).protocol === "https:" && !/[\s()]/.test(c);
    } catch {
      ok = false;
    }
  }
  if (!ok) throw new Error("User-Agent contact must be an email address or an https URL");
  return `Alexandria/${version} (${c})`;
}

/** Reads the operator contact; without it no live request can be made (blocker B-05). */
export function userAgentFromEnv(
  env: Record<string, string | undefined> = process.env,
  version = "0.1",
): string {
  const contact = env.ALEXANDRIA_HTTP_CONTACT;
  if (!contact || contact.trim() === "")
    throw new ConnectorError(
      "policy",
      "ALEXANDRIA_HTTP_CONTACT is not set: outbound requests need an operator contact in the User-Agent (B-05)",
    );
  return buildUserAgent(version, contact);
}

// ───────────── Transport ─────────────

export interface HttpTransportOptions {
  sourceId: string;
  userAgent: string;
  /** "host" (default port of the scheme only) or "host:port". IPv6 literals in brackets. */
  allowedHosts: readonly string[];
  limiter: RateLimiter;
  schemes?: readonly ("https" | "http")[];
  timeoutMs?: number;
  maxBodyBytes?: number;
  maxRedirects?: number;
  /** Retries after the first attempt, for 429, 5xx, timeouts and network errors. */
  maxRetries?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Longer Retry-After values are not waited out; the 429 is returned for the job to reschedule. */
  maxRetryAfterSeconds?: number;
  accept?: string;
  random?: () => number;
  resolver?: Resolver;
  /** Defaults to PUBLIC_ONLY. Tests may widen it to reach a local fault server; production never does. */
  addressPolicy?: AddressPolicy;
  observer?: (e: TransportEvent) => void;
}

interface Vetted {
  address: string;
  port: number;
  hostname: string;
}

interface RawResponse {
  status: number;
  contentType: string | null;
  retryAfter: string | null;
  location: string | null;
  body: Buffer;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const DEFAULT_PORT: Record<string, number> = { "https:": 443, "http:": 80 };

class AttemptTimeout extends Error {}
class BodyTooLarge extends Error {}

export function parseRetryAfter(value: string | null, now: Date = new Date()): number | null {
  if (value === null) return null;
  const t = value.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const at = Date.parse(t);
  if (Number.isNaN(at)) return null;
  return Math.max(0, (at - now.getTime()) / 1000);
}

function header(v: string | string[] | undefined): string | null {
  if (v === undefined) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function classify(e: unknown): ConnectorError {
  if (e instanceof ConnectorError) return e;
  if (e instanceof AttemptTimeout) return new ConnectorError("transient", e.message);
  if (e instanceof BodyTooLarge) return new ConnectorError("policy", e.message);
  const code = (e as { code?: string })?.code ?? "";
  const message = `${code ? `${code}: ` : ""}${(e as Error)?.message ?? String(e)}`;
  if (/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME|ALTNAME/.test(code))
    return new ConnectorError("policy", `TLS verification failed: ${message}`);
  if (code.startsWith("Z_") || code === "ERR_ZLIB")
    return new ConnectorError("unexpected_status", `bad content encoding: ${message}`);
  return new ConnectorError("transient", message);
}

export class HttpTransport implements SourceTransport {
  readonly sourceId: string;
  readonly #o: Required<Omit<HttpTransportOptions, "observer">> & Pick<HttpTransportOptions, "observer">;
  readonly #allowed: Set<string>;
  readonly #agents = {
    http: new http.Agent({ keepAlive: true }),
    https: new https.Agent({ keepAlive: true }),
  };

  constructor(options: HttpTransportOptions) {
    if (!/^Alexandria\/\S+ \(.+\)$/.test(options.userAgent))
      throw new Error("userAgent must identify Alexandria and a contact (use buildUserAgent)");
    if (options.allowedHosts.length === 0) throw new Error("allowedHosts must not be empty");
    this.sourceId = options.sourceId;
    this.#o = {
      schemes: ["https"],
      timeoutMs: 30_000,
      maxBodyBytes: 10 * 1024 * 1024,
      maxRedirects: 5,
      maxRetries: 3,
      backoffBaseMs: 1000,
      backoffMaxMs: 60_000,
      maxRetryAfterSeconds: 120,
      accept: "application/json",
      random: Math.random,
      resolver: systemResolver,
      addressPolicy: PUBLIC_ONLY,
      // An option passed as undefined keeps its default (never weakens a limit).
      ...(Object.fromEntries(
        Object.entries(options).filter(([, v]) => v !== undefined),
      ) as HttpTransportOptions),
    };
    this.#allowed = new Set(options.allowedHosts.map((h) => h.toLowerCase()));
  }

  /** Closes pooled connections. */
  close(): void {
    this.#agents.http.destroy();
    this.#agents.https.destroy();
  }

  #emit(e: TransportEvent): void {
    this.#o.observer?.(e);
  }

  #backoffMs(attempt: number): number {
    const raw = this.#o.backoffBaseMs * 2 ** (attempt - 1) * (0.5 + this.#o.random());
    return Math.min(this.#o.backoffMaxMs, raw);
  }

  async get(url: string): Promise<TransportResponse> {
    const total = this.#o.maxRetries + 1;
    for (let attempt = 1; ; attempt++) {
      let res: TransportResponse;
      try {
        res = await this.#follow(url, attempt);
      } catch (e) {
        const err = classify(e);
        if (!err.retryable || attempt >= total) throw err;
        const delayMs = this.#backoffMs(attempt);
        this.#emit({ type: "retry", url, reason: err.message, delayMs });
        await sleep(delayMs);
        continue;
      }
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= total) return res;
      const retryAfter = parseRetryAfter(res.retryAfter, res.retrievedAt);
      if (retryAfter !== null && retryAfter > this.#o.maxRetryAfterSeconds) return res;
      const delayMs = retryAfter !== null ? retryAfter * 1000 : this.#backoffMs(attempt);
      this.#emit({ type: "retry", url, reason: `HTTP ${res.status}`, delayMs });
      await sleep(delayMs);
    }
  }

  async #follow(url: string, attempt: number): Promise<TransportResponse> {
    let current: URL;
    try {
      current = new URL(url);
    } catch {
      throw new ConnectorError("policy", `not a valid URL: ${url}`);
    }
    for (let hop = 0; ; hop++) {
      const target = await this.#vet(current);
      const raw = await this.#once(current, target, attempt);
      if (REDIRECTS.has(raw.status) && raw.location !== null) {
        if (hop >= this.#o.maxRedirects) {
          this.#emit({ type: "blocked", url: current.href, reason: "redirect limit" });
          throw new ConnectorError("policy", `more than ${this.#o.maxRedirects} redirects from ${url}`);
        }
        try {
          current = new URL(raw.location, current);
        } catch {
          throw new ConnectorError("unexpected_status", `unusable redirect location from ${current.href}`);
        }
        continue;
      }
      return {
        url: current.href,
        status: raw.status,
        retrievedAt: new Date(),
        contentType: raw.contentType,
        retryAfter: raw.retryAfter,
        body: new Uint8Array(raw.body.buffer, raw.body.byteOffset, raw.body.byteLength),
      };
    }
  }

  #block(url: URL, reason: string): never {
    this.#emit({ type: "blocked", url: url.href, reason });
    throw new ConnectorError("policy", `${reason}: ${url.href}`);
  }

  async #vet(u: URL): Promise<Vetted> {
    const scheme = u.protocol.replace(/:$/, "");
    if (!(this.#o.schemes as readonly string[]).includes(scheme))
      this.#block(u, `scheme ${u.protocol} not allowed`);
    if (u.username !== "" || u.password !== "") this.#block(u, "credentials in URL not allowed");
    const hostname = u.hostname.toLowerCase();
    const port = u.port === "" ? (DEFAULT_PORT[u.protocol] ?? 0) : Number(u.port);
    const isDefaultPort = u.port === "";
    if (!(this.#allowed.has(`${hostname}:${port}`) || (isDefaultPort && this.#allowed.has(hostname))))
      this.#block(u, `host ${hostname}:${port} is not in the source allowlist`);
    const bare = hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
    let addresses: string[];
    if (isIP(bare) !== 0) addresses = [bare];
    else {
      if (bare === "localhost" || bare.endsWith(".localhost"))
        this.#block(u, "localhost names are not allowed");
      try {
        addresses = await this.#o.resolver(bare);
      } catch (e) {
        throw new ConnectorError("transient", `DNS lookup failed for ${bare}: ${(e as Error).message}`);
      }
      if (addresses.length === 0)
        throw new ConnectorError("transient", `DNS returned no addresses for ${bare}`);
    }
    for (const address of addresses)
      if (!this.#o.addressPolicy(address, port))
        this.#block(u, `address ${address} for ${bare} is not a public unicast address`);
    return { address: addresses[0] as string, port, hostname: bare };
  }

  async #once(u: URL, t: Vetted, attempt: number): Promise<RawResponse> {
    const release = await this.#o.limiter.acquire();
    try {
      this.#emit({
        type: "request",
        url: u.href,
        address: t.address,
        port: t.port,
        attempt,
        at: performance.now(),
      });
      const started = performance.now();
      const raw = await this.#request(u, t);
      this.#emit({
        type: "response",
        url: u.href,
        status: raw.status,
        bytes: raw.body.byteLength,
        ms: performance.now() - started,
      });
      return raw;
    } finally {
      release();
    }
  }

  #request(u: URL, t: Vetted): Promise<RawResponse> {
    const secure = u.protocol === "https:";
    const cap = this.#o.maxBodyBytes;
    return new Promise<RawResponse>((resolve, reject) => {
      let settled = false;
      const finish = (err: unknown, value?: RawResponse) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          req.destroy();
          reject(err);
        } else resolve(value as RawResponse);
      };
      const req = (secure ? https : http).request({
        host: t.address,
        port: t.port,
        method: "GET",
        path: `${u.pathname}${u.search}`,
        // TLS verifies the certificate against the hostname, not the pinned address.
        ...(secure && isIP(t.hostname) === 0 ? { servername: t.hostname } : {}),
        agent: secure ? this.#agents.https : this.#agents.http,
        headers: {
          host: u.host,
          "user-agent": this.#o.userAgent,
          accept: this.#o.accept,
          "accept-encoding": "gzip, deflate, br",
        },
      });
      const timer = setTimeout(
        () =>
          finish(new AttemptTimeout(`no complete response within ${this.#o.timeoutMs} ms from ${u.href}`)),
        this.#o.timeoutMs,
      );
      req.on("error", (e) => finish(e));
      req.on("response", (res) => {
        const status = res.statusCode ?? 0;
        const base = {
          status,
          contentType: header(res.headers["content-type"]),
          retryAfter: header(res.headers["retry-after"]),
          location: header(res.headers.location),
        };
        if (REDIRECTS.has(status) && base.location !== null) {
          res.resume();
          res.on("end", () => finish(null, { ...base, body: Buffer.alloc(0) }));
          res.on("error", (e) => finish(e));
          return;
        }
        const declared = Number(header(res.headers["content-length"]) ?? Number.NaN);
        if (Number.isFinite(declared) && declared > cap)
          return finish(
            new BodyTooLarge(`declared body ${declared} bytes exceeds cap ${cap} from ${u.href}`),
          );
        const encoding = (header(res.headers["content-encoding"]) ?? "identity").trim().toLowerCase();
        let wire = 0;
        res.on("data", (chunk: Buffer) => {
          wire += chunk.byteLength;
          if (wire > cap) finish(new BodyTooLarge(`body exceeds cap ${cap} bytes from ${u.href}`));
        });
        res.on("error", (e) => finish(e));
        let stream: NodeJS.ReadableStream = res;
        if (encoding === "gzip" || encoding === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (encoding === "deflate") stream = res.pipe(zlib.createInflate());
        else if (encoding === "br") stream = res.pipe(zlib.createBrotliDecompress());
        else if (encoding !== "identity")
          return finish(new ConnectorError("unexpected_status", `unsupported content-encoding ${encoding}`));
        const chunks: Buffer[] = [];
        let decoded = 0;
        stream.on("data", (chunk: Buffer) => {
          decoded += chunk.byteLength;
          if (decoded > cap) {
            finish(new BodyTooLarge(`decoded body exceeds cap ${cap} bytes from ${u.href}`));
            if (stream !== res) (stream as zlib.Gunzip).destroy();
            return;
          }
          chunks.push(chunk);
        });
        stream.on("error", (e) => finish(e));
        stream.on("end", () => finish(null, { ...base, body: Buffer.concat(chunks) }));
      });
      req.end();
    });
  }
}
