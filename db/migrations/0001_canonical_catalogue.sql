-- 0001 Canonical catalogue (M01-T03). See architecture/decisions/ADR-005-canonical-schema.md.
-- Sources: Doc V entity table; Doc III AX-024, AX-026, AX-041, AX-090, AX-100; conflict ruling C-08 (union).
-- Conventions: opaque UUID ids; external identifiers are typed aliases, never primary keys;
-- historical dates use (earliest, latest, precision, circa, source_text) with
-- earliest/latest as "date keys" = astronomical_year * 10000 + month * 100 + day (bigint).

-- ───────────── Lookups ─────────────
create table knowledge_domain (
  code text primary key check (code ~ '^F\.\d{2}$'),
  label text not null unique
);
insert into knowledge_domain(code, label) values
  ('F.01','Existence and the Cosmos'), ('F.02','Formal and Fundamental Sciences'),
  ('F.03','Life and Biological Existence'), ('F.04','Mind and Consciousness'),
  ('F.05','History and Civilizations'), ('F.06','Philosophy and Human Thought'),
  ('F.07','Religion, Spirituality and Mythology'), ('F.08','Technology and Engineering'),
  ('F.09','Earth and the Natural World'), ('F.10','Politics, Law and Governance'),
  ('F.11','Economics and Human Enterprise'), ('F.12','Agriculture and Human Survival'),
  ('F.13','Culture, Language and Society'), ('F.14','Arts and Creative Expression'),
  ('F.15','Mysteries and Unconventional Knowledge'), ('F.16','Futures and Possibilities');

-- Doc I ch. 016: twelve labels; "forgotten" and "lost" describe availability, not truth.
create table epistemic_status (
  code text primary key,
  dimension text not null check (dimension in ('epistemic', 'availability')),
  label text not null
);
insert into epistemic_status(code, dimension, label) values
  ('established','epistemic','Established'), ('emerging','epistemic','Emerging'),
  ('disputed','epistemic','Disputed'), ('unverified','epistemic','Unverified'),
  ('believed','epistemic','Believed'), ('refuted','epistemic','Refuted'),
  ('obsolete','epistemic','Obsolete'), ('hypothetical','epistemic','Hypothetical'),
  ('speculative','epistemic','Speculative'), ('unknown','epistemic','Unknown'),
  ('forgotten','availability','Forgotten'), ('lost','availability','Lost');

create table work_form (
  code text primary key,
  label text not null
);
insert into work_form(code, label) values
  ('book','Book'), ('article','Article'), ('thesis','Thesis'), ('manuscript','Manuscript'),
  ('dataset','Dataset'), ('software','Software'), ('image','Image'), ('map','Map'),
  ('audio','Audio recording'), ('video','Video recording'), ('object','Physical object'),
  ('oral_history','Oral history'), ('web_resource','Web resource'), ('collection','Collection'),
  ('other','Other'), ('unknown','Unknown');

-- Shared validation for the historical-date column group.
create function hdate_valid(earliest bigint, latest bigint, prec text, circa boolean) returns boolean
language sql immutable as $$
  select case
    when prec is null then earliest is null and latest is null and circa is null
    when prec = 'unknown' then earliest is null and latest is null
    else prec in ('day','month','year','decade','century','millennium','range')
         and earliest is not null and latest is not null and earliest <= latest and circa is not null
  end
$$;

-- ───────────── Identity / principals (M01-T10) ─────────────
create table principal (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('user', 'service')),
  display_name text not null check (length(btrim(display_name)) > 0),
  created_at timestamptz not null default now(),
  disabled_at timestamptz
);
create table principal_role (
  principal_id uuid not null references principal(id),
  role text not null check (role in ('contributor', 'reviewer', 'admin')),
  granted_by uuid references principal(id),
  granted_at timestamptz not null default now(),
  primary key (principal_id, role)
);

