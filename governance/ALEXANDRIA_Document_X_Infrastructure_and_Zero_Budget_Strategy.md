# ALEXANDRIA — Document X: Infrastructure and Zero-Budget Operations Strategy

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-040, AX-092–099, AX-105. Founder approval and field validation required for material decisions.

## Operating modes
Zero-budget is a hard spending constraint, not unlimited capacity. Hybrid paid mode requires approval. Decentralized mode requires verified independent participants. CPU-first; GPUs optional for justified workloads. Founder PC is a control client, not required production compute.

## Candidate provider matrix
| Role | Candidate | Validation before use |
|---|---|---|
| Web delivery | Cloudflare Pages or Vercel | Eligibility, bandwidth, runtime and terms |
| Lightweight tasks | Cloudflare Workers | CPU, requests, subrequests, scheduling |
| Database | Supabase or Neon | Storage, connections, backup and inactivity |
| Durable workers | Eligible cloud VM | Availability, persistence, network and cost |
| Open web data | Common Crawl | Dataset access, processing cost, rights |
| Experiments | Colab, Kaggle, Hugging Face | Usage policy; not guaranteed production compute |
| CI | GitHub Actions | Permitted project workflows and quotas |

No current quotas are certified here. Verify official terms, plan eligibility and region before deployment. Never rotate accounts or evade limits. Prefer structured APIs and bulk metadata over crawling every page. Federate when local duplication is unnecessary.

## Control plane
Persist job state queued/leased/running/succeeded/failed/paused/dead-letter. Lease with expiry, heartbeat, bounded attempts and idempotent result commit. Record worker identity, input hash, output hash, elapsed time, bytes and provider usage. Reserve quota before dispatch; fail closed if spending or quota cannot be established. Pause before exhaustion; resume after confirmed reset. No automatic paid fallback.

## Capacity model
Daily unique records = successful normalized records minus duplicates. Raw metadata bytes = unique records × measured average bytes; add measured indexes, replicas and backups. Full text and media budget separately. Network requests depend on page size, retries and pagination. Benchmark small batches before scaling. Report cost per successful unique record, not theoretical request quota.

## Operations
Separate secrets and environments; deploy immutable versioned builds, health checks and migration steps. Monitor queue age, failure rates, source limits, storage and actual spending. Maintain encrypted backups where appropriate and test restore. Define RPO/RTO with founder before launch. Volunteer nodes require opt-in, sandbox, signed tasks, resource limits and independent result verification; no arbitrary third-party crawling by default.
