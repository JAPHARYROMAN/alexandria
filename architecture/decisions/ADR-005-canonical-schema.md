# ADR-005 — Canonical schema (migration 0001)

Status: **ACCEPTED within delegated authority.** It is an ordinary reversible decision inside the scope approved for M01 (Doc II Art. 67). It is listed for founder visibility in the M01 handover.
Date: 2026-11-30 · Milestone: M01 (T03, T04, T05, T06, T07, T08, T09, T10, T11) · Conflict ruling: C-08 (union)

## Decision
The physical DDL is `db/migrations/0001_canonical_catalogue.sql`. Its key choices:

1. **Identity**
   - Every row uses an opaque UUID.
   - External identifiers live in `identifier` as typed aliases, never as keys.
   - Each identifier type has a scope: `work`, `edition`, `agent` or `any`.
   - A trigger enforces scope; for example, an ISBN can only attach to an edition.
   - Values are validated and normalised in code before storage; ISBN, ORCID and similar checksums are checked.
2. **Work, edition and artifact are distinct.**
   - An artifact holds the checksum, size, storage locator or external URL, and its derivation link.
   - A derivative must reference its original.
   - Stored bytes must carry `sha256` and size.
3. **Source observations**
   - `source_record` has a unique `(source_id, external_id)`.
   - It carries `raw_sha256` and the connector version.
   - It holds the AX-041 workflow state, kept separate from rights and from epistemic assessment.
4. **Rights**
   - `rights_decision` targets exactly one object.
   - Actions follow Doc XI's six actions.
   - Each decision records jurisdiction, expiry and revocation.
   - Rights never inherit across work, edition and artifact.
5. **Independent assessments**
   - `work_assessment` holds worthiness, credibility, authenticity, historical significance and preservation priority.
   - `epistemic_status` uses Doc I's 12 labels. "Forgotten" and "lost" are marked as *availability*, not truth.
6. **Historical dates**
   - Stored as `(earliest, latest, precision, circa, text)`.
   - `earliest`/`latest` are bigint keys: astronomical year × 10000 + month × 100 + day. This supports BCE and deep time.
   - A shared check function, `hdate_valid`, enforces the group.
7. **Merges**
   - Merges are reversible. `work_merge.manifest` lists every moved row id.
   - The merged work's row survives with `lifecycle = merged`, so old IDs keep resolving.
8. **Operational tables**
   - Audit: append-only, enforced by triggers for UPDATE, DELETE and TRUNCATE.
   - Durable jobs plus `queue_control`, which holds the pause and kill switch.
   - Transactional outbox plus consumer receipts.
9. **Sources**
   - A source cannot reach `approved` without these, all enforced by a CHECK:
     - a reviewer, a review date and policy URLs;
     - allowed hosts and a rate limit;
     - the approving principal.

## Deferred (not decided here)
- **Claims, evidence, concepts and relationships (graph):** M08.
- **Collections, annotations and personal library:** M06.
- **Moderation events:** M04/M10.
- **Search documents:** M03 (derived tables).
- **Authentication method:** no password, OAuth or e-mail-link flow is chosen.
  - M01 provides only authorization and signed session tokens that fail closed.
  - The login method is decided when accounts are first needed (M04 contribution), and needs its own ADR.

## Known limitations
- **Merges and rights:** `rights_decision` rows on a merged work stay on that work. They do not transfer to the survivor, consistent with "rights never inherit".
  - A reviewer must re-decide rights on the survivor if needed.
- **Edition-scoped rows on merge:** an edition moves with its id, so its identifiers and source records move implicitly.
- **Concurrency:** verified on real PostgreSQL 19.0 and 16.16 (M01-T12, `f4c8add`). Four independent sessions contending for 1,000 jobs gave 0 double-claims and 0 lost jobs.
- **Outbox order:** `seq` is assigned at insert, so delivery order follows commit visibility. A late-committing event is delivered late, never lost (`outbox.pg.test.ts`).

## Verification
- `npm test`: the M01 suites (see `verification/test-matrix.yaml`).
- Mutation checks are recorded in `verification/evidence/M01/mutation-checks.txt`.

## Rollback
Forward-only: write a new migration. 0001 has no production data yet.
