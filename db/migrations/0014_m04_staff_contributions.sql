-- 0014 Staff tokens and contributions (M04-T06, ADR-011). Forward-only (ADR-005).
--
-- Founder decisions (2026-12-03): named staff sign in with tokens issued from the command line; they
-- contribute files or pasted text through the API and staff web pages; publication needs a rights
-- review by a reviewer who is not the uploader.
--
-- AX-028.01: provenance, rights claim and consent are captured before any byte is accepted.
-- AX-028.02: the original is never changed; metadata corrections are recorded edits; new content is a
-- new version. AX-028.03: content and metadata are kept apart; nothing reaches the catalogue (work,
-- edition, rights decisions) before publication.
--
-- The database itself refuses every path to publication that skips the review (triggers below):
-- a contribution becomes 'published' only with an approving review of its current version and
-- metadata by another reviewer, publication consent and a successful parse; a contributed artifact
-- is granted no rights and leaves its contribution only through publication.

-- Staff tokens: one row per issued token. The token itself is never stored; it is an HMAC-signed
-- claim naming this row's id, which must be live when the token is presented.
create table staff_token (
  id uuid primary key,
  principal_id uuid not null references principal(id),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  issued_by text not null check (length(btrim(issued_by)) between 1 and 200),
  note text check (note is null or length(note) <= 500),
  revoked_at timestamptz,
  revoked_by text,
  check (expires_at > issued_at and expires_at <= issued_at + interval '30 days'),
  check ((revoked_at is null) = (revoked_by is null))
);
create index staff_token_principal_idx on staff_token (principal_id);

create table contribution (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references principal(id),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'rejected', 'published')),
  -- {origin, obtained}: where the material comes from and how the uploader obtained it.
  provenance jsonb not null,
  -- {basis, statement, licence?}: the uploader's claim; the reviewer decides.
  rights_claim jsonb not null,
  -- {version, text_sha256, store, process, publish, given_at}: the statement agreed to, by hash.
  consent jsonb not null,
  -- {title, creators, language, date, edition_statement, publisher, notes, work}; null = unknown.
  metadata jsonb not null,
  metadata_revision int not null default 0 check (metadata_revision >= 0),
  current_version int not null default 0 check (current_version >= 0),
  work_id uuid references work(id),
  edition_id uuid references edition(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  published_at timestamptz,
  check ((consent ->> 'store') = 'true' and (consent ->> 'process') = 'true'),
  check ((status = 'published') = (edition_id is not null and work_id is not null and published_at is not null)),
  check (status <> 'submitted' or submitted_at is not null)
);
create index contribution_status_idx on contribution (status, updated_at);

-- Contributed originals belong to their contribution until publication moves them to the edition.
alter table artifact add column contribution_id uuid references contribution(id);
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'artifact'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%num_nonnulls(edition_id, work_id)%'
  loop
    execute format('alter table artifact drop constraint %I', c.conname);
  end loop;
end $$;
alter table artifact add constraint artifact_owner_check
  check (num_nonnulls(edition_id, work_id, contribution_id) = 1);
drop index artifact_original_uq;
create unique index artifact_original_uq on artifact (sha256, coalesce(edition_id, work_id, contribution_id))
  where representation = 'original' and storage_locator is not null;
create index artifact_contribution_idx on artifact (contribution_id) where contribution_id is not null;

create table contribution_version (
  contribution_id uuid not null references contribution(id),
  version int not null check (version > 0),
  artifact_id uuid not null references artifact(id),
  uploaded_by uuid not null references principal(id),
  uploaded_at timestamptz not null default now(),
  file_name text check (file_name is null or length(file_name) between 1 and 255),
  reason text check (reason is null or length(reason) <= 2000),
  primary key (contribution_id, version)
);

-- Every metadata change, field by field, with who, when and why (AX-028.02: corrections are edits).
create table contribution_edit (
  id bigserial primary key,
  contribution_id uuid not null references contribution(id),
  revision int not null check (revision > 0),
  field text not null check (field in
    ('title', 'creators', 'language', 'date', 'edition_statement', 'publisher', 'notes', 'work')),
  before jsonb,
  after jsonb,
  edited_by uuid not null references principal(id),
  edited_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 1 and 2000)
);
create index contribution_edit_idx on contribution_edit (contribution_id, revision);

create table contribution_review (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null references contribution(id),
  version int not null,
  metadata_revision int not null,
  reviewer_id uuid not null references principal(id),
  decision text not null check (decision in ('approved', 'rejected')),
  -- approved: the rights basis the reviewer records; rejected: what must change.
  basis text not null check (length(btrim(basis)) between 1 and 2000),
  scope text check (scope in ('full', 'metadata_only')),
  licence text check (licence is null or length(licence) <= 200),
  attribution text check (attribution is null or length(attribution) <= 500),
  decided_at timestamptz not null default now(),
  check ((decision = 'approved') = (scope is not null))
);
create index contribution_review_idx on contribution_review (contribution_id, decided_at);

