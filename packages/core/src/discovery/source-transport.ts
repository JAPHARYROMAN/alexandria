// M02-T03: builds the outbound transport for a source from its APPROVED registry
// record, so allowlist, rate, concurrency and the daily request quota come from the
// founder-approved policy and cannot be widened by the caller: only tuning that
// cannot weaken a policy (timeouts, observer, User-Agent) may be passed. A source
// that is not approved or has no daily budget, or an operator without a
// User-Agent contact, gets no transport at all.
import { maybeOne, type Sql } from "../platform/db.ts";
import type { AddressPolicy } from "./address-policy.ts";
import { ConnectorError } from "./connector.ts";
import {
  HttpTransport,
  type HttpTransportOptions,
  type RateLimiter,
  type Resolver,
  sourceLimiter,
  userAgentFromEnv,
} from "./http-transport.ts";
import { dailyQuotaHook, type QuotaShare } from "./request-quota.ts";
import { sharedSendSlot } from "./shared-send-slot.ts";

/** Tuning that may be adjusted per deployment. Policy fields come only from the registry. */
export type TransportTuning = Pick<
  HttpTransportOptions,
  | "timeoutMs"
  | "maxRetries"
  | "backoffBaseMs"
  | "backoffMaxMs"
  | "maxRetryAfterSeconds"
  | "random"
  | "observer"
>;

export interface SourceTransportOptions extends TransportTuning {
  /** Defaults to userAgentFromEnv(): requires ALEXANDRIA_HTTP_CONTACT. */
  userAgent?: string;
  /**
   * Whose requests these are: "federation" lookups also count against the source's approved
   * federation share of the daily budget (M03-end review A-M2). Defaults to "any".
   */
  quotaShare?: QuotaShare;
}

/** Widening only a test may ask for: plain HTTP, a local resolver and address policy for a local server. */
export interface TestTransportOverrides {
  schemes?: readonly ("https" | "http")[];
  resolver?: Resolver;
  addressPolicy?: AddressPolicy;
  /** Its own in-process limiter, as in another process (the shared slot must then keep the envelope). */
  limiter?: RateLimiter;
}

export function transportForSource(
  db: Sql,
  sourceId: string,
  options: SourceTransportOptions = {},
): Promise<HttpTransport> {
  return build(db, sourceId, options, {});
}

/** TESTS ONLY: transportForSource with widened scheme, resolver and address policy. */
export function testOnlyTransportForSource(
  db: Sql,
  sourceId: string,
  options: SourceTransportOptions,
  overrides: TestTransportOverrides,
): Promise<HttpTransport> {
  return build(db, sourceId, options, overrides);
}

async function build(
  db: Sql,
  sourceId: string,
  options: SourceTransportOptions,
  overrides: TestTransportOverrides,
): Promise<HttpTransport> {
  const row = await maybeOne<{
    status: string;
    allowed_hosts: string[];
    rate_limit_per_minute: number | null;
    max_concurrency: number | null;
    daily_request_budget: number | null;
  }>(
    db,
    "select status, allowed_hosts, rate_limit_per_minute, max_concurrency, daily_request_budget from source where id = $1",
    [sourceId],
  );
  if (!row) throw new ConnectorError("policy", `unknown source ${sourceId}`);
  if (row.status !== "approved")
    throw new ConnectorError(
      "policy",
      `source ${sourceId} is ${row.status}; only approved sources may be contacted`,
    );
  if (row.rate_limit_per_minute === null || row.allowed_hosts.length === 0)
    throw new ConnectorError("policy", `source ${sourceId} has no approved rate limit or host allowlist`);
  if (row.daily_request_budget === null)
    throw new ConnectorError("policy", `source ${sourceId} has no approved daily request budget`);
  const { timeoutMs, maxRetries, backoffBaseMs, backoffMaxMs, maxRetryAfterSeconds, random, observer } =
    options;
  const userAgent = options.userAgent ?? userAgentFromEnv();
  const concurrency = row.max_concurrency ?? 1;
  // A shared slot is held from before the start wait until the response is read: at most the wait
  // for the others holding slots, plus one request (DNS and response each within timeoutMs).
  const leaseMs = 2 * (timeoutMs ?? 30_000) + 2 * concurrency * (60_000 / row.rate_limit_per_minute) + 10_000;
  return new HttpTransport({
    timeoutMs,
    maxRetries,
    backoffBaseMs,
    backoffMaxMs,
    maxRetryAfterSeconds,
    random,
    observer,
    ...overrides,
    sourceId,
    userAgent,
    allowedHosts: row.allowed_hosts,
    limiter: overrides.limiter ?? sourceLimiter(sourceId, row.rate_limit_per_minute, concurrency),
    beforeRequest: dailyQuotaHook(db, sourceId, options.quotaShare ?? "any"),
    sendSlot: sharedSendSlot(db, sourceId, { leaseMs }),
  } as HttpTransportOptions);
}
