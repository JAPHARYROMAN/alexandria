// M02-T06 per-source daily request quota (AX-094.03), enforced per HTTP request.
//
// One unit of the source's daily_request_budget (UTC day) is reserved for every HTTP request a
// transport sends: every attempt of a retried request and every hop of a redirect. The reservation
// is its own statement, before anything is sent, so a request whose caller later rolls back still
// counts. When the ceiling is reached, or the source is no longer approved (the registry kill
// switch), the request is refused with a `policy` ConnectorError and nothing is sent.
//
// Scope: counters live in the database the transport is given. Requests sent through another
// database (another environment, or a tool with its own database) are not seen; the founder-approved
// envelope assumes one operational database per source.
import { maybeOne, one, type Sql } from "../platform/db.ts";
import { ConnectorError } from "./connector.ts";

const TODAY = "(now() at time zone 'utc')::date";

/** Why no request may be sent today, or null while units remain. Reads only; reserves nothing. */
export async function dailyQuotaExhausted(db: Sql, sourceId: string): Promise<string | null> {
  const q = await one<{ used: number | null; budget: number | null; day: string }>(
    db,
    `select (select requests from source_request_day where source_id = s.id and day = ${TODAY}) as used,
            s.daily_request_budget as budget, to_char(${TODAY}, 'YYYY-MM-DD') as day
       from source s where s.id = $1`,
    [sourceId],
  );
  if (q.budget === null || (q.used ?? 0) < q.budget) return null;
  return `daily request budget reached for source ${sourceId} (${q.used ?? 0} of ${q.budget} on ${q.day} UTC)`;
}

/**
 * Reserves one unit for a request about to be sent, or throws a `policy` ConnectorError (nothing
 * is sent) when the ceiling is reached or the source is no longer approved: the registry kill
 * switch (disableSource) is enforced per HTTP request, in the same statement as the unit, so a
 * transport built while the source was approved sends nothing once it is disabled (every attempt
 * and redirect hop passes through here). The status filter is on the SELECT that proposes the row:
 * for a source that is not approved it proposes none, so neither the insert nor the conflict
 * update runs, whether or not today's counter exists. A source without a ceiling would be counted only, but
 * transportForSource builds no transport for one (B-L6), so in practice every source has a ceiling.
 */
export async function reserveDailyRequest(db: Sql, sourceId: string): Promise<void> {
  const reserved = await maybeOne<{ requests: number }>(
    db,
    `insert into source_request_day as d (source_id, day, requests)
     select s.id, ${TODAY}, 1 from source s
      where s.id = $1 and s.status = 'approved'
        and (s.daily_request_budget is null or s.daily_request_budget >= 1)
     on conflict (source_id, day) do update set requests = d.requests + 1, updated_at = now()
      where d.requests < coalesce((select daily_request_budget from source where id = $1), 2147483647)
     returning requests`,
    [sourceId],
  );
  if (reserved) return;
  const s = await maybeOne<{ status: string }>(db, "select status from source where id = $1", [sourceId]);
  if (s?.status !== "approved")
    throw new ConnectorError(
      "policy",
      `source ${sourceId} is ${s?.status ?? "unknown"}; only approved sources may be contacted`,
    );
  throw new ConnectorError(
    "policy",
    (await dailyQuotaExhausted(db, sourceId)) ?? `daily request budget reached for source ${sourceId}`,
  );
}

/** The beforeRequest hook a transport for `sourceId` runs before every HTTP request. */
export function dailyQuotaHook(db: Sql, sourceId: string): (url: string) => Promise<void> {
  return () => reserveDailyRequest(db, sourceId);
}
