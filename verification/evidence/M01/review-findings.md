# M01 independent review: findings and disposition

- **Review:** read-only auditor review of M01 code at `ef846d7` (Doc VII protocol), 2026-11-30.
- **Reviewer:** an independent agent session (same model family, separate context, no write access). This is not a human review; Doc II Art. 49 disclosure.
- **Baseline it observed:** 66 pass, 0 fail, 1 skipped. Lint failed on an untracked tools file, since fixed.
- **Method:** the reviewer reproduced every finding with scripts against fresh PGlite and the real migrations. The Chief Engineering Agent then confirmed each finding by reading the code before fixing it.
- **Fix commit:** `055a851`. Schema changes are in `db/migrations/0002_m01_review_fixes.sql`; 0001 is unchanged.
- **Mutation evidence:** in `mutation-checks.txt`. Every fix below with a mutation entry was proven to fail its test when reverted.

## High

| ID | Finding | Fix | Regression test |
|---|---|---|---|
| H1 | Merging two works that share a work-scoped identifier violated `identifier_assignment_uq`, so the documented "conflict → review" case was impossible to merge. | Identifiers the survivor already carries stay on the merged row and resolve through `merged_into`. | `identity-resolution.test.ts`: "shared work identifiers and authors" |
| H2 | Merging dropped a work-level rights denial on the merged work: a takedown on B no longer applied after A←B. | `mergeWorks` refuses while the merged work has an active denial; a reviewer must re-decide or revoke it first. | "a merge that would drop an active rights denial is refused" |
| H3 | A source policy narrowed after enqueue did not stop jobs that were already queued; the gate ran only at enqueue. | `claim` re-checks source status and permitted operation, and fails non-conforming jobs with `policy_denied`. | `source-registry.test.ts`: "narrowing a policy stops work queued before the change" |

## Medium

| ID | Finding | Fix | Regression test |
|---|---|---|---|
| M1 | The lease was identified by worker id, so a stale attempt from the same worker could complete a later lease. `complete` also ignored expiry. | Each claim gets a fencing token (`<worker>#<uuid>`), and heartbeat/complete/fail require it. `complete` also requires an unexpired lease. | `jobs.test.ts`: "same worker id, stale attempt…", "an expired but not yet reclaimed lease…" |
| M2 | `enqueue` had no actor and no policy gate. | `enqueue` requires `job.enqueue` and refuses source queues and source ids. `insertJob` is the internal path, and claim-time gating covers bypasses. | "enqueue requires job.enqueue…", "a job inserted around the enqueue gate…" |
| M3 | The source-policy fallback ignored the record's state and record-level denials. | Withdrawn, restricted and quarantined records, and records with an active denial of the action, confer nothing. | `rights.test.ts`: "source-policy fallback ignores…" |
| M4 | With no jurisdiction given, country denials were ignored. | Deny wins: with no jurisdiction, every country's denial applies and only global grants count. A founder ruling is requested: C-14. | "no jurisdiction given…" |
| M5 | A non-LIFO split lost the survivor's authors and domains. | Splits must be last-in-first-out per survivor, ordered by `work_merge.seq` (0002). | "splits are last-in-first-out per survivor" |
| M6 | `proposeMergeCandidate` had no authorization and wrote no audit row (contradicting M01-T09), and there was no reject path. | Proposing needs `catalogue.contribute` and is audited. `rejectMergeCandidate` was added, needs `identity.review_candidate`, and is audited. | "candidates: proposals are authorized and audited…" |
| M7 | `candidateId` was not validated, and a split did not reopen the candidate. | The pair and its open status are validated; the candidate id is stored in the manifest; a split reopens it. | same test |
| M8 | Identifiers of a withdrawn work still auto-matched. | Only active survivors match or are proposed. | "identifiers of a withdrawn work never match" |
| M9 | One failing outbox event blocked a consumer forever. | Failures are counted in `consumer_failure` (0002). After `maxAttempts` the event gets a dead-letter receipt and delivery continues; before that, order is kept. | `audit-outbox.test.ts`: "a poison event is dead-lettered…" |

**M9, second part: not fixed.** Possible out-of-order `seq` under concurrent publishers is UNVERIFIED. PGlite is single-connection, so the case cannot be tested; it is recorded under B-01.

## Low

| ID | Finding | Fix | Regression test |
|---|---|---|---|
| L1 | Dates gained precision: `1910-12` was read as December 1910, `1914-18` was rejected, trailing zeros in deep time were treated as significant, and `1850s` did not round-trip. | `1910-12` gives 1910–1912, the interval covering both readings. `1914-18` is accepted as an abbreviated range. Month names are parsed. Trailing zeros are not significant. Decades, centuries and millennia format back to themselves. | `historical-date.test.ts`: new cases; the property test now generates all precisions |
| L2 | A point-in-time evaluation used the current revocation state. | A decision is active at `at` unless it was revoked before `at`. | `rights.test.ts`: "point-in-time evaluation honours revocation time" |
| L3 | The session secret was checked for length only. | It must also contain at least 16 distinct byte values. | `authz.test.ts`: weak-secret assertions |
| L4 | The identifier target column was built from caller input. | The column is whitelisted. | `schema.test.ts`: "attachIdentifier refuses an unknown target column" |
| L5 | `hdate_valid` did not check key components or precision/interval agreement. | `hdate_key_valid` was added and `hdate_valid` replaced (0002). | `schema.test.ts`: "historical-date check…" |

## Tests that claimed more than they proved

| Point | Disposition |
|---|---|
| The merge/split snapshot omitted candidates, rights, `edition_agent` and assessments. | The snapshot now includes them. New cases cover shared identifiers, shared authors and LIFO. |
| "0 false merges" in the dedup benchmark was trivial, since `resolveWork` never merges. | Kept, but now described honestly in the tasks/ledger: a small synthetic fixture, with 3 exact cases and 9 resolution cases. It is not a measure of real-world precision. |
| The rights matrix's `expired` column did not test expiry. | The column was removed; `expired` now evaluates a grant after its real expiry. |
| The disabled-source "searchability" test only counted rows, while the rights test asserted the opposite of the M01-T11 acceptance. | Ruled per the registered M01-T11 acceptance: a source that was approved and later disabled keeps its records searchable for metadata actions, while acquisition stays denied. Both tests now assert this. Founder visibility: C-15. |
| M01-T09 said audit rows were "asserted in their tests" for T06, but rights tests had no audit assertion. | Added: decide plus revoke write exactly one audit row each; rolled-back and refused attempts write none. |
