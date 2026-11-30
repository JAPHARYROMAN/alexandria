# KNOWN_DEFECTS

Record severity, reproduction, affected scope and fix evidence.
D-01 to D-03 are in the governance package. D-04 records the M01 review defects, all fixed. No open application defects are known as of `ab7563f`. Multi-connection behaviour is now tested on real PostgreSQL (B-01 resolved). Outbox delivery order follows commit visibility, not seq: a documented semantic, not a defect.

| ID | Severity | Defect | Reproduction | Scope | Fix |
|---|---|---|---|---|---|
| D-01 | medium | Registry entries carry only generic, chapter-level acceptance text. It is not measurable, and they lack the `generation`/`dependencies` fields required by the Doc III ledger schema. | `requirements/registry.yaml` | Traceability | Partly mitigated: `requirements/milestone-map.yaml` adds generation and milestones, and the atomic tasks carry measurable criteria. Per-paragraph `atomic_children` are to be filled as tasks are created. |
| D-02 | low | Doc I `.md` links `media/image1–157.png`, but `governance/media/` does not exist. The images exist only in the `.docx`. | Open Doc I `.md` in a Markdown renderer | Documentation | Extract the images from the `.docx` (C-13). Pending founder OK, because it adds about 4 MB of binaries to the repository. |
| D-03 | low | `verification/test-matrix.yaml` held no tests. | file | Verification | **Fixed:** M00 evidence entries added; M01 application tests M01-V01 to V11 added. |
| D-04 | high (3), medium (9), low (5) | Independent M01 review findings H1–H3, M1–M9 and L1–L5. Examples: a merge was impossible when the works shared an identifier, and a merge dropped a rights denial. | Reviewer scripts; regression tests named in `verification/evidence/M01/review-findings.md` | `packages/core` | **Fixed** in `055a851` (migration 0002). Regression tests pass and 15/15 mutation checks were caught. |
