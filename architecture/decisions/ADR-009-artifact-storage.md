# ADR-009 — Artifact storage: content-addressed originals, two adapters, fixity on every read (M04-T02)

Status: **ACCEPTED within delegated authority.** The storage approach and the S3-compatible test server were founder decisions at M04 start (2026-12-02). The design inside them is the CEA's, listed for founder visibility in the M04 handover.
Date: 2026-12-02 · Milestone: M04 (T02) · Requirements: AX-025.02, AX-030.02, AX-031.01 · Builds on: ADR-002 (object storage row), ADR-005 (forward-only migrations)

## Context
- M04 stores artifact bytes for the first time (Project Gutenberg texts, staff contributions).
- Founder decision: a filesystem adapter, plus the same interface validated against a local S3-compatible server in Docker. No cloud account until M05.
- MinIO was the planned test server. Its images could not be pulled: Docker Hub refused, and the quay.io repository has no tags. The founder chose **Versity S3 Gateway** v1.11.0 (Apache-2.0) instead. It is pinned by digest `sha256:8319a530…43c5` in `docker-compose.test.yml` and in CI.
- Requirements:
  - AX-025.02: each stored artifact carries its id, media type, size, hash, source, acquisition date, rights record, storage location and lifecycle status.
  - AX-030.02: derivatives record the process version and the hash of their input.
  - AX-031.01: corruption is detected, never served, and repaired from a good copy.

## Options considered
1. **S3 client.** AWS SDK v3 or own SigV4 signing.
   - Own signing was chosen: about 80 lines with `node:crypto` and `fetch`, and no new dependency tree.
   - Path-style requests go to one configured endpoint. The client never follows redirects and has a per-request timeout.
   - The signing is proven by the server itself: wrong credentials get HTTP 403, and every contract case passes.
2. **Object keys.** Per-artifact ids or content addresses.
   - Content addresses were chosen: `sha256/aa/bb/<hash>`.
   - A key can only ever hold one set of bytes, so a replica can be checked and rewritten without consulting the database.
3. **Fixity timing.** Scan only, or every read as well.
   - Every read was chosen, plus the scan. A reader can never be handed bytes whose hash differs from the record.

## Decision
1. **One `ObjectStore` interface** (`packages/core/src/storage/object-store.ts`): put, get, head, list and delete of whole objects.
   - Both adapters pass one contract suite (`test/storage/object-store-contract.ts`, 10 cases):
     - `FsObjectStore`: a temporary file, then an exclusive `link()` (or `rename`).
     - `S3ObjectStore`: SigV4.
   - Keys are lowercase ASCII with no `..`, `//`, leading or trailing slash, and at most 512 characters. They are refused before any request.
   - Objects are 1 byte to 64 MiB.
2. **Bytes are checked on the way in.**
   - The filesystem adapter hashes them before writing.
   - The S3 adapter sends the SHA-256 as the signed payload hash and as `x-amz-checksum-sha256`; the server refuses bytes that do not match.
3. **Originals are never replaced by other bytes.**
   - Writes of originals are conditional (`ifAbsent`: exclusive link on the filesystem, `If-None-Match: *` on S3).
   - When other bytes already sit under an original's key, they are by definition a damaged object. They are replaced with the right bytes, and the write is recorded with that detail.
4. **`storeOriginal` needs two things:**
   - the permission `artifact.store` (admin; staff uploads come in M04-T06);
   - a granted `acquire` decision for the edition or work (`evaluateRights`, default deny, deny wins).

   Then:
   - The bytes are written to every configured store and each copy is read back and checked.
   - One transaction records the artifact (the full AX-025.02 record, the rights evaluation in `acquisition_rights`), one `artifact_copy` row per store, the write checks in `fixity_event`, an audit event and a `work.changed` event.
   - Storing the same bytes again for the same owner returns the existing artifact. A unique index makes this hold under concurrency.
5. **Reads (`readArtifact`)** try copies in store order until one hashes to the record.
   - A missing, different or unreachable copy is recorded.
   - Missing and different copies are marked and rewritten from the good bytes.
   - When no copy is good, nothing is returned. The artifact becomes `damaged` (some copy had other bytes) or `missing` (all copies gone).
   - An unreachable store is not evidence about the bytes: status never changes because of it, and the error says `unreachable`.
   - A `withdrawn` artifact is never served.
6. **The scan (`verifyArtifacts`, permission `artifact.verify`)** checks every copy of up to `limit` artifacts, oldest-checked first, records every check and repairs what it can. It leaves withdrawn artifacts alone.
7. **The database enforces the record.**
   - `artifact_stored_record_check`: stored bytes need an acquisition method, date and rights record.
   - `artifact_derivative_manifest_check`: a stored derivative needs a processor version, input hash and rights basis (AX-030.02; derivatives are made in M04-T03).
   - `fixity_event` is append-only (trigger), and its outcome must agree with the hashes (check constraint).

## Consequences and known limits
- **Bytes are written before the database transaction.** If the transaction fails, an unreferenced object stays in the store. It is content-addressed, so it is harmless and can be found by listing the store. No cleanup job exists yet.
- **A good read is not logged.** This keeps the read path to a single query when every copy is healthy. Failures and scan checks are always logged.
- **Whole objects in memory.** Up to 64 MiB per object; enough for G1 texts and EPUBs. Streaming waits until a source needs more.
- **One region and bucket per S3 store, credentials from configuration.** Production credentials and a second physical location come with the M05 cloud decision.
- **The test server is not S3 itself.** Versity S3 Gateway implements the S3 API used here (conditional put, checksums, ListObjectsV2, SigV4). Behaviour on a production provider is checked again when M05 chooses one.

## Verification (2026-12-02, Windows 11, Node 26.13.1)
- Contract suite: 10/10 on the filesystem and 10/10 on Versity S3 Gateway, plus wrong credentials (403, no secret in the error), configuration validation and an unreachable endpoint.
- Artifact tests: 11 cases × 2 store sets (two filesystem stores; filesystem primary plus S3 replica), plus the append-only log and the database record check. All pass on PGlite and on PostgreSQL 19.0.
- Mutation checks: `tools/m04/mutation-check-t02.mjs`, 25 mutants, all caught. Evidence is in `verification/evidence/M04/`.
- CI runs the S3 tests in the PostgreSQL job (`docker run` of the pinned image). `ALEXANDRIA_TEST_S3` is required there, so they cannot silently skip.

## Rollback
- Migration 0012 is forward-only (ADR-005). A rollback would be a new migration dropping `artifact_copy`, `fixity_event` and the added columns, once no artifact is stored.
- The adapters have no callers outside `artifacts.ts`.

## Approver
- Founder: storage approach and test server (2026-12-02).
- CEA: the design above.
