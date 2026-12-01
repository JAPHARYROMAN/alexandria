// M02-T02: the connector contract suite passes a correct connector and fails
// every deliberately broken one on the check that targets the defect.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type Checkpoint,
  ConnectorError,
  draftViolations,
  pageToken,
  parseCheckpoint,
  serializeCheckpoint,
  toJobFailure,
} from "../../src/discovery/connector.ts";
import { CONTRACT_CHECKS, runConnectorContract } from "../../src/discovery/connector-contract.ts";
import { MUTANTS, type Mutant, referenceHarness } from "./fixtures/reference-connector.ts";

describe("connector contract suite (M02-T02)", () => {
  test("a correct connector passes every check", async () => {
    const report = await runConnectorContract(referenceHarness());
    const failed = report.results.filter((r) => !r.passed);
    assert.deepEqual(failed, [], JSON.stringify(failed, null, 2));
    assert.equal(report.passed, true);
    assert.deepEqual(
      report.results.map((r) => r.check),
      [...CONTRACT_CHECKS],
    );
  });

  test("every check is targeted by at least one mutant", () => {
    const targeted = new Set(Object.values(MUTANTS));
    assert.deepEqual(
      CONTRACT_CHECKS.filter((c) => !targeted.has(c)),
      [],
    );
  });

  for (const [mutant, check] of Object.entries(MUTANTS) as Array<[Mutant, string]>) {
    test(`mutant ${mutant} fails ${check}`, async () => {
      const report = await runConnectorContract(referenceHarness(mutant));
      const result = report.results.find((r) => r.check === check);
      assert.ok(result, `no result for ${check}`);
      assert.equal(result.passed, false, `${check} did not catch ${mutant}`);
      assert.equal(report.passed, false);
    });
  }
});

describe("checkpoints keep page tokens and incremental markers apart (AX-038.02)", () => {
  const cp: Checkpoint = {
    connectorVersion: "1.0.0",
    page: pageToken("abc"),
    since: "2026-12-01T00:00:00Z",
    emitted: 3,
  };

  test("round-trips through its stored form", () => {
    assert.deepEqual(parseCheckpoint(serializeCheckpoint(cp), "1.0.0"), cp);
  });

  test("refuses another connector version, corrupt JSON, and mixed-up fields", () => {
    const bad = (text: string, version = "1.0.0") =>
      assert.throws(
        () => parseCheckpoint(text, version),
        (e: unknown) => e instanceof ConnectorError && e.errorClass === "checkpoint" && !e.retryable,
      );
    bad(serializeCheckpoint(cp), "2.0.0");
    bad("{not json");
    bad("[]");
    bad(JSON.stringify({ ...cp, since: "abc" })); // a page token where a date belongs
    bad(JSON.stringify({ ...cp, since: "2026-12-01" })); // a date, not an instant
    bad(JSON.stringify({ ...cp, page: 3 }));
    bad(JSON.stringify({ ...cp, page: "" }));
    bad(JSON.stringify({ ...cp, emitted: -1 }));
    bad(JSON.stringify({ ...cp, emitted: 1.5 }));
  });
});

describe("connector failures map onto job failures", () => {
  test("transient and rate-limited retry; the rest do not", () => {
    assert.deepEqual(toJobFailure(new ConnectorError("transient", "503")), {
      errorClass: "connector.transient",
      message: "503",
      retryable: true,
    });
    assert.equal(toJobFailure(new ConnectorError("rate_limited", "429", 5)).retryable, true);
    for (const c of ["unexpected_status", "policy", "checkpoint"] as const)
      assert.equal(toJobFailure(new ConnectorError(c, "x")).retryable, false);
    assert.deepEqual(toJobFailure(new TypeError("boom")), {
      errorClass: "connector.contract_violation",
      message: "TypeError: boom",
      retryable: false,
    });
  });
});

describe("draft structural checks", () => {
  test("flag empty strings, misplaced, unnormalised and duplicate identifiers", () => {
    const v = draftViolations({
      kind: "work",
      title: " ",
      subtitle: null,
      originalLanguage: "",
      created: null,
      creators: [],
      identifiers: [
        { type: "isbn13", value: "9780306406157" },
        { type: "wikidata", value: " Q42" },
        { type: "wikidata", value: "q7" },
        { type: "olid_work", value: "OL1W" },
        { type: "olid_work", value: "OL1W" },
      ],
      subjects: [],
    });
    assert.ok(v.some((x) => x.startsWith("title is an empty string")));
    assert.ok(v.some((x) => x.startsWith("originalLanguage is an empty string")));
    assert.ok(v.some((x) => x.includes("isbn13 belongs on edition")));
    assert.ok(v.some((x) => x.includes(" Q42") && x.includes("not normalised")));
    assert.ok(v.some((x) => x.startsWith('invalid wikidata "q7"')));
    assert.ok(v.some((x) => x.includes("duplicate identifier olid_work:OL1W")));
  });
});
