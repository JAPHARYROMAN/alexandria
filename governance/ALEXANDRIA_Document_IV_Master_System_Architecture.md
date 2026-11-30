# ALEXANDRIA — Document IV: Master System Architecture

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-024–044, AX-054–056, AX-089–099. Founder approval and field validation required for material decisions.

## Baseline and boundaries
Adopt a modular monolith plus durable asynchronous workers for G1, not a fleet of microservices. Candidate baseline: Next.js/React/TypeScript presentation, PostgreSQL for canonical metadata and initial search, S3-compatible authorized artifact storage, Python workers for parsing and OCR. Supabase is an optional managed implementation, not a domain dependency. Pin supported versions in an ADR after a clean-environment compatibility test. No provider is approved merely by this document.

| Module | Owns | Contract |
|---|---|---|
| Catalogue | Works, editions, source records | Work lookup, identity resolution |
| Admission | Rights decisions and review | Action-specific authorization |
| Discovery | Source registry, cursors, harvest jobs | Normalized observations |
| Search | Derived indexes, federated retrieval | Ranked results with provenance |
| Library | Authorized artifacts and collections | Access-checked reader manifests |
| Identity | Principals, roles, consent | Authenticated subject and policy context |
| Compute | Job leases, quotas, execution receipts | Submit, claim, heartbeat, finish |
| Intelligence | Derived answers and evidence | Cited outputs, never source overwrite |
| Community | Contributions, discussions, revisions | Moderated publication |

## Logical architecture
```mermaid
flowchart TD
 UI[Web / Lite / Reader] --> API[Application API]
 API --> CAT[Canonical catalogue]
 API --> SEARCH[Search and federation]
 API --> LIB[Library and access policy]
 ADE[Discovery connectors] --> Q[Durable jobs]
 Q --> WORK[Remote workers]
 WORK --> ADM[Admission and normalization]
 ADM --> CAT
 CAT --> OUT[Transactional outbox]
 OUT --> SEARCH
 LIB --> OBJ[Authorized object storage]
 SEARCH --> EXT[External indexes]
 API --> AI[Source-grounded intelligence]
 AI --> SEARCH
```
## Contracts and consistency
Use versioned JSON APIs, opaque cursor pagination, explicit error codes and correlation IDs. Public search returns work ID, title, source, access status, retrieval timestamp and result kind; never imply a remote result is locally preserved. Mutation endpoints require authorization and idempotency where retries are expected. Persist canonical changes and outbox events in one transaction; consumers deduplicate event IDs. Derived indexes are rebuildable and may be eventually consistent. Record indexing lag. Use bounded retries, jitter and dead-letter review. No distributed transaction assumption.

## Deployment topology
Separate development, staging and production credentials, storage and databases. Public web delivery may use edge hosting; persistent workers must run on eligible remote compute. Do not depend on a browser tab or founder PC for production jobs. Restrict network egress and worker access; only authorized storage paths may be written. Use migrations with rollback or forward recovery plans. Define backup restore tests before public launch.

## Evolution gates
G2 adds typed graph edges, evidence and bounded semantic retrieval after lexical evaluation. G3 adds institutional tenancy and collaborative publishing after permission tests. G4 introduces federation, replication and volunteer compute only after protocol, trust and abuse tests. Extract a service only when measured scaling, isolation or ownership needs justify it. Record migration and compatibility strategy.

## Acceptance
Prove one real source flows through remote job, admission, catalogue, search and reader/link. Restart workers mid-job and verify no duplicate publication. Rebuild search from canonical records. Test denied artifact access, external source outage and migration on representative data. Record architecture ADRs, actual commands and results.
