// M02-T03 outbound HTTP client, tested against a local fault-injection server.
// No test reaches the internet: names resolve through a scripted resolver, and
// blocked targets are refused before any socket is opened (asserted through
// the transport's request events and the trap servers' arrival logs).
import assert from "node:assert/strict";
import { after, afterEach, before, describe, test } from "node:test";
import { isPublicAddress, PUBLIC_ONLY, parseIPv6 } from "../../src/discovery/address-policy.ts";
import { ConnectorError } from "../../src/discovery/connector.ts";
import {
  buildUserAgent,
  HttpTransport,
  type HttpTransportOptions,
  parseRetryAfter,
  RateLimiter,
  sourceLimiter,
  type TransportEvent,
  userAgentFromEnv,
} from "../../src/discovery/http-transport.ts";
import { type FaultServer, startFaultServer } from "./fixtures/fault-server.ts";

const UA = buildUserAgent("0.1", "ops@alexandria.example");

let origin: FaultServer;
let trap4: FaultServer;
let trap6: FaultServer | null = null;
const open: HttpTransport[] = [];

before(async () => {
  origin = await startFaultServer("127.0.0.1");
  trap4 = await startFaultServer("127.0.0.1");
  try {
    trap6 = await startFaultServer("::1");
  } catch {
    trap6 = null; // no IPv6 loopback on this host; the [::1] case is still checked by policy
  }
});
after(async () => {
  await origin.close();
  await trap4.close();
  await trap6?.close();
});
afterEach(() => {
  for (const t of open.splice(0)) t.close();
});

function resolveScript(): Record<string, string[]> {
  return {
    "origin.test": ["127.0.0.1"],
    "rebind.test": ["10.1.2.3"],
    "metadata.test": ["169.254.169.254"],
    "mixed.test": ["8.8.8.8", "10.0.0.1"],
    "v6loop.test": ["::1"],
  };
}

function make(over: Partial<HttpTransportOptions> = {}): { t: HttpTransport; events: TransportEvent[] } {
  const events: TransportEvent[] = [];
  const P = origin.port;
  const script = resolveScript();
  const t = new HttpTransport({
    sourceId: "fault-test",
    userAgent: UA,
    allowedHosts: [
      `origin.test:${P}`,
      trap4.authority,
      ...(trap6 ? [trap6.authority] : []),
      `[::ffff:7f00:1]:${trap4.port}`,
      `10.0.0.1:${P}`,
      `169.254.169.254:${P}`,
      `rebind.test:${P}`,
      `metadata.test:${P}`,
      `mixed.test:${P}`,
      `v6loop.test:${P}`,
      `nx.test:${P}`,
    ],
    limiter: new RateLimiter(600_000, 16),
    schemes: ["http"],
    timeoutMs: 2000,
    maxRetries: 2,
    backoffBaseMs: 10,
    backoffMaxMs: 50,
    random: () => 0.5,
    resolver: async (h) => {
      const a = script[h];
      if (!a) throw new Error(`NXDOMAIN ${h}`);
      return a;
    },
    // Test-only widening: exactly the origin server's loopback endpoint, else the real policy.
    addressPolicy: (a, port) => (a === "127.0.0.1" && port === P) || isPublicAddress(a),
    observer: (e) => events.push(e),
    ...over,
  });
  open.push(t);
  return { t, events };
}

const at = (path: string) => `http://origin.test:${origin.port}${path}`;
const via = (target: string) => at(`/redirect?to=${encodeURIComponent(target)}`);
const json = (body: Uint8Array) => JSON.parse(new TextDecoder().decode(body));

async function rejectsWith(
  p: Promise<unknown>,
  errorClass: string,
  pattern?: RegExp,
): Promise<ConnectorError> {
  try {
    await p;
  } catch (e) {
    assert.ok(
      e instanceof ConnectorError,
      `expected ConnectorError, got ${(e as Error)?.name}: ${(e as Error)?.message}`,
    );
    assert.equal(e.errorClass, errorClass, e.message);
    if (pattern) assert.match(e.message, pattern);
    return e;
  }
  assert.fail(`expected ConnectorError(${errorClass}), got a result`);
}

