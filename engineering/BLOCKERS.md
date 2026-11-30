# BLOCKERS

Record ID, affected requirement, evidence, owner and resolution condition.

| ID | Blocks | Evidence | Owner | Resolution condition |
|---|---|---|---|---|
| B-01 | **RESOLVED 2026-11-30**: the founder started Docker Desktop; `docker-compose.test.yml` runs pinned PostgreSQL 19.0, the full suite passes there (`clean-clone-f4c8add.txt`), and M01-T07 and T12 are verified. Previously blocked: M01-T07 (4 workers x 1,000 jobs contention acceptance), M01-T12 (all `@pg-real` tests, CI database job), outbox ordering under concurrent publishers; AX-044.03 and AX-099.02 cannot pass beyond L3 | No PostgreSQL server is installed. The Docker Desktop daemon is stopped (`verification/evidence/M00/environment.txt`). | Founder | Either option resolves it: (a) start Docker Desktop so a pinned `postgres` image can run locally; or (b) approve a free hosted development database (Neon or Supabase dev project), with its credentials supplied out-of-band. Independent M01 work proceeds on PGlite meanwhile. |
| B-02 | M00 exit ("approved scope"), and every M01+ task | Doc VIII M00 exit criterion; Doc VII (the founder approves scope and major architecture) | Founder | Approve, or amend, ADR-001 to ADR-004 and conflict rulings C-01 to C-06. **RESOLVED 2026-11-30**: founder "Approve, start M01" (recorded in `abf8d24`). |
| B-03 | M04 artifact source (ADR-004) | Project Gutenberg returned 503 "Temporarily Down for Maintenance" on 2026-11-30 (`field-probes.txt`) | CEA | Re-probe at the start of M04, then do the policy review. The alternative is an Internet Archive public-domain item. |
