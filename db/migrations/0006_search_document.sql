-- 0006 M03-T01 derived search documents (AX-091.02, AX-043.02; ADR-002: search documents are
-- derived and rebuildable; ADR-006). Forward-only (ADR-005).
--
-- One row per active work whose metadata may be indexed. Each row is derived only from canonical
-- tables and rights evaluations (packages/core/src/search/documents.ts): it can be dropped and
-- rebuilt at any time, and holds nothing that is not in the catalogue. Fields of an edition or a
-- source record appear only while that object may itself be indexed, so a rights change purges them
-- when the document is rebuilt (outbox consumer "search-document").
create table search_document (
  work_id uuid primary key references work(id),
  index_version integer not null check (index_version >= 1),
  title text not null,
  title_normalized text not null,
  creators_normalized text not null,
  languages text[] not null,
  identifiers text[] not null,
  source_ids text[] not null,
  form text not null,
  access_status text not null check (access_status in ('metadata_only', 'unknown')),
  created_earliest bigint,
  created_latest bigint,
  published_earliest bigint,
  published_latest bigint,
  edition_count integer not null check (edition_count >= 0),
  document jsonb not null,
  tsv tsvector not null,
  doc_sha256 text not null check (doc_sha256 ~ '^[0-9a-f]{64}$'),
  built_at timestamptz not null default now()
);
create index search_document_tsv_idx on search_document using gin (tsv);
create index search_document_identifiers_idx on search_document using gin (identifiers);
create index search_document_languages_idx on search_document using gin (languages);
create index search_document_sources_idx on search_document using gin (source_ids);
create index search_document_published_idx on search_document (published_earliest, published_latest);

-- The text vector of a document, from the parts the builder lists: [{"t": text, "c": regconfig,
-- "w": weight A-D}]. Deterministic (IMMUTABLE), so a rebuild and an incremental build of the same
-- document produce the same vector.
create function search_tsv(parts jsonb) returns tsvector language plpgsql immutable strict as $$
declare
  p jsonb;
  v tsvector := ''::tsvector;
begin
  for p in select * from jsonb_array_elements(parts) loop
    v := v || setweight(to_tsvector((p->>'c')::regconfig, p->>'t'), (p->>'w')::"char");
  end loop;
  return v;
end $$;

-- One row per full rebuild: what was built, by which index version, and the hash of the set.
create table search_index_build (
  id bigserial primary key,
  index_version integer not null,
  documents integer not null check (documents >= 0),
  set_sha256 text not null check (set_sha256 ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null,
  finished_at timestamptz not null default now()
);

-- Rights decisions can expire without an event. Each consumer cycle re-evaluates the works whose
-- decisions expired since the previous cycle; this row records how far that has been done.
create table search_consumer_state (
  consumer text primary key,
  expiries_checked_until timestamptz not null
);