describe("identification and decoding", () => {
  test("sends the identifying User-Agent and no cookies or credentials", async () => {
    const { t } = make();
    const res = await t.get(at("/echo-headers"));
    assert.equal(res.status, 200);
    const h = json(res.body);
    assert.equal(h["user-agent"], UA);
    assert.equal(h.host, `origin.test:${origin.port}`);
    assert.equal(h.accept, "application/json");
    assert.equal(h.cookie, undefined);
    assert.equal(h.authorization, undefined);
  });

  test("decodes gzip bodies", async () => {
    const { t } = make();
    assert.deepEqual(json((await t.get(at("/gzip"))).body), { compressed: true });
  });

  test("User-Agent needs a real contact; without ALEXANDRIA_HTTP_CONTACT nothing can be sent (B-05)", () => {
    assert.equal(buildUserAgent("0.1", "ops@example.org"), "Alexandria/0.1 (ops@example.org)");
    assert.equal(
      buildUserAgent("0.1", "https://example.org/contact"),
      "Alexandria/0.1 (https://example.org/contact)",
    );
    for (const bad of ["", "contact pending", "ops@", "http://example.org", "a b@c.d"])
      assert.throws(() => buildUserAgent("0.1", bad), /contact must be/);
    assert.throws(
      () => userAgentFromEnv({}),
      (e: unknown) => e instanceof ConnectorError && e.errorClass === "policy" && /B-05/.test(e.message),
    );
    assert.equal(
      userAgentFromEnv({ ALEXANDRIA_HTTP_CONTACT: "ops@example.org" }),
      "Alexandria/0.1 (ops@example.org)",
    );
    assert.throws(() => make({ userAgent: "Mozilla/5.0" }), /userAgent must identify/);
    assert.throws(() => make({ allowedHosts: [] }), /allowedHosts/);
  });

  test("a contact with control or non-ASCII characters is refused; a header Node refuses is not retried (M02 review A-L5)", async () => {
    for (const bad of [
      "ops\u0001@example.org",
      "ops@exa\u0000mple.org",
      "opé@example.org",
      "https://example.org/\u0007",
    ])
      assert.throws(() => buildUserAgent("0.1", bad), /contact must be/);
    // Built around buildUserAgent: Node refuses the header; that is policy, not a transient failure.
    const { t, events } = make({ userAgent: "Alexandria/0.1 (ops\u0001@example.org)" });
    const before = origin.arrivals.length;
    await rejectsWith(t.get(at("/ok")), "policy", /refused before sending/);
    assert.equal(events.filter((e) => e.type === "retry").length, 0);
    assert.equal(origin.arrivals.length, before);
  });
});