-- ───────────── Catalogue ─────────────
create table work (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  title_normalized text not null,
  original_title text,
  form text not null default 'unknown' references work_form(code),
  original_language text check (original_language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  lifecycle text not null default 'active' check (lifecycle in ('active', 'merged', 'withdrawn')),
  merged_into uuid references work(id),
  created_earliest bigint, created_latest bigint, created_precision text, created_circa boolean, created_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((lifecycle = 'merged') = (merged_into is not null)),
  check (merged_into is distinct from id),
  check (hdate_valid(created_earliest, created_latest, created_precision, created_circa))
);
create index work_title_normalized_idx on work(title_normalized);
create index work_created_idx on work(created_earliest, created_latest);

create table work_domain (
  work_id uuid not null references work(id),
  domain_code text not null references knowledge_domain(code),
  assigned_by text not null check (assigned_by in ('source', 'reviewer', 'machine')),
  primary key (work_id, domain_code)
);

create table edition (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references work(id),
  title text not null check (length(btrim(title)) > 0),
  edition_statement text,
  language text check (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  publisher text,
  relation_to_original text not null default 'unknown'
    check (relation_to_original in ('original', 'translation', 'revision', 'facsimile', 'abridgement', 'unknown')),
  translated_from_language text check (translated_from_language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  published_earliest bigint, published_latest bigint, published_precision text, published_circa boolean, published_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (hdate_valid(published_earliest, published_latest, published_precision, published_circa)),
  check (translated_from_language is null or relation_to_original = 'translation')
);
create index edition_work_idx on edition(work_id);

create table agent (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('person', 'organization', 'unknown')),
  display_name text not null check (length(btrim(display_name)) > 0),
  name_normalized text not null,
  created_at timestamptz not null default now()
);
create index agent_name_normalized_idx on agent(name_normalized);
create table agent_alias (
  agent_id uuid not null references agent(id),
  alias text not null check (length(btrim(alias)) > 0),
  language text,
  primary key (agent_id, alias)
);

create table work_agent (
  work_id uuid not null references work(id),
  agent_id uuid not null references agent(id),
  role text not null check (role in ('author', 'creator', 'contributor', 'compiler', 'attributed')),
  ordinal smallint not null default 0,
  primary key (work_id, agent_id, role)
);
create table edition_agent (
  edition_id uuid not null references edition(id),
  agent_id uuid not null references agent(id),
  role text not null check (role in ('translator', 'editor', 'illustrator', 'publisher', 'contributor')),
  ordinal smallint not null default 0,
  primary key (edition_id, agent_id, role)
);

-- Artifact = a particular file or representation; never "the work". Doc V; AX-030.
create table artifact (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid references edition(id),
  work_id uuid references work(id),
  representation text not null check (representation in ('original', 'extracted_text', 'derivative')),
  derived_from uuid references artifact(id),
  processor text,
  media_type text not null check (media_type ~ '^[a-z]+/[a-z0-9.+-]+$'),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint check (byte_size > 0),
  storage_locator text,
  external_url text check (external_url ~ '^https?://'),
  created_at timestamptz not null default now(),
  check (num_nonnulls(edition_id, work_id) = 1),
  check (num_nonnulls(storage_locator, external_url) >= 1),
  check (storage_locator is null or (sha256 is not null and byte_size is not null)),
  check ((representation = 'original') = (derived_from is null)),
  check (representation = 'original' or processor is not null)
);
create index artifact_sha256_idx on artifact(sha256);

-- ───────────── Typed identifiers (aliases) ─────────────
create table identifier_type (
  code text primary key,
  scope text not null check (scope in ('work', 'edition', 'agent', 'any')),
  label text not null
);
insert into identifier_type(code, scope, label) values
  ('isbn10','edition','ISBN-10'), ('isbn13','edition','ISBN-13'),
  ('oclc','edition','OCLC number'), ('lccn','edition','Library of Congress Control Number'),
  ('ia','edition','Internet Archive identifier'), ('gutenberg','edition','Project Gutenberg ebook number'),
  ('olid_work','work','Open Library work ID'), ('olid_edition','edition','Open Library edition ID'),
  ('olid_author','agent','Open Library author ID'), ('orcid','agent','ORCID iD'),
  ('wikidata','any','Wikidata QID'), ('doi','any','Digital Object Identifier');

create table identifier (
  id bigserial primary key,
  type text not null references identifier_type(code),
  value text not null check (length(value) > 0),
  work_id uuid references work(id),
  edition_id uuid references edition(id),
  agent_id uuid references agent(id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(work_id, edition_id, agent_id) = 1)
);
create unique index identifier_assignment_uq
  on identifier(type, value, coalesce(work_id, edition_id, agent_id));
create index identifier_lookup_idx on identifier(type, value);

create function identifier_scope_check() returns trigger language plpgsql as $$
declare s text;
begin
  select scope into s from identifier_type where code = new.type;
  if s = 'work' and new.work_id is null then
    raise exception 'identifier type % must be attached to a work', new.type using errcode = '23514', constraint = 'identifier_scope';
  elsif s = 'edition' and new.edition_id is null then
    raise exception 'identifier type % must be attached to an edition', new.type using errcode = '23514', constraint = 'identifier_scope';
  elsif s = 'agent' and new.agent_id is null then
    raise exception 'identifier type % must be attached to an agent', new.type using errcode = '23514', constraint = 'identifier_scope';
  end if;
  return new;
end $$;
create trigger identifier_scope before insert or update on identifier
  for each row execute function identifier_scope_check();

-- ───────────── Sources and observations ─────────────
create table source (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{1,62}$'),
  name text not null unique,
  homepage text check (homepage ~ '^https?://'),
  protocol text,
  status text not null default 'candidate' check (status in ('candidate', 'approved', 'disabled')),
  permitted_operations text[] not null default '{}'
    check (permitted_operations <@ array['discover','index_metadata','acquire','preserve','redistribute','transform']),
  allowed_hosts text[] not null default '{}',
  rate_limit_per_minute integer check (rate_limit_per_minute > 0),
  max_concurrency integer check (max_concurrency > 0),
  daily_request_budget integer check (daily_request_budget > 0),
  policy_urls text[] not null default '{}',
  policy_reviewed_on date,
  policy_reviewer text,
  policy_notes text,
  contact text,
  approved_by uuid references principal(id),
  approved_at timestamptz,
  disabled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'approved' or (approved_by is not null and approved_at is not null
         and policy_reviewed_on is not null and policy_reviewer is not null
         and cardinality(policy_urls) > 0 and cardinality(allowed_hosts) > 0
         and rate_limit_per_minute is not null)),
  check (status <> 'disabled' or disabled_reason is not null)
);

-- AX-041 workflow states (rights and epistemic assessment are separate).
create table source_record (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references source(id),
  external_id text not null check (length(external_id) > 0),
  record_kind text not null check (record_kind in ('work', 'edition', 'agent', 'item')),
  url text check (url ~ '^https?://'),
  observed_at timestamptz not null,
  raw_sha256 text not null check (raw_sha256 ~ '^[0-9a-f]{64}$'),
  raw_payload jsonb,
  connector_version text not null,
  work_id uuid references work(id),
  edition_id uuid references edition(id),
  agent_id uuid references agent(id),
  state text not null default 'candidate' check (state in (
    'candidate', 'policy_review', 'metadata_accepted', 'identity_resolved', 'identity_unresolved',
    'acquisition_authorized', 'external_only', 'fetch_in_progress', 'quarantined', 'processed',
    'indexed', 'published', 'deferred', 'restricted', 'withdrawn', 'superseded')),
  state_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint source_record_source_external_uq unique (source_id, external_id)
);
create index source_record_work_idx on source_record(work_id);
create index source_record_edition_idx on source_record(edition_id);

-- ───────────── Rights decisions (Doc XI; AX-100) ─────────────
create table rights_decision (
  id uuid primary key default gen_random_uuid(),
  work_id uuid references work(id),
  edition_id uuid references edition(id),
  artifact_id uuid references artifact(id),
  source_record_id uuid references source_record(id),
  action text not null check (action in ('discover','index_metadata','acquire','preserve','redistribute','transform')),
  decision text not null check (decision in ('granted', 'denied')),
  basis text not null check (length(btrim(basis)) > 0),
  basis_evidence text,
  license text,
  attribution text,
  jurisdiction text not null default 'global' check (jurisdiction = 'global' or jurisdiction ~ '^[A-Z]{2}$'),
  reviewer_id uuid not null references principal(id),
  decided_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references principal(id),
  revocation_reason text,
  check (num_nonnulls(work_id, edition_id, artifact_id, source_record_id) = 1),
  check (expires_at is null or expires_at > decided_at),
  check ((revoked_at is null) = (revoked_by is null) and (revoked_at is null) = (revocation_reason is null))
);
create index rights_decision_lookup_idx on rights_decision(action, work_id, edition_id, artifact_id, source_record_id);

-- Independent assessment dimensions (AX-022): never folded into rights.
create table work_assessment (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references work(id),
  dimension text not null check (dimension in
    ('worthiness', 'credibility', 'authenticity', 'historical_significance', 'preservation_priority')),
  value text not null,
  rationale text not null,
  assessor_id uuid references principal(id),
  assessor_kind text not null check (assessor_kind in ('reviewer', 'machine', 'source')),
  assessed_at timestamptz not null default now(),
  superseded_by uuid references work_assessment(id)
);

-- ───────────── Identity resolution (AX-026) ─────────────
create table merge_candidate (
  id uuid primary key default gen_random_uuid(),
  work_a uuid not null references work(id),
  work_b uuid not null references work(id),
  score numeric(5,4) not null check (score between 0 and 1),
  evidence jsonb not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references principal(id),
  reviewed_at timestamptz,
  check (work_a < work_b)
);
create unique index merge_candidate_pair_uq on merge_candidate(work_a, work_b);

create table work_merge (
  id uuid primary key default gen_random_uuid(),
  survivor_id uuid not null references work(id),
  merged_id uuid not null references work(id),
  rationale text not null check (length(btrim(rationale)) > 0),
  manifest jsonb not null,
  merged_by uuid not null references principal(id),
  merged_at timestamptz not null default now(),
  reversed_by uuid references principal(id),
  reversed_at timestamptz,
  check (survivor_id <> merged_id),
  check ((reversed_by is null) = (reversed_at is null))
);

-- ───────────── Audit (append-only, M01-T09) ─────────────
create table audit_event (
  id bigserial primary key,
  occurred_at timestamptz not null default now(),
  actor_principal_id uuid references principal(id),
  actor_label text not null,
  action text not null,
  object_kind text not null,
  object_id text not null,
  before_sha256 text check (before_sha256 ~ '^[0-9a-f]{64}$'),
  after_sha256 text check (after_sha256 ~ '^[0-9a-f]{64}$'),
  correlation_id uuid,
  details jsonb not null default '{}'
);
create index audit_event_object_idx on audit_event(object_kind, object_id);

create function audit_event_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_event is append-only (% rejected)', tg_op using errcode = '42501';
end $$;
create trigger audit_event_no_update before update or delete on audit_event
  for each row execute function audit_event_append_only();
create trigger audit_event_no_truncate before truncate on audit_event
  for each statement execute function audit_event_append_only();

-- ───────────── Durable jobs (M01-T07; Doc X control plane) ─────────────
create table queue_control (
  queue text primary key,
  paused boolean not null default false,
  paused_reason text,
  updated_at timestamptz not null default now(),
  check (not paused or paused_reason is not null)
);

create table job (
  id bigserial primary key,
  queue text not null check (length(queue) > 0),
  kind text not null check (length(kind) > 0),
  payload jsonb not null default '{}',
  idempotency_key text not null,
  source_id text references source(id),
  state text not null default 'queued'
    check (state in ('queued', 'leased', 'running', 'succeeded', 'failed', 'paused', 'dead_letter')),
  priority integer not null default 0,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts > 0),
  run_after timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  last_heartbeat_at timestamptz,
  last_error_class text,
  last_error text,
  result jsonb,
  result_sha256 text check (result_sha256 ~ '^[0-9a-f]{64}$'),
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint job_idempotency_key_uq unique (idempotency_key),
  check ((state in ('leased', 'running')) = (lease_owner is not null and lease_expires_at is not null)),
  check ((state = 'succeeded') = (result_sha256 is not null))
);
create index job_claim_idx on job(queue, state, run_after, priority desc, id);

-- ───────────── Transactional outbox (M01-T08) ─────────────
create table outbox_event (
  id uuid primary key default gen_random_uuid(),
  seq bigserial not null unique,
  topic text not null,
  aggregate_kind text not null,
  aggregate_id text not null,
  payload jsonb not null,
  correlation_id uuid,
  occurred_at timestamptz not null default now()
);
create table consumer_receipt (
  consumer text not null,
  event_id uuid not null references outbox_event(id),
  processed_at timestamptz not null default now(),
  primary key (consumer, event_id)
);
