-- 0005 Fixes for the M02-end independent review (verification/evidence/M02/review-findings.md).
-- Forward-only (ADR-005); 0003 and 0004 are unchanged.
--
-- B-H1: a cohort's own effects of one of its works (its creators admitted to the cohort, its
-- editions stream opened) no longer depend on which cohort moved the shared source_record. They
-- are applied once the work is finalized, by whichever path gets there, and recorded here.
alter table harvest_item add column settled boolean not null default false;

-- B-M1: a cohort resumed after a pause runs as a new job: the run number is part of the job's
-- idempotency key, so enqueueing a resumed cohort creates a job instead of returning the finished one.
alter table harvest_cohort add column run integer not null default 1 check (run >= 1);

-- B-L1/B-L2: requests_used is now reserved atomically BEFORE each connector call (and so counts calls
-- whose step later rolls back), not added at commit. It counts connector calls; every HTTP request
-- those calls make (retries and redirect hops included) counts against source_request_day.
--
-- B-M3: correction to the comment in 0004. Units in source_request_day were reserved per harvest
-- step, not per HTTP request, so retries and redirect hops were not counted. From this migration on,
-- the transport reserves one unit per HTTP request sent (request-quota.ts).
comment on column harvest_cohort.requests_used is
  'Connector calls reserved by this cohort (reserved before each call; bounded by definition.maxRequests).';
comment on table source_request_day is
  'Per-source daily request quota: one unit per HTTP request sent (attempts and redirect hops), reserved before sending. UTC days.';
