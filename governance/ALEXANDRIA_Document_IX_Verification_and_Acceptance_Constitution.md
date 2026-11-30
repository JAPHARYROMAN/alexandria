# ALEXANDRIA — Document IX: Verification and Acceptance Constitution

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-110; all Document III acceptance gates. Founder approval and field validation required for material decisions.

## Evidence hierarchy
A build proves compilation only. Unit tests prove bounded logic; integration tests prove contracts; end-to-end tests prove journeys; live field tests prove actual external behavior at a stated time. Production readiness additionally requires security, operations and recovery. Record fixture provenance, commit, environment, command, exit code, observed output and reviewer. Redact secrets.

## Mandatory test matrix
| Area | Positive | Negative / recovery |
|---|---|---|
| Discovery | Real approved source batch, cursor and persistence | 429, timeout, malformed record, restart |
| Identity | Same work consolidated, editions retained | False merge, reversal |
| Rights | Authorized artifact opens | Unknown or revoked rights denied |
| Search | Known work retrieved, source label accurate | External outage, zero results, stale index |
| Reader | Real supported file and citation | Corrupt file, unsupported format |
| AI | Citation resolves to retrieved source | Insufficient evidence, fabricated citation rejected |
| Compute | Remote job completes with receipt | Lease expiry, duplicate completion, quota exhaustion |
| Accessibility | Keyboard and assistive technology journey | Focus trap, contrast, missing label |
| Recovery | Restore catalogue and authorized objects | Missing object, checksum mismatch |

## Proposed measurable initial gates
For deterministic fixtures require all mandatory cases pass, zero unauthorized access successes, zero known fabricated production records, zero unresolved critical security findings and no duplicate source/external-ID rows. For live pilot record attempted/succeeded/failed counts and denominators. Establish latency, throughput, search recall and resource budgets before the benchmark using actual environment; do not retroactively lower thresholds. Suggested search evaluation: labeled multilingual queries, recall@10, nDCG@10, source coverage and latency percentiles; report dataset and limitations.

## Independent acceptance
Reviewer checks requirements, tests, actual runtime and evidence. Severity: critical (security/data loss/fabrication), high (mandatory capability fails), medium (material limitation), low (minor defect). Critical/high mandatory failures block release. Waivers require founder authorization, scope and expiry; no waiver permits misrepresentation. Record maturity L0–L7 from Document II and unverified checks explicitly.
