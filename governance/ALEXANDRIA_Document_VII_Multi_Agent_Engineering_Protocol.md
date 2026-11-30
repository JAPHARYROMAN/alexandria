# ALEXANDRIA — Document VII: Multi-Agent Engineering Protocol

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-089, AX-099, AX-106–111; Document II. Founder approval and field validation required for material decisions.

## Authority and ownership
Founder approves scope, major architecture, budget and release. Orchestrator decomposes requirements and assigns work; architect maintains contracts; implementers own scoped changes; independent auditor reproduces acceptance; security reviewer evaluates relevant risks. No agent may self-authorize paid resources or irreversible production actions. Roles can be sequential when only one agent is available; disclose lack of independent review.

## Assignment contract
Every task records ID, parent requirement, exact scope, dependencies, allowed paths, owner, baseline commit, acceptance tests, resource budget, risk and handover. Agent reads Documents I–III and relevant IV–XII sections, inspects actual repository, records current state, then executes. Do not assume a prior agent's report is accurate.

## Concurrency and integration
Use isolated branches/worktrees where available. Reserve shared schema and contract changes with the orchestrator. Never overwrite uncommitted unrelated changes. Review migration order and API compatibility before merging. Require CI and independent review for protected branches where supported. Resolve conflicts semantically, rerun tests, record merge commit. Do not claim protection rules exist until configured and verified.

## Handover
Record commit, changed paths, requirement IDs, commands and exit codes, evidence locations, migrations, known defects, blockers, next steps and maturity. Never include secrets. Update ledger and task registry. A blocked agent continues independent authorized work; it does not substitute mock results.

## Auditor protocol
Inspect diff and runtime, trace requirements, search for hardcoded production results, disabled tests and hidden fallback paths. Reproduce positive and negative journeys using independent fixtures. Report severity, evidence, affected requirement and correction. Reject mandatory gate failures. Re-audit corrections; no rubber stamping.

## Escalation
Escalate contradictory requirements, major architecture changes, security/legal uncertainty, irreversible changes and expenditure. Ordinary reversible choices use ADRs when material. Timebox investigation, report precise external blockers and preserve progress.
