// M02-T03: builds the outbound transport for a source from its APPROVED registry
// record, so allowlist, rate and concurrency come from the founder-approved
// policy and cannot be widened by connector code. A source that is not approved,
// or an operator without a User-Agent contact, gets no transport at all.
import { maybeOne, type Sql } from "../platform/db.ts";
import type { AddressPolicy } from "./address-policy.ts";
import { ConnectorError } from "./connector.ts";
import {
  HttpTransport,
  type HttpTransportOptions,
  sourceLimiter,
  userAgentFromEnv,
} from "./http-transport.ts";

/** Tuning that may be adjusted per deployment; policy fields come only from the registry. */
export type TransportTuning = Omit<
  HttpTransportOptions,
  "sourceId" | "allowedHosts" | "limiter" | "userAgent" | "addressPolicy"
>;

export interface SourceTransportOptions extends TransportTuning {
  /** Defaults to userAgentFromEnv(): requires ALEXANDRIA_HTTP_CONTACT. */
  userAgent?: string;
  /** Tests only. */
  addressPolicy?: AddressPolicy;
}

export async function transportForSource(
  db: Sql,
  sourceId: string,
  options: SourceTransportOptions = {},
): Promise<HttpTransport> {
  const row = await maybeOne<{
    status: string;
    allowed_hosts: string[];
    rate_limit_per_minute: number | null;
    max_concurrency: number | null;
  }>(db, "select status, allowed_hosts, rate_limit_per_minute, max_concurrency from source where id = $1", [
    sourceId,
  ]);
  if (!row) throw new ConnectorError("policy", `unknown source ${sourceId}`);
  if (row.status !== "approved")
    throw new ConnectorError(
      "policy",
      `source ${sourceId} is ${row.status}; only approved sources may be contacted`,
    );
  if (row.rate_limit_per_minute === null || row.allowed_hosts.length === 0)
    throw new ConnectorError("policy", `source ${sourceId} has no approved rate limit or host allowlist`);
  const userAgent = options.userAgent ?? userAgentFromEnv();
  return new HttpTransport({
    ...options,
    sourceId,
    userAgent,
    allowedHosts: row.allowed_hosts,
    limiter: sourceLimiter(sourceId, row.rate_limit_per_minute, row.max_concurrency ?? 1),
  });
}
