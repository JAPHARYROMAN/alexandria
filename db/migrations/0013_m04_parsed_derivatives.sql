-- 0013 Parsed derivatives and processing state (M04-T03, ADR-010). Forward-only (ADR-005).
--
-- AX-030.02: each derivative records its process version, input hash, output hash, creation time and
-- rights basis (0012's artifact_derivative_manifest_check). AX-028.02: processing is asynchronous and
-- its state is visible ("text extraction pending", "quarantined: …"), one row per original and
-- processor version.

-- 0012 required an acquisition record of every stored artifact; a derivative is made, not acquired,
-- and is held to its manifest instead.
alter table artifact drop constraint artifact_stored_record_check;
alter table artifact add constraint artifact_stored_record_check check (
  storage_locator is null or representation <> 'original'
  or (acquisition_method is not null and acquired_at is not null and acquisition_rights is not null)
);

-- One stored derivative per original, processor and processor version.
create unique index artifact_derivative_uq on artifact (derived_from, processor, processor_version)
  where representation <> 'original' and storage_locator is not null;

create table artifact_processing (
  artifact_id uuid not null references artifact(id),
  processor text not null,
  processor_version text not null,
  status text not null check (status in ('pending', 'succeeded', 'quarantined', 'failed')),
  -- The quarantine reason or failure class, and what happened, stated for the operator.
  reason text,
  detail text,
  derivative_id uuid references artifact(id),
  job_id bigint references job(id),
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (artifact_id, processor, processor_version),
  check ((status = 'succeeded') = (derivative_id is not null)),
  check ((status in ('quarantined', 'failed')) = (reason is not null))
);