-- Versions, edits and reviews are history: never changed or deleted.
create function contribution_history_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '55000';
end $$;
create trigger contribution_version_no_change before update or delete on contribution_version
  for each row execute function contribution_history_append_only();
create trigger contribution_edit_no_change before update or delete on contribution_edit
  for each row execute function contribution_history_append_only();
create trigger contribution_review_no_change before update or delete on contribution_review
  for each row execute function contribution_history_append_only();

-- A review is by a current reviewer or admin who is not the uploader, of the submitted contribution's
-- current version and metadata.
create function contribution_review_check() returns trigger language plpgsql as $$
declare c contribution;
begin
  select * into c from contribution where id = new.contribution_id for update;
  if c.uploader_id = new.reviewer_id then
    raise exception 'the uploader cannot review their own contribution' using errcode = '23514';
  end if;
  if not exists (select 1 from principal p join principal_role r on r.principal_id = p.id
                  where p.id = new.reviewer_id and p.disabled_at is null and r.role in ('reviewer', 'admin')) then
    raise exception 'reviews need an active reviewer or admin' using errcode = '23514';
  end if;
  if c.status <> 'submitted' then
    raise exception 'only a submitted contribution is reviewed (status %)', c.status using errcode = '23514';
  end if;
  if new.version <> c.current_version or new.metadata_revision <> c.metadata_revision then
    raise exception 'the review is of version %/revision %, the contribution is at %/%',
      new.version, new.metadata_revision, c.current_version, c.metadata_revision using errcode = '23514';
  end if;
  return new;
end $$;
create trigger contribution_review_guard before insert on contribution_review
  for each row execute function contribution_review_check();

-- Status changes: a contribution starts as a draft; 'published' needs the approving review, the
-- consent to publish and a successful parse of the current version, and is final here (takedown is
-- M04-T07); a published contribution's content and metadata no longer change.
create function contribution_status_check() returns trigger language plpgsql as $$
declare art uuid;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.current_version <> 0 or new.metadata_revision <> 0 then
      raise exception 'a contribution starts as an empty draft' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.status = 'published' then
    raise exception 'a published contribution does not change here' using errcode = '23514';
  end if;
  if new.uploader_id <> old.uploader_id or new.consent <> old.consent
     or new.provenance <> old.provenance or new.rights_claim <> old.rights_claim then
    raise exception 'uploader, provenance, rights claim and consent are fixed at creation' using errcode = '23514';
  end if;
  if new.status = 'published' then
    if old.status <> 'submitted' then
      raise exception 'only a submitted contribution is published' using errcode = '23514';
    end if;
    if (new.consent ->> 'publish') is distinct from 'true' then
      raise exception 'the uploader did not consent to publication' using errcode = '23514';
    end if;
    if new.current_version <> old.current_version or new.metadata_revision <> old.metadata_revision
       or new.metadata <> old.metadata then
      raise exception 'publication does not change content or metadata' using errcode = '23514';
    end if;
    if not exists (select 1 from contribution_review r
                    where r.contribution_id = new.id and r.decision = 'approved'
                      and r.version = new.current_version and r.metadata_revision = new.metadata_revision
                      and r.reviewer_id <> new.uploader_id) then
      raise exception 'publication needs an approving review of this version by another reviewer'
        using errcode = '23514';
    end if;
    select v.artifact_id into art from contribution_version v
     where v.contribution_id = new.id and v.version = new.current_version;
    if art is null or not exists (select 1 from artifact_processing p
                                   where p.artifact_id = art and p.status = 'succeeded') then
      raise exception 'publication needs a successfully parsed current version' using errcode = '23514';
    end if;
  elsif new.work_id is not null or new.edition_id is not null or new.published_at is not null then
    raise exception 'only publication links a work and edition' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger contribution_status_guard before insert or update on contribution
  for each row execute function contribution_status_check();

-- A contributed artifact leaves its contribution only for the edition its publication made.
create function artifact_contribution_check() returns trigger language plpgsql as $$
begin
  if old.contribution_id is not null and new.contribution_id is distinct from old.contribution_id then
    if new.contribution_id is not null or not exists (
         select 1 from contribution c
          where c.id = old.contribution_id and c.status = 'published' and c.edition_id = new.edition_id) then
      raise exception 'a contributed artifact moves only to the edition its publication made'
        using errcode = '23514';
    end if;
  end if;
  if old.contribution_id is null and new.contribution_id is not null then
    raise exception 'an artifact is not moved into a contribution' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger artifact_contribution_guard before update on artifact
  for each row execute function artifact_contribution_check();

-- No rights are granted on a contributed artifact while it belongs to its contribution: publication
-- is the only way to them.
create function rights_contribution_check() returns trigger language plpgsql as $$
begin
  if new.decision = 'granted' and new.artifact_id is not null and exists (
       select 1 from artifact a where a.id = new.artifact_id and a.contribution_id is not null) then
    raise exception 'rights on a contributed artifact are granted only through publication'
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger rights_contribution_guard before insert on rights_decision
  for each row execute function rights_contribution_check();

-- What the parser found (title, language, sections), offered to staff as suggestions only.
alter table artifact_processing add column extracted jsonb;