describe("429, 5xx and retries", () => {
  test("429 with Retry-After: 1 is honoured within ±10%", async () => {
    const { t, events } = make();
    const before = origin.hits("/retry-after-1");
    const res = await t.get(at("/retry-after-1"));
    assert.equal(res.status, 200);
    const hits = origin.arrivals.filter((a) => a.path === "/retry-after-1").slice(before);
    assert.equal(hits.length, 2);
    const gap = (hits[1]?.at ?? 0) - (hits[0]?.at ?? 0);
    assert.ok(gap >= 900 && gap <= 1100, `retry gap ${gap.toFixed(1)} ms not within 1000 ms ±10%`);
    assert.ok(events.some((e) => e.type === "retry" && e.delayMs === 1000));
  });

  test("a Retry-After longer than the cap is returned, not waited out", async () => {
    const { t } = make();
    const started = performance.now();
    const res = await t.get(at("/retry-after-long"));
    assert.equal(res.status, 429);
    assert.equal(res.retryAfter, "3600");
    assert.ok(performance.now() - started < 500);
    assert.equal(origin.hits("/retry-after-long"), 1);
  });

  test("500 is retried at most maxRetries times, then returned", async () => {
    const { t } = make({ maxRetries: 2 });
    const res = await t.get(at("/always-500"));
    assert.equal(res.status, 500);
    assert.equal(origin.hits("/always-500"), 3);
    const { t: once } = make({ maxRetries: 0 });
    await once.get(at("/always-500"));
    assert.equal(origin.hits("/always-500"), 4);
  });

  test("a transient 500 recovers on retry", async () => {
    const { t } = make();
    assert.equal((await t.get(at("/500-then-ok"))).status, 200);
    assert.equal(origin.hits("/500-then-ok"), 2);
  });

  test("DNS failure is transient and retried, then raised", async () => {
    const { t, events } = make({ maxRetries: 1 });
    await rejectsWith(t.get(`http://nx.test:${origin.port}/ok`), "transient", /DNS lookup failed/);
    assert.equal(events.filter((e) => e.type === "retry").length, 1);
    assert.equal(events.filter((e) => e.type === "request").length, 0);
  });

  test("Retry-After parsing: seconds, HTTP date, garbage", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    assert.equal(parseRetryAfter("7", now), 7);
    assert.equal(parseRetryAfter("Tue, 01 Dec 2026 00:00:30 GMT", now), 30);
    assert.equal(parseRetryAfter("Mon, 30 Nov 2026 00:00:00 GMT", now), 0);
    assert.equal(parseRetryAfter("soon", now), null);
    assert.equal(parseRetryAfter(null, now), null);
    // RFC 9110's obsolete forms are accepted; anything else is not a date (M02 review A-L4).
    assert.equal(parseRetryAfter("Tuesday, 01-Dec-26 00:00:30 GMT", now), 30);
    assert.equal(parseRetryAfter("Tue Dec  1 00:00:30 2026", now), 30);
    for (const bad of ["1.5", "-1", "+5", "Tue, 01 Dec 2026 00:00:30", "2026-12-01T00:00:30Z", "Dec 1 2026"])
      assert.equal(parseRetryAfter(bad, now), null, bad);
  });

  test("a malformed Retry-After falls back to backoff, not an immediate retry (M02 review A-L4)", async () => {
    const { t, events } = make({ backoffBaseMs: 40, backoffMaxMs: 40, maxRetries: 1 });
    const res = await t.get(at("/503-bad-retry-after"));
    assert.equal(res.status, 503);
    const retry = events.find((e) => e.type === "retry");
    assert.ok(retry && retry.type === "retry" && retry.delayMs === 40, JSON.stringify(retry));
  });
});

describe("deadline and size cap", () => {
  test("a server that never answers is aborted at the deadline", { timeout: 5000 }, async () => {
    const { t } = make({ timeoutMs: 300, maxRetries: 0 });
    const started = performance.now();
    await rejectsWith(t.get(at("/hang")), "transient", /no complete response within 300 ms/);
    const took = performance.now() - started;
    assert.ok(took >= 290 && took < 1000, `took ${took.toFixed(0)} ms`);
  });

  test("a body that trickles forever is aborted at the deadline, and retried within the bound", {
    timeout: 5000,
  }, async () => {
    const { t } = make({ timeoutMs: 300, maxRetries: 1 });
    const before = origin.hits("/slow-body");
    await rejectsWith(t.get(at("/slow-body")), "transient");
    assert.equal(origin.hits("/slow-body") - before, 2);
  });

  test("a resolver that never answers is aborted at the deadline (M02 review A-L2)", {
    timeout: 5000,
  }, async () => {
    const { t, events } = make({ timeoutMs: 300, maxRetries: 0, resolver: () => new Promise(() => {}) });
    const started = performance.now();
    await rejectsWith(t.get(at("/ok")), "transient", /no DNS answer within 300 ms/);
    const took = performance.now() - started;
    assert.ok(took >= 290 && took < 1000, `took ${took.toFixed(0)} ms`);
    assert.equal(events.filter((e) => e.type === "request").length, 0);
  });

  test("a redirect's body is never read, so an endless one does not hold the request (M02 review A-L3)", {
    timeout: 5000,
  }, async () => {
    const { t } = make({ timeoutMs: 1000, maxRetries: 0, maxBodyBytes: 64 * 1024 });
    const started = performance.now();
    const res = await t.get(at("/redirect-trickle"));
    assert.equal(res.status, 200);
    assert.equal(res.url, at("/ok"));
    assert.ok(performance.now() - started < 900, "followed without waiting for the redirect body");
    // The redirect's connection is dropped, not drained in the background: the server sees it close.
    const redirect = origin.arrivals.findLast((a) => a.path === "/redirect-trickle");
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(redirect?.closedAt !== undefined, "the redirect's connection was closed by the client");
  });

  test("bodies over the cap are aborted and not retried: declared, streamed, and decompressed", async () => {
    for (const path of ["/big-declared", "/big-chunked", "/gzip-bomb"]) {
      const { t } = make({ maxBodyBytes: 64 * 1024 });
      const before = origin.hits(path);
      await rejectsWith(t.get(at(path)), "policy", /exceeds cap/);
      assert.equal(origin.hits(path) - before, 1, `${path} retried`);
    }
  });
});

