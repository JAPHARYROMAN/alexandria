-- 0007 M03-T02 search API: approximate matching (AX-043.01; ADR-006). Forward-only (ADR-005).
--
-- pg_trgm supplies trigram similarity for misspelled and accent-free queries. titles_normalized
-- holds every title of the work as the builder sees it (work title, original title, indexable
-- edition titles), each through normalizeTitle (packages/core/src/catalogue/text.ts) and joined
-- with " | ", so a query typed without diacritics or in another edition's language still finds
-- the work. Like every column of search_document it is derived: documents written before this
-- migration carry '' and an older index_version until `node tools/m03/search-index.ts rebuild`
-- (or the consumer) rewrites them under index version 2.
create extension if not exists pg_trgm;

alter table search_document add column titles_normalized text not null default '';

create index search_document_titles_trgm_idx on search_document using gin (titles_normalized gin_trgm_ops);
create index search_document_creators_trgm_idx on search_document using gin (creators_normalized gin_trgm_ops);
