-- 0009 Fixes for the M03-end independent review (verification/evidence/M03/review-findings.md).
-- Forward-only (ADR-005); 0004 and 0008 are unchanged.
--
-- A-M4: a source's request rate and concurrency were enforced per process only (an in-process
-- limiter), so the API's federation and a harvest running in another process together could exceed
-- the approved envelope. Every request a transport built from the registry sends now first takes a
-- send slot held here (one row per permitted concurrent request) and the next start time from the
-- source's pace row, in the database every process shares (shared-send-slot.ts). A slot is held under
-- a lease, so a process that dies holding one cannot block the source past the lease.
create table source_send_slot (
  source_id text not null references source(id),
  slot integer not null check (slot >= 0),
  holder text,
  held_until timestamptz,
  primary key (source_id, slot),
  check ((holder is null) = (held_until is null))
);

create table source_send_pace (
  source_id text primary key references source(id),
  -- No request of this source may start before this time (database clock).
  next_start timestamptz not null
);

-- A-M2: federation could spend the whole daily request budget of a source, leaving none for the
-- harvest. Its share is now part of the approved policy: at most this many of the day's requests
-- may be federation lookups. Null means federation may send nothing to the source.
alter table source add column federation_daily_request_budget integer
  check (federation_daily_request_budget is null or federation_daily_request_budget >= 0);
-- (approveSource keeps it within daily_request_budget; a federation unit is refused at either ceiling.)

-- Federation's own count within the day's requests (requests counts every request, federation's too).
alter table source_request_day add column federation_requests integer not null default 0
  check (federation_requests >= 0 and federation_requests <= requests);

-- A unit reserved for a request that was then not sent (its query's time ran out first) is given
-- back, so a counter can return to zero.
alter table source_request_day drop constraint source_request_day_requests_check;
alter table source_request_day add constraint source_request_day_requests_check check (requests >= 0);

-- The founder's decision at the M03-end review (2026-12-02): Open Library's federation share is
-- 1,000 of its 10,000 daily requests. operations/source-registry.yaml records it in the approved
-- envelope, so later approvals carry it; this sets it on a database where Open Library is already
-- approved.
update source set federation_daily_request_budget = 1000
 where id = 'open-library' and status = 'approved' and daily_request_budget >= 1000;
