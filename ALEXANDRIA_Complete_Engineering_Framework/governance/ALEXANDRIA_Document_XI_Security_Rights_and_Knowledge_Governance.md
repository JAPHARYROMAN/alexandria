# ALEXANDRIA — Document XI: Security, Rights and Knowledge Governance

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-006–008, AX-021–023, AX-100–105. Founder approval and field validation required for material decisions.

## Admission policy
Evaluate intellectual relevance separately from truth, authenticity, rights and safety. Preserve disputed or refuted works with context; do not endorse them. Treat source authenticity as distinct from claim validity. Automated classifications are reviewable and reversible.

| Action | Required basis |
|---|---|
| Discover | Permitted source access and collection policy |
| Index metadata | Permitted metadata use and privacy review |
| Acquire bytes | Explicit authorization or applicable legal basis |
| Preserve | Authorized retention and integrity policy |
| Redistribute | Verified distribution rights and access conditions |
| Transform | Permission for derivative use where required |

Unknown rights default to no acquisition/distribution; metadata only where permitted. Public accessibility is not a license. Respect source restrictions, rate limits, takedowns and cultural consent. Record basis, scope, evidence, reviewer and expiry. Revocation invalidates affected access and derivatives according to policy.

## Threat model
| Threat | Controls | Verification |
|---|---|---|
| SSRF via crawler | Egress allow policy, DNS/IP checks, redirect validation | Block private/metadata endpoints |
| Malicious files | Quarantine, size/type limits, isolated parser, malware checks | Corrupt and hostile fixtures |
| Broken authorization | Server-side object checks, least privilege | Cross-user and anonymous denial |
| Injection / XSS | Parameterized queries, sanitization, CSP | Adversarial inputs |
| Prompt injection | Treat retrieved text as data, isolate tools and secrets | Hostile document test |
| Abuse / spam | Rate limits, reporting, review, audit | Flood and duplicate tests |
| Supply chain | Locked dependencies, scanning, review | CI evidence |
| Volunteer tampering | Signed jobs, sandbox, verification | Invalid result rejection |

## Privacy and governance
Anonymous public browsing where feasible; private reading history and notes by default. Collect minimum necessary data, record consent, support export and deletion subject to lawful retention. Do not expose contributor identity without authorization. Indigenous and community-controlled knowledge may require consent beyond copyright. Provide reporting, notice, review, appeal and correction history. Restrict harmful or illegal distribution while preserving lawful contextual records where appropriate. No automatic ideological exclusion or equal credibility for unsupported claims.

## Operational response
Triage reports, restrict access when justified, preserve minimal audit evidence, notify responsible reviewers, resolve and document appeal. Incident response: contain, investigate, remediate, restore, review. Jurisdiction-specific legal policies and retention periods require qualified review before launch.
