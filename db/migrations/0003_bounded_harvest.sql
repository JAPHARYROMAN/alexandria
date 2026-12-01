-- 0003 Bounded harvest (M02-T05; AX-041, AX-038.02, AX-033). Forward-only (ADR-005).
--
-- A cohort is a bounded, named harvest of one source. Its progress lives only in
-- these tables and in source_record.state, so a killed worker can always resume:
--   harvest_cursor  one durable listing position per stream, advanced in the same
--                   transaction as the page's records (no page is half-written);
--   harvest_item    every record the cohort must process, admitted with its page;
--   observation_rights  the rights evaluation made for each observation, per action.

create table harvest_cohort (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{1,62}$'),
  source_id text not null references source(id),
  definition jsonb not null,
  definition_sha256 text not null check (definition_sha256 ~ '^[0-9a-f]{64}$'),
  connector_version text not null,
  status text not null default 'running' check (status in ('running', 'paused', 'completed')),
  paused_reason text,
  requests_used integer not null default 0 check (requests_used >= 0),
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((status = 'paused') = (paused_reason is not null)),
  check ((status = 'completed') = (completed_at is not null))
);

create table harvest_cursor (
  cohort_id text not null references harvest_cohort(id),
  stream text not null check (length(stream) > 0),
  ordinal integer not null,
  scope jsonb not null,
  -- Serialized connector Checkpoint (connector.ts); null = start of the listing.
  checkpoint text,
  pages_committed integer not null default 0 check (pages_committed >= 0),
  admitted integer not null default 0 check (admitted >= 0),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (cohort_id, stream),
  unique (cohort_id, ordinal)
);

create table harvest_item (
  cohort_id text not null references harvest_cohort(id),
  record_kind text not null check (record_kind in ('work', 'edition', 'agent')),
  external_id text not null check (length(external_id) > 0),
  seq integer not null,
  discovered_from text not null,
  -- pending until fetched; observed once a source_record exists (malformed bytes are observed and
  -- quarantined); gone when the source reports the record deleted or moved (detail says which).
  status text not null default 'pending' check (status in ('pending', 'observed', 'gone')),
  detail text,
  source_record_id uuid references source_record(id),
  primary key (cohort_id, external_id),
  unique (cohort_id, seq),
  check ((status = 'observed') = (source_record_id is not null))
);

create table observation_rights (
  source_record_id uuid not null references source_record(id),
  action text not null check (action in ('discover','index_metadata','acquire','preserve','redistribute','transform')),
  allowed boolean not null,
  reason text not null check (reason in ('granted', 'denied', 'source_policy', 'unknown_rights')),
  decision_ids uuid[] not null default '{}',
  cohort_id text references harvest_cohort(id),
  evaluated_at timestamptz not null default now(),
  primary key (source_record_id, action)
);
