// M01-T07 / M01-T12: multi-connection contention on REAL PostgreSQL.
// PGlite is single-connection, so it cannot prove concurrent SKIP LOCKED safety
// (ADR-003). This test reports SKIPPED — never PASS — until blocker B-01 is
// resolved and the PostgreSQL adapter lands (M01-T12).
import { test } from "node:test";

const reason = process.env.DATABASE_URL
  ? "B-01: DATABASE_URL is set but the PostgreSQL adapter is not implemented yet (M01-T12)"
  : "B-01: no real PostgreSQL configured (DATABASE_URL unset)";

test("4 concurrent workers × 1,000 jobs: 0 double-claims, 0 lost jobs [@pg-real]", {
  skip: reason,
}, () => {});
