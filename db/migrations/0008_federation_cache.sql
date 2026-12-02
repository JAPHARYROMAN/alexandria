-- 0008 M03-T04 bounded federation by identifier (AX-042.02, AX-043.01). Forward-only (ADR-005).
--
-- When the local catalogue holds no work for an identifier query, an approved source may be asked
-- for it (packages/core/src/search/federation.ts). The answer is cached here so the same lookup does
-- not reach the source again until it expires. Only permitted bibliographic metadata is kept: the
-- projection in federation.ts (record kind and id, title, subtitle, dates as stated, languages,
-- publishers, identifiers, linked work ids, the source page link). It is never a source_record,
-- never a work, and nothing here implies that this library holds the record.
--   outcome 'found'      records holds one or more projected records
--   outcome 'not_found'  the source answered that it has no such record (records is empty)
-- Failures and timeouts are never cached. A row is served only while expires_at is in the future,
-- its adapter_version matches the running adapter, and the source is still approved with
-- 'index_metadata' permitted; a source that is no longer approved has its rows deleted.
create table federation_cache (
  source_id text not null references source(id),
  lookup text not null check (lookup ~ '^[a-z0-9_]+:\S+$'),
  adapter_version text not null,
  outcome text not null check (outcome in ('found', 'not_found')),
  records jsonb not null check (jsonb_typeof(records) = 'array'),
  retrieved_at timestamptz not null,
  expires_at timestamptz not null,
  primary key (source_id, lookup),
  check (expires_at > retrieved_at),
  check ((outcome = 'found') = (jsonb_array_length(records) > 0))
);

create index federation_cache_expiry on federation_cache (expires_at);
