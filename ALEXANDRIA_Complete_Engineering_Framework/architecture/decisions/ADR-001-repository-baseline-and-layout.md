# ADR-001 — Repository baseline and layout

Status: **ACCEPTED (baseline part, reversible) / PROPOSED (layout part, awaiting founder approval)**
Date: 2026-11-30 · Milestone: M00 · Requirements: AX-089, AX-099; Doc II Art. 10, 51; Doc VII

## Context
- On 2026-11-30, `C:\projects\Actual Projects\Alexandria` held only the governance package, `ALEXANDRIA_Complete_Engineering_Framework/` (34 files).
  - It was not under version control.
  - It contained no application code.
- Doc VIII M00 requires a baseline commit.
- Two earlier Alexandria prototypes exist elsewhere on the workstation, outside this folder (see `engineering/M00_AUDIT_REPORT.md` §3).
  - `C:\Users\user` is itself a git working tree belonging to an unrelated starter template, so neither prototype has its own repository.

## Decision
1. **Baseline (done):** I ran `git init -b main` at `Alexandria/` and committed the package unmodified as `90847ad678277667fa51eb073dc4e85d901902a3`.
   - The commit contains 34 files.
   - The governance package itself is not modified by the baseline commit.
2. **Prior prototypes:** not imported or copied, and left untouched.
   - They are reference material only (see M00 audit for why).
3. **Layout (proposed):** at M01-T01, promote the package contents to the repository root with `git mv`, which keeps history.
   - The result: `AGENTS.md`, `CLAUDE.md`, `.github/` and `governance/` sit at the root, beside the application directories `apps/`, `packages/`, `workers/` and `db/`.
   - Reason: agent tooling looks for `AGENTS.md`/`CLAUDE.md` at the repository root (conflict C-12).
4. **Line endings:** add `.gitattributes` with `* text=auto eol=lf`, so Windows `core.autocrlf` does not rewrite governance files.

## Alternatives
- Keep the package in its subfolder and add root pointer files. This works, but leaves two `AGENTS.md` files that can drift apart.
- Import a prototype as the starting point. Rejected: neither has a catalogue/rights model, a real integration or a passing test (M00 audit §3).

## Consequences
- Paths in the ledger and docs change once, at the move.
- Git history is preserved through the rename.

## Verification
- `git log --follow` on a moved governance file shows the baseline commit.
- The governance file checksums in `verification/evidence/M00/baseline-sha256.txt` still match after the move.

## Rollback
`git revert` of the move commit.

## Approver
Founder (layout). The baseline commit is reversible and was required by M00.
