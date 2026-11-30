-- 0002: fixes from the independent M01 review (verification/evidence/M01/review-findings.md).
-- Forward-only (ADR-005): 0001 is never edited.

-- L5: the historical-date check now validates the key components and that the
-- interval matches the stated precision (a "day" is one day, a "month" one month).
-- A key is year*10000 + month*100 + day with astronomical years; floor() keeps
-- the month/day part non-negative for BCE keys.
create function hdate_key_valid(k bigint) returns boolean
language sql immutable as $$
  select ((k - floor(k / 10000.0)::bigint * 10000) / 100) between 1 and 12
     and ((k - floor(k / 10000.0)::bigint * 10000) % 100) between 1 and 31
$$;

create or replace function hdate_valid(earliest bigint, latest bigint, prec text, circa boolean) returns boolean
language sql immutable as $$
  select case
    when prec is null then earliest is null and latest is null and circa is null
    when prec = 'unknown' then earliest is null and latest is null
    else prec in ('day','month','year','decade','century','millennium','range')
         and earliest is not null and latest is not null and earliest <= latest and circa is not null
         and hdate_key_valid(earliest) and hdate_key_valid(latest)
         and (prec <> 'day' or earliest = latest)
         and (prec <> 'month' or floor(earliest / 100.0) = floor(latest / 100.0))
         and (prec <> 'year' or floor(earliest / 10000.0) = floor(latest / 10000.0))
  end
$$;

-- M9: a consumer that keeps failing on one event no longer blocks forever.
-- Failures are counted; after the consumer's limit the event gets a
-- dead-letter receipt (kept, inspectable) and delivery continues.
alter table consumer_receipt
  add column outcome text not null default 'processed' check (outcome in ('processed', 'dead_letter'));

create table consumer_failure (
  consumer text not null,
  event_id uuid not null references outbox_event(id),
  attempts integer not null check (attempts > 0),
  last_error text not null,
  last_failed_at timestamptz not null default now(),
  primary key (consumer, event_id)
);

-- M5: splits must be undone last-in-first-out per survivor. merged_at is the
-- transaction timestamp and can tie; this sequence gives a strict order.
alter table work_merge add column seq bigserial not null;
create unique index work_merge_seq_uq on work_merge(seq);
