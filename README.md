# ALEXANDRIA

Rights-aware universal knowledge library. Start with `AGENTS.md`. For current status, see `engineering/CURRENT_STATE.md`.

```sh
npm ci
npm run verify   # typecheck + lint + tests (PGlite; no database server needed)

# Real PostgreSQL (needs Docker):
npm run db:test:up
DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres npm run test:pg
npm run db:test:down
```

The note below is the governance package's original README, kept as delivered. Its statements ("all statuses unassessed", "no codebase") describe the package before M00 and are superseded by `engineering/`.

---

# Alexandria engineering framework

Documents I–III copied unchanged; IV–XII are new proposed baselines. 334 source paragraph entries extracted from 111 chapter groups, not atomic implementation tasks. All statuses unassessed. Start with AGENTS.md and M00. Mermaid diagrams require compatible Markdown rendering. No codebase or provider audit performed. Merge into existing repository carefully; do not overwrite existing agent instructions without review.
