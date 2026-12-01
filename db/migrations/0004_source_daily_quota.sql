-- 0004 Per-source daily request quota (M02-T06; AX-094, AX-033). Forward-only (ADR-005).
--
-- source.daily_request_budget (0001) was recorded at approval but not enforced.
-- The harvest now reserves one unit here, atomically and before each source
-- request, and pauses its cohort when the approved ceiling is reached. A unit is
-- spent when a request is about to be sent, whether or not its step later
-- commits, so the count is an upper bound on requests actually sent.
-- Days are UTC calendar days.

create table source_request_day (
  source_id text not null references source(id),
  day date not null,
  requests integer not null check (requests > 0),
  updated_at timestamptz not null default now(),
  primary key (source_id, day)
);
