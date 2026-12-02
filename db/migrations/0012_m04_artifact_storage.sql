-- 0012 Artifact storage, copies and fixity (M04-T02, ADR-009). Forward-only (ADR-005).
--
-- AX-025.02: every stored artifact carries a stable id, media type, size, hash, source, acquisition
-- date, rights record, storage location and lifecycle status. The artifact table (0001) already has
-- id, media type, size, hash and representation; this adds the rest. Bytes live in object stores
-- (filesystem or S3-compatible) under a key derived from their SHA-256, never overwritten; each
-- store holding a copy is one artifact_copy row, and every check of a copy's bytes is one row of
-- fixity_event (append-only).

alter table artifact
  add column source_record_id uuid references source_record(id),
  add column acquisition_method text check (acquisition_method in ('harvest', 'contribution', 'import')),
  add column acquired_at timestamptz,
  -- The rights evaluation that allowed acquisition: {action, object, allowed, reason, decision_ids}.
  add column acquisition_rights jsonb,
  add column lifecycle_status text not null default 'active'
    check (lifecycle_status in ('active', 'damaged', 'missing', 'withdrawn')),
  add column lifecycle_changed_at timestamptz not null default now(),
  -- Derivatives (AX-030.02): the process version and the hash of the input they were made from.
  add column processor_version text,
  add column input_sha256 text check (input_sha256 ~ '^[0-9a-f]{64}$'),
  add column rights_basis text;

-- Stored bytes (storage_locator set) need the rest of AX-025.02's record. Rows from before this
-- migration have no storage_locator (none were stored), so the check holds for them.
alter table artifact add constraint artifact_stored_record_check check (
  storage_locator is null
  or (acquisition_method is not null and acquired_at is not null and acquisition_rights is not null)
);
alter table artifact add constraint artifact_derivative_manifest_check check (
  representation = 'original' or storage_locator is null
  or (processor_version is not null and input_sha256 is not null and rights_basis is not null)
);
-- One stored original per hash and owner: storing the same bytes again returns the same artifact.
create unique index artifact_original_uq on artifact (sha256, coalesce(edition_id, work_id))
  where representation = 'original' and storage_locator is not null;

create table artifact_copy (
  artifact_id uuid not null references artifact(id),
  store text not null check (store ~ '^[a-z][a-z0-9_-]{0,39}$'),
  object_key text not null check (object_key ~ '^[a-z0-9][a-z0-9/._-]*$' and object_key !~ '\.\.'),
  status text not null check (status in ('ok', 'corrupt', 'missing')),
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (artifact_id, store)
);

create table fixity_event (
  id bigint generated always as identity primary key,
  artifact_id uuid not null references artifact(id),
  store text not null,
  context text not null check (context in ('write', 'read', 'scan', 'restore')),
  expected_sha256 text not null check (expected_sha256 ~ '^[0-9a-f]{64}$'),
  observed_sha256 text check (observed_sha256 ~ '^[0-9a-f]{64}$'),
  outcome text not null check (outcome in ('ok', 'mismatch', 'missing', 'error')),
  detail text,
  checked_at timestamptz not null default clock_timestamp(),
  check ((outcome = 'ok') = (observed_sha256 is not null and observed_sha256 = expected_sha256))
);
create index fixity_event_artifact_idx on fixity_event (artifact_id, checked_at);

create function fixity_event_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'fixity_event is append-only';
end
$$;
create trigger fixity_event_no_change before update or delete on fixity_event
  for each statement execute function fixity_event_append_only();
