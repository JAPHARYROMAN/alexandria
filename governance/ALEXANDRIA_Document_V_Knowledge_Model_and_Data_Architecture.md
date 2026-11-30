# ALEXANDRIA — Document V: Knowledge Model and Data Architecture

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-009–032, AX-042, AX-045–056, AX-090. Founder approval and field validation required for material decisions.

## Canonical entities
| Entity | Required fields / invariants |
|---|---|
| Work | UUID, title, type, language, lifecycle; not a file |
| Edition | work_id, publication date precision, publisher, language; many per work |
| Artifact | edition/work reference, media type, checksum, size, storage locator, access policy |
| Source observation | source_id, external_id, URL, observed_at, raw metadata hash, connector version |
| Agent | person/organization identity, aliases, external identifiers |
| Contribution | actor, object, action, timestamp, revision, consent reference |
| Claim | exact statement or bounded paraphrase, source locator, status, revision |
| Evidence | source artifact or observation, locator, method, relation to claim |
| Concept | label, language, taxonomy memberships, aliases |
| Relationship | typed subject/object, provenance, confidence rationale, review status |
| Rights decision | object, action, jurisdiction/scope, basis, status, expiry, reviewer |
| Job | type, payload reference, idempotency key, lease, attempt, outcome |

## Identity and lifecycle
Use stable opaque internal IDs; external ISBN, DOI, ORCID and source IDs are typed aliases, not interchangeable primary keys. Unique source/external-ID pairs prevent repeat imports. Hash bytes to detect identical artifacts, not identical intellectual works. Merge candidates using identifiers, normalized title, author, edition and language; uncertain matches require review. Preserve aliases and merge history; allow reversal. Separate original files, extracted text, generated summaries and translations. Record parser/model versions and source offsets. Never silently overwrite originals.

## Time and epistemology
Store event time, creation/publication time, observation time and status-change time independently. Support uncertain ranges and precision, including BCE; do not fabricate exact dates. Claims may be established, emerging, disputed, unverified, believed, refuted or speculative; record rationale and evidence. Lost/forgotten are availability or historical attributes, not truth ratings. Worthiness, authenticity, credibility, rights and preservation priority remain independent.

## Taxonomy and language
Support many-to-many membership in the sixteen domains defined in Document I. Store language tags, original labels, translations and translation provenance. Preserve original script. Allow taxonomy revisions, aliases and mappings without changing work IDs. Public JSON-LD export is a proposed interoperability layer; never export restricted fields.

## Physical storage
PostgreSQL foreign keys, unique constraints and transactions enforce integrity. Use object storage for authorized bytes; keep checksum and size in metadata. Index source IDs, work aliases, title/author, language and publication range; use full-text indexes only on permitted text. Add vector indexes only after evaluation. Private annotations and reading history require owner-scoped access. Apply retention and deletion policy to derivatives, caches and backups.

## Migration and acceptance
Use additive migrations first, backfill in bounded batches, validate counts and constraints, then retire old fields after compatibility checks. Test duplicate import, distinct translation, merge reversal, missing date, claim revision, denied access and checksum mismatch. Export and restore a representative collection with relationships intact. Physical DDL and retention durations require ADRs and review.