describe("SSRF: blocked targets are refused before any connection", () => {
  const blocked = (): Array<[string, () => string, RegExp]> => [
    ["loopback 127.0.0.1", () => `http://${trap4.authority}/ok`, /not a public unicast address/],
    [
      "decimal 2130706433 (= 127.0.0.1)",
      () => `http://2130706433:${trap4.port}/ok`,
      /not a public unicast address/,
    ],
    ["hex 0x7f.1 (= 127.0.0.1)", () => `http://0x7f.1:${trap4.port}/ok`, /not a public unicast address/],
    [
      "IPv4-mapped ::ffff:127.0.0.1",
      () => `http://[::ffff:127.0.0.1]:${trap4.port}/ok`,
      /not a public unicast address/,
    ],
    ["private 10.0.0.1", () => `http://10.0.0.1:${origin.port}/ok`, /not a public unicast address/],
    [
      "metadata 169.254.169.254",
      () => `http://169.254.169.254:${origin.port}/latest/meta-data/`,
      /not a public unicast address/,
    ],
    ["name resolving to 10/8 (rebinding)", () => `http://rebind.test:${origin.port}/ok`, /10\.1\.2\.3/],
    ["name resolving to metadata", () => `http://metadata.test:${origin.port}/ok`, /169\.254\.169\.254/],
    [
      "name with one private answer among public ones",
      () => `http://mixed.test:${origin.port}/ok`,
      /10\.0\.0\.1/,
    ],
    ["name resolving to ::1", () => `http://v6loop.test:${origin.port}/ok`, /::1/],
    ["host outside the allowlist", () => "http://example.org/ok", /not in the source allowlist/],
    ["localhost", () => `http://localhost:${trap4.port}/ok`, /not in the source allowlist/],
    ["scheme not allowed", () => `https://origin.test:${origin.port}/ok`, /scheme https: not allowed/],
    ["non-HTTP scheme", () => `ftp://origin.test:${origin.port}/ok`, /scheme ftp: not allowed/],
    ["credentials in URL", () => `http://user:pw@origin.test:${origin.port}/ok`, /credentials in URL/],
  ];

  test("redirects to blocked targets: 0 requests reach them", async () => {
    const cases = blocked();
    if (trap6)
      cases.push(["loopback [::1]", () => `http://${trap6?.authority}/ok`, /not a public unicast address/]);
    for (const [label, target, reason] of cases) {
      const { t, events } = make();
      const trapsBefore = trap4.arrivals.length + (trap6?.arrivals.length ?? 0);
      await rejectsWith(t.get(via(target())), "policy", reason);
      const requests = events.filter((e) => e.type === "request");
      assert.equal(requests.length, 1, `${label}: ${requests.length} requests issued`);
      assert.ok(
        requests.every((e) => e.type === "request" && e.address === "127.0.0.1" && e.port === origin.port),
        `${label}: a request went somewhere other than the origin`,
      );
      assert.equal(
        trap4.arrivals.length + (trap6?.arrivals.length ?? 0),
        trapsBefore,
        `${label}: a trap server was reached`,
      );
      assert.ok(
        events.some((e) => e.type === "blocked"),
        `${label}: no blocked event`,
      );
    }
  });

  test("the same targets requested directly: 0 requests issued", async () => {
    for (const [label, target, reason] of blocked()) {
      const { t, events } = make();
      await rejectsWith(t.get(target()), "policy", reason);
      assert.equal(events.filter((e) => e.type === "request").length, 0, label);
    }
    assert.equal(trap4.arrivals.length, 0);
  });

  test("the production policy refuses the loopback origin itself", async () => {
    const { t, events } = make({ addressPolicy: PUBLIC_ONLY });
    const before = origin.arrivals.length;
    await rejectsWith(t.get(at("/ok")), "policy", /127\.0\.0\.1/);
    assert.equal(origin.arrivals.length, before);
    assert.equal(events.filter((e) => e.type === "request").length, 0);
  });

  test("redirect loops stop at the limit", { timeout: 5000 }, async () => {
    const { t } = make({ maxRedirects: 3 });
    const before = origin.hits("/loop");
    await rejectsWith(t.get(at("/loop")), "policy", /more than 3 redirects/);
    assert.equal(origin.hits("/loop") - before, 4);
  });

  test("allowed redirects within the allowlist are followed", async () => {
    const { t } = make();
    const res = await t.get(via(at("/ok")));
    assert.equal(res.status, 200);
    assert.equal(res.url, at("/ok"));
  });

  test("the connector's endpoint policy applies to every hop before it is requested (M02 review A-M1)", async () => {
    const { t, events } = make();
    const permit = (u: string) => new URL(u).pathname === "/redirect";
    const [redirects, oks] = [origin.hits("/redirect"), origin.hits("/ok")];
    await rejectsWith(t.get(via(at("/ok")), { permit }), "policy", /endpoint policy/);
    assert.equal(origin.hits("/redirect") - redirects, 1, "the permitted first hop was requested");
    assert.equal(origin.hits("/ok"), oks, "the refused redirect target was never requested");
    assert.ok(events.some((e) => e.type === "blocked" && /endpoint policy/.test(e.reason)));
    // A refused first URL sends nothing at all.
    await rejectsWith(t.get(at("/ok"), { permit }), "policy", /endpoint policy/);
    assert.equal(origin.hits("/ok"), oks);
  });
});

