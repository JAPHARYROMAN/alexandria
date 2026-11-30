# KNOWN_DEFECTS

Record severity, reproduction, affected scope and fix evidence.
No application defects exist yet, because there is no application code. The defects below are in the governance package.

| ID | Severity | Defect | Reproduction | Scope | Fix |
|---|---|---|---|---|---|
| D-01 | medium | Registry entries carry only generic, chapter-level acceptance text. It is not measurable, and they lack the `generation`/`dependencies` fields required by the Doc III ledger schema. | `requirements/registry.yaml` | Traceability | Partly mitigated: `requirements/milestone-map.yaml` adds generation and milestones, and the atomic tasks carry measurable criteria. Per-paragraph `atomic_children` are to be filled as tasks are created. |
| D-02 | low | Doc I `.md` links `media/image1–157.png`, but `governance/media/` does not exist. The images exist only in the `.docx`. | Open Doc I `.md` in a Markdown renderer | Documentation | Extract the images from the `.docx` (C-13). Pending founder OK, because it adds about 4 MB of binaries to the repository. |
| D-03 | low | `verification/test-matrix.yaml` held no tests. | file | Verification | M00 evidence entries added. Application tests start at M01. |