describe("per-source rate limiter", () => {
  const gapsOf = (times: number[]) => times.slice(1).map((x, i) => x - (times[i] ?? 0));

  async function measured(concurrent: boolean) {
    const limit = 1200; // 50 ms interval
    // A quota hook with varying latency, as the database round trip of the real one: it must not
    // shift sends relative to the limiter's slots (it runs before the slot is taken).
    let n = 0;
    const { t, events } = make({
      limiter: new RateLimiter(limit, concurrent ? 4 : 1),
      beforeRequest: () => new Promise<void>((r) => setTimeout(r, (n++ * 7) % 23)),
    });
    const before = origin.arrivals.length;
    if (concurrent) await Promise.all(Array.from({ length: 60 }, () => t.get(at("/ok"))));
    else for (let i = 0; i < 60; i++) await t.get(at("/ok"));
    const arrivals = origin.arrivals.slice(before).map((a) => a.at);
    const requests = events.flatMap((e) => (e.type === "request" ? [e] : []));
    const sends = requests.map((e) => e.at);
    const slots = requests.map((e) => e.slot);
    assert.equal(arrivals.length, 60);
    assert.equal(sends.length, 60);
    const span = (arrivals.at(-1) ?? 0) - (arrivals[0] ?? 0);
    return {
      ratePerMinute: (59 / span) * 60_000,
      // Slots granted closer than the interval (compared as next >= previous + interval, as the
      // limiter computes it, so float rounding of a subtraction cannot hide or invent a violation).
      earlySlots: slots.slice(1).filter((s, i) => s < (slots[i] ?? 0) + 50).length,
      // Requests handed to the network more than 5 ms after their slot.
      lateSends: requests.filter((e) => e.at - e.slot > 5).length,
      maxSlotToSend: Math.max(...requests.map((e) => e.at - e.slot)),
      minSendGap: Math.min(...gapsOf(sends)),
      minArrivalGap: Math.min(...gapsOf(arrivals)),
      // Shortest span of 11 consecutive arrivals (10 intervals).
      minArrivalSpan10: Math.min(...arrivals.slice(10).map((x, i) => x - (arrivals[i] ?? 0))),
    };
  }

  for (const concurrent of [false, true]) {
    const label = concurrent ? "concurrent" : "sequential";
    test(`60 ${label} requests stay at or below 1,200/min`, async () => {
      const m = await measured(concurrent);
      // Acceptance: the rate the server measured over the run.
      assert.ok(m.ratePerMinute <= 1200, `measured ${m.ratePerMinute.toFixed(1)} requests/min at the server`);
      // The limiter's own guarantee, exactly: every start at least one interval after the previous.
      assert.equal(m.earlySlots, 0, "starts granted closer than the 50 ms interval");
      // Sends follow their slot with nothing awaited in between, so two sends are never closer than
      // the interval by more than scheduling noise. (The send stamp is taken after acquire() resumes:
      // CI measured a send gap of 49.99 ms while the slots held, D-08, so send gaps are not asserted
      // exactly.) A database round trip between slot and send, the M02 review regression, delays
      // most sends by the hook's 0-22 ms; a GC pause may delay one or two.
      assert.ok(m.lateSends <= 2, `${m.lateSends} of 60 sends more than 5 ms after their slot`);
      // Arrival stamps share the test's event loop, so under load one stamp can be delayed by tens of
      // ms and the next single gap look near zero (seen: 1.01 ms under the parallel verify run, while
      // the send gaps held). Ten intervals bound that error: any 11 consecutive arrivals must span at
      // least 400 ms of the 500 ms the limiter spaces them by; unspaced they would arrive within a few ms.
      assert.ok(m.minArrivalSpan10 >= 400, `11 arrivals within ${m.minArrivalSpan10.toFixed(2)} ms`);
      console.log(
        `# ${label}: ${m.ratePerMinute.toFixed(1)}/min at server; min send gap ${m.minSendGap.toFixed(2)} ms; max slot-to-send ${m.maxSlotToSend.toFixed(3)} ms; min arrival gap ${m.minArrivalGap.toFixed(2)} ms; min 10-interval span ${m.minArrivalSpan10.toFixed(2)} ms`,
      );
    });
  }

  test("caps concurrency", async () => {
    const limiter = new RateLimiter(600_000, 2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        const release = await limiter.acquire();
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        release();
      }),
    );
    assert.equal(peak, 2);
  });

  test("a released slot goes to the waiter, not to a caller arriving in the same tick (M02 review A-L1)", async () => {
    const limiter = new RateLimiter(600_000, 1);
    let active = 0;
    let peak = 0;
    const hold = async (release: () => void) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      release();
    };
    const releaseA = await limiter.acquire();
    active++;
    peak = 1;
    const b = limiter.acquire().then(hold); // waits for A's slot
    active--;
    releaseA();
    const c = limiter.acquire().then(hold); // arrives between the release and B's resumption
    await Promise.all([b, c]);
    assert.equal(peak, 1, "B and C never hold slots at once");
  });

  test("one limiter per source; changed approved limits apply to it in place (M02 review A-L1)", async () => {
    const a = sourceLimiter("rate-test", 60, 1);
    assert.equal(sourceLimiter("rate-test", 60, 1), a);
    const b = sourceLimiter("rate-test", 30, 1);
    assert.equal(b, a, "transports built before and after the change share one limiter");
    assert.equal(a.intervalMs, 2000);
    // Raising the cap admits a waiter at once; lowering it never hands out a slot above the cap.
    const l = new RateLimiter(600_000, 1);
    const r1 = await l.acquire();
    let second = false;
    const p = l.acquire().then((r) => {
      second = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(second, false);
    l.reconfigure(600_000, 2);
    const r2 = await p;
    assert.equal(second, true);
    l.reconfigure(600_000, 1);
    let third = false;
    const q = l.acquire().then((r) => {
      third = true;
      return r;
    });
    r1();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(third, false, "2 held, cap lowered to 1: releasing one leaves 1 held, no hand-over");
    r2();
    (await q)();
    assert.equal(third, true);
    assert.throws(() => new RateLimiter(0), /ratePerMinute/);
    assert.throws(() => new RateLimiter(60, 0), /maxConcurrency/);
  });
});

describe("address policy", () => {
  test("only global unicast addresses are public", () => {
    const pub = [
      "1.2.3.4",
      "8.8.8.8",
      "172.32.0.1",
      "::ffff:8.8.8.8",
      "64:ff9b::808:808",
      "2002:808:808::",
      "2606:4700::1111",
    ];
    const priv = [
      "0.0.0.0",
      "10.9.8.7",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.2.1",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "[::1]",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:169.254.169.254",
      "64:ff9b::a00:1",
      "2002:a00:1::",
      "2001::1",
      "2001:db8::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "fe80::1%eth0",
      "ff02::1",
      "1::",
      "01.2.3.4",
      "1.2.3",
      "not-an-ip",
    ];
    for (const a of pub) assert.equal(isPublicAddress(a), true, a);
    for (const a of priv) assert.equal(isPublicAddress(a), false, a);
    assert.deepEqual(parseIPv6("::ffff:1.2.3.4"), [0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
    assert.equal(parseIPv6("1:2:3:4:5:6:7:8:9"), null);
    assert.equal(parseIPv6("1::2::3"), null);
  });
});
