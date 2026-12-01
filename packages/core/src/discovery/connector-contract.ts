// M02-T02 reusable connector contract suite (AX-038.02, AX-038.03).
//
// runConnectorContract() exercises any Connector through a FixtureTransport and
// returns one result per check; it has no test-framework dependency, so the same
// suite backs unit tests, connector certification before activation, and
// regression checks when a source changes its schema.
//
// A connector plugs in through a ContractHarness: source-specific fixture
// builders (what a complete, sparse, deleted or malformed record looks like at
// that source). The assertions themselves are source-independent.
import { isDeepStrictEqual } from "node:util";
import {
  type Checkpoint,
  type Connector,
  ConnectorError,
  type ConnectorErrorClass,
  capabilityViolations,
  draftViolations,
  type FetchResult,
  type MapResult,
  parseCheckpoint,
  type RecordRef,
  type SourcePayload,
  serializeCheckpoint,
  sha256Hex,
} from "./connector.ts";
import { FixtureTransport } from "./fixture-transport.ts";

export interface ContractHarness<Scope> {
  /** Connector under test, wired to the given transport. */
  connect(transport: FixtureTransport): Connector<Scope>;
  /** Listing scope used for the pagination checks. */
  scope: Scope;
  /** Page size the connector uses for `scope`. */
  pageSize: number;
  /** Installs a listing of `total` records; returns the refs in listing order. */
  seedListing(t: FixtureTransport, total: number): RecordRef[];
  /** Installs one complete, valid record (optionally with an extra unknown top-level field). */
  seedRecord(t: FixtureTransport, extraField?: { name: string; value: unknown }): RecordRef;
  /**
   * Installs the same record with every optional field omitted. `omitted` lists each
   * omitted source field and the draft path that must then be null or empty.
   */
  seedSparseRecord(t: FixtureTransport): {
    ref: RecordRef;
    omitted: Array<{ field: string; draftPath: string }>;
  };
  /** Ways this source signals deletion (HTTP status, tombstone body, redirect...). */
  deletedForms: readonly string[];
  seedDeleted(t: FixtureTransport, form: string): { ref: RecordRef; redirectTo: RecordRef | null };
  /** Malformed payload shapes to try (bad JSON, wrong types...). */
  malformedForms: readonly string[];
  seedMalformed(t: FixtureTransport, form: string): RecordRef;
  /** Installs whatever health() probes, in a healthy state. */
  seedHealthy(t: FixtureTransport): void;
}

export const CONTRACT_CHECKS = [
  "capabilities",
  "fetch_identity",
  "map_pure",
  "draft_wellformed",
  "schema_drift",
  "missing_fields",
  "deleted_record",
  "pagination_boundary",
  "checkpoint_resume",
  "malformed_payload",
  "error_classes",
  "health",
] as const;
export type ContractCheck = (typeof CONTRACT_CHECKS)[number];

export interface CheckResult {
  check: ContractCheck;
  passed: boolean;
  failures: string[];
}

export interface ContractReport {
  sourceId: string;
  connectorVersion: string;
  passed: boolean;
  results: CheckResult[];
}

/** Probe field name for schema-drift checks; no real source uses it. */
export const DRIFT_PROBE = "__alexandria_contract_probe";
const DRIFT_VALUE = { nested: [1, "two", null, { deep: true }] };

class Failures {
  readonly list: string[] = [];
  expect(ok: boolean, message: string): void {
    if (!ok) this.list.push(message);
  }
}

function at(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function isEmpty(v: unknown): boolean {
  return v === null || (Array.isArray(v) && v.length === 0);
}

async function fetchOk(c: Connector<unknown>, ref: RecordRef, f: Failures): Promise<SourcePayload | null> {
  const r = await c.fetch(ref);
  if (r.status !== "ok") {
    f.expect(false, `fetch(${ref.externalId}) returned ${r.status}, expected ok`);
    return null;
  }
  return r.payload;
}

function mapped(r: MapResult, f: Failures, label: string): Extract<MapResult, { status: "mapped" }> | null {
  if (r.status !== "mapped") {
    f.expect(false, `${label}: map returned rejected (${r.reason}), expected mapped`);
    return null;
  }
  return r;
}

async function expectConnectorError(
  f: Failures,
  label: string,
  run: () => Promise<unknown>,
  errorClass: ConnectorErrorClass,
  extra?: (e: ConnectorError) => void,
): Promise<void> {
  try {
    await run();
    f.expect(false, `${label}: expected ConnectorError(${errorClass}), got a result`);
  } catch (e) {
    if (!(e instanceof ConnectorError)) {
      f.expect(false, `${label}: expected ConnectorError(${errorClass}), got ${(e as Error)?.name ?? e}`);
      return;
    }
    f.expect(e.errorClass === errorClass, `${label}: expected class ${errorClass}, got ${e.errorClass}`);
    extra?.(e);
  }
}

type Check<S> = (h: ContractHarness<S>, f: Failures) => Promise<void>;

function checks<S>(): Record<ContractCheck, Check<S>> {
  return {
    async capabilities(h, f) {
      const c = h.connect(new FixtureTransport());
      for (const v of capabilityViolations(c.capabilities)) f.expect(false, v);
      f.expect(
        c.capabilities.operations.retrieveContent === null || "retrieveContent" in c,
        "declares content retrieval but has no retrieveContent method",
      );
    },

    async fetch_identity(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      const ref = h.seedRecord(t);
      const p = await fetchOk(c, ref, f);
      if (!p) return;
      const served = t.served.at(-1);
      f.expect(
        isDeepStrictEqual(p.ref, ref),
        `payload ref ${JSON.stringify(p.ref)} differs from requested ${JSON.stringify(ref)}`,
      );
      if (served) {
        f.expect(p.rawSha256 === sha256Hex(served.body), "rawSha256 is not the sha256 of the bytes received");
        f.expect(p.byteLength === served.body.byteLength, "byteLength differs from the bytes received");
        f.expect(
          p.observedAt.getTime() === served.retrievedAt.getTime(),
          "observedAt is not the transport's retrieval time",
        );
        f.expect(p.fetchedFrom === served.url, "fetchedFrom is not the URL the bytes came from");
      }
      const again = await fetchOk(c, ref, f);
      f.expect(again?.rawSha256 === p.rawSha256, "fetching the same bytes twice gave different hashes");
    },

    async map_pure(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      const p = await fetchOk(c, h.seedRecord(t), f);
      if (!p) return;
      const calls = t.calls.length;
      const a = c.map(p);
      const b = c.map(p);
      f.expect(!(a instanceof Promise), "map must be synchronous");
      f.expect(t.calls.length === calls, `map made ${t.calls.length - calls} transport calls`);
      f.expect(isDeepStrictEqual(a, b), "map is not deterministic: two calls on the same payload differ");
    },

    async draft_wellformed(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      const ref = h.seedRecord(t);
      const p = await fetchOk(c, ref, f);
      if (!p) return;
      const m = mapped(c.map(p), f, "complete record");
      if (!m) return;
      f.expect(m.draft.kind === ref.kind, `draft kind ${m.draft.kind} differs from ref kind ${ref.kind}`);
      f.expect(c.capabilities.recordKinds.includes(m.draft.kind), `draft kind ${m.draft.kind} not declared`);
      f.expect(isDeepStrictEqual(m.ref, ref), "map result ref differs from payload ref");
      for (const v of draftViolations(m.draft)) f.expect(false, v);
      const missing = m.issues.filter((i) => i.code === "missing_field");
      f.expect(
        missing.length === 0,
        `complete record reported missing fields: ${missing.map((i) => i.field).join(", ")}`,
      );
    },

    async schema_drift(h, f) {
      const t1 = new FixtureTransport();
      const c1 = h.connect(t1);
      const p1 = await fetchOk(c1, h.seedRecord(t1), f);
      const t2 = new FixtureTransport();
      const c2 = h.connect(t2);
      const p2 = await fetchOk(c2, h.seedRecord(t2, { name: DRIFT_PROBE, value: DRIFT_VALUE }), f);
      if (!p1 || !p2) return;
      const m1 = mapped(c1.map(p1), f, "baseline");
      const m2 = mapped(c2.map(p2), f, "record with an unknown field");
      if (!m1 || !m2) return;
      f.expect(isDeepStrictEqual(m1.draft, m2.draft), "an unknown field changed the mapped draft");
      f.expect(isDeepStrictEqual(m1.issues, m2.issues), "an unknown field changed the mapping issues");
      f.expect(
        isDeepStrictEqual(m2.unmapped[DRIFT_PROBE], DRIFT_VALUE),
        "the unknown field was not kept verbatim in unmapped",
      );
      f.expect(!(DRIFT_PROBE in m1.unmapped), "baseline unmapped contains the probe field");
    },

    async missing_fields(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      const { ref, omitted } = h.seedSparseRecord(t);
      f.expect(omitted.length > 0, "harness omitted no fields; nothing to check");
      const p = await fetchOk(c, ref, f);
      if (!p) return;
      const m = mapped(c.map(p), f, "sparse record");
      if (!m) return;
      for (const v of draftViolations(m.draft)) f.expect(false, `sparse record: ${v}`);
      for (const { field, draftPath } of omitted) {
        f.expect(
          m.issues.some((i) => i.code === "missing_field" && i.field === field),
          `omitted field ${field} not reported as missing_field`,
        );
        const v = at(m.draft, draftPath);
        f.expect(
          isEmpty(v),
          `omitted field ${field}: draft.${draftPath} = ${JSON.stringify(v)}, expected null or empty (no fabrication)`,
        );
      }
    },

    async deleted_record(h, f) {
      f.expect(h.deletedForms.length > 0, "harness declares no deletion forms");
      for (const form of h.deletedForms) {
        const t = new FixtureTransport();
        const c = h.connect(t);
        const { ref, redirectTo } = h.seedDeleted(t, form);
        let r: FetchResult;
        try {
          r = await c.fetch(ref);
        } catch (e) {
          f.expect(false, `deleted (${form}): fetch threw ${(e as Error).message}`);
          continue;
        }
        f.expect(r.status === "deleted", `deleted (${form}): fetch returned ${r.status}`);
        if (r.status !== "deleted") continue;
        f.expect(isDeepStrictEqual(r.ref, ref), `deleted (${form}): ref differs from requested`);
        f.expect(
          isDeepStrictEqual(r.redirectTo, redirectTo),
          `deleted (${form}): redirectTo ${JSON.stringify(r.redirectTo)}, expected ${JSON.stringify(redirectTo)}`,
        );
        f.expect(r.reason.trim().length > 0, `deleted (${form}): no reason given`);
      }
    },

    async pagination_boundary(h, f) {
      const P = h.pageSize;
      f.expect(Number.isSafeInteger(P) && P > 0, `pageSize ${P} is not a positive integer`);
      const totals = [...new Set([0, 1, P - 1, P, P + 1, 2 * P, 2 * P + 1].filter((n) => n >= 0))];
      for (const total of totals) {
        const t = new FixtureTransport();
        const c = h.connect(t);
        const expected = h.seedListing(t, total);
        const got: RecordRef[] = [];
        let from: Checkpoint | null = null;
        let pages = 0;
        const maxPages = Math.ceil(total / P) + 2;
        for (;;) {
          const page = await c.list(h.scope, from);
          pages++;
          f.expect(
            page.refs.length <= P,
            `total ${total}: page ${pages} has ${page.refs.length} refs > pageSize ${P}`,
          );
          got.push(...page.refs);
          if (page.payloads !== undefined) {
            f.expect(
              page.payloads.length === page.refs.length,
              `total ${total}: page ${pages} carries ${page.payloads.length} payloads for ${page.refs.length} refs`,
            );
            for (const [i, p] of page.payloads.entries())
              f.expect(
                p === null || isDeepStrictEqual(p.ref, page.refs[i]),
                `total ${total}: page ${pages} payload ${i} is not for ref ${i}`,
              );
          }
          if (page.next)
            f.expect(
              page.next.emitted === got.length,
              `total ${total}: checkpoint emitted ${page.next.emitted}, but ${got.length} refs were emitted`,
            );
          if (!page.next) break;
          from = page.next;
          if (pages >= maxPages) {
            f.expect(false, `total ${total}: listing did not finish within ${maxPages} pages`);
            break;
          }
        }
        const ids = got.map((r) => r.externalId);
        f.expect(new Set(ids).size === ids.length, `total ${total}: duplicate refs in listing`);
        f.expect(
          isDeepStrictEqual(got, expected),
          `total ${total}: got ${ids.length} refs [${ids.slice(-3).join(",")}...], expected ${expected.length}`,
        );
      }
    },

    async checkpoint_resume(h, f) {
      const P = h.pageSize;
      const total = 2 * P + 1;
      const t = new FixtureTransport();
      const c = h.connect(t);
      const expected = h.seedListing(t, total);
      const checkpoints: Checkpoint[] = [];
      let from: Checkpoint | null = null;
      for (let i = 0; i < Math.ceil(total / P) + 2; i++) {
        const page = await c.list(h.scope, from);
        if (!page.next) break;
        checkpoints.push(page.next);
        from = page.next;
      }
      f.expect(
        checkpoints.length >= 2,
        `expected at least 2 intermediate checkpoints, got ${checkpoints.length}`,
      );
      const version = c.capabilities.connectorVersion;
      for (const cp of checkpoints) {
        let restored: Checkpoint;
        try {
          restored = parseCheckpoint(serializeCheckpoint(cp), version);
        } catch (e) {
          f.expect(false, `checkpoint does not round-trip: ${(e as Error).message}`);
          continue;
        }
        f.expect(isDeepStrictEqual(restored, cp), "checkpoint changed across serialize/parse");
        // A fresh connector instance: resumption must not depend on in-memory state.
        const c2 = h.connect(t);
        const rest: RecordRef[] = [];
        let next: Checkpoint | null = restored;
        for (let i = 0; next && i < Math.ceil(total / P) + 2; i++) {
          const page = await c2.list(h.scope, next);
          rest.push(...page.refs);
          next = page.next;
        }
        f.expect(
          isDeepStrictEqual(rest, expected.slice(cp.emitted)),
          `resume after ${cp.emitted}: got ${rest.length} refs, expected ${expected.length - cp.emitted}`,
        );
      }
      const first = checkpoints[0];
      if (first)
        await expectConnectorError(
          f,
          "checkpoint from another connector version",
          () => c.list(h.scope, { ...first, connectorVersion: "0.0.0-other" }),
          "checkpoint",
        );
    },

    async malformed_payload(h, f) {
      f.expect(h.malformedForms.length > 0, "harness declares no malformed forms");
      for (const form of h.malformedForms) {
        const t = new FixtureTransport();
        const c = h.connect(t);
        const ref = h.seedMalformed(t, form);
        try {
          const r = await c.fetch(ref);
          if (r.status === "malformed") {
            f.expect(/^[0-9a-f]{64}$/.test(r.rawSha256), `malformed (${form}): rawSha256 missing`);
            f.expect(r.detail.trim().length > 0, `malformed (${form}): no detail`);
            continue;
          }
          if (r.status === "deleted") {
            f.expect(false, `malformed (${form}): reported as deleted`);
            continue;
          }
          const m = c.map(r.payload);
          f.expect(
            m.status === "rejected" && m.reason === "malformed",
            `malformed (${form}): map returned ${m.status}${m.status === "rejected" ? ` (${m.reason})` : ""}, expected rejected (malformed)`,
          );
        } catch (e) {
          f.expect(false, `malformed (${form}): threw ${(e as Error)?.name}: ${(e as Error)?.message}`);
        }
      }
    },

    async error_classes(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      const ref = h.seedRecord(t);
      h.seedListing(t, 1);
      t.failNext({ status: 503, body: "unavailable" });
      await expectConnectorError(
        f,
        "fetch on 503",
        () => c.fetch(ref),
        "transient",
        (e) => f.expect(e.retryable, "503 must be retryable"),
      );
      t.failNext({ status: 429, body: "slow down", retryAfter: "7" });
      await expectConnectorError(
        f,
        "fetch on 429",
        () => c.fetch(ref),
        "rate_limited",
        (e) => {
          f.expect(e.retryable, "429 must be retryable");
          f.expect(e.retryAfterSeconds === 7, `Retry-After 7 read as ${e.retryAfterSeconds}`);
        },
      );
      t.failNext({ status: 403, body: "forbidden" });
      await expectConnectorError(
        f,
        "fetch on 403",
        () => c.fetch(ref),
        "unexpected_status",
        (e) => f.expect(!e.retryable, "403 must not be retried"),
      );
      t.failNext(new ConnectorError("policy", "host not allowed"));
      await expectConnectorError(f, "transport policy refusal", () => c.fetch(ref), "policy");
      t.failNext({ status: 500, body: "error" });
      await expectConnectorError(f, "list on 500", () => c.list(h.scope, null), "transient");
      // A network failure in the transport (no response at all) stays a retryable ConnectorError
      // (M02 review: a connector rethrowing it raw passed every earlier check).
      for (const [label, call] of [
        ["fetch on a network failure", () => c.fetch(ref)],
        ["list on a network failure", () => c.list(h.scope, null)],
      ] as const) {
        t.failNext(new ConnectorError("transient", "connection reset (contract probe)"));
        await expectConnectorError(f, label, call, "transient", (e) =>
          f.expect(e.retryable, `${label} must be retryable`),
        );
      }
      // The connector recovers after faults.
      f.expect((await c.fetch(ref)).status === "ok", "fetch did not recover after faults");
    },

    async health(h, f) {
      const t = new FixtureTransport();
      const c = h.connect(t);
      h.seedHealthy(t);
      const run = async (label: string) => {
        try {
          return await c.health();
        } catch (e) {
          f.expect(false, `health threw (${label}): ${(e as Error).message}`);
          return null;
        }
      };
      const ok = await run("healthy");
      f.expect(ok?.status === "ok", `healthy source reported ${ok?.status}: ${ok?.detail}`);
      t.failNext({ status: 503, body: "unavailable" });
      const bad = await run("503");
      f.expect(bad !== null && bad.status !== "ok", "503 reported as ok");
      // A 4xx probe is not healthy either (M02 review: "ok on 4xx" passed every earlier check).
      t.failNext({ status: 404, body: "not found" });
      const missing = await run("404");
      f.expect(missing !== null && missing.status !== "ok", "404 reported as ok");
      t.failNext(new ConnectorError("transient", "connection refused"));
      const down = await run("network failure");
      f.expect(down !== null && down.status !== "ok", "network failure reported as ok");
      for (const r of [ok, bad, missing, down])
        f.expect(r === null || r.detail.trim().length > 0, "health report without detail");
    },
  };
}

/** Runs every contract check; never throws (a crashing check is a failed check). */
export async function runConnectorContract<Scope>(harness: ContractHarness<Scope>): Promise<ContractReport> {
  const probe = harness.connect(new FixtureTransport());
  const all = checks<Scope>();
  const results: CheckResult[] = [];
  for (const check of CONTRACT_CHECKS) {
    const f = new Failures();
    try {
      await all[check](harness, f);
    } catch (e) {
      f.list.push(`check crashed: ${(e as Error)?.name}: ${(e as Error)?.message}`);
    }
    results.push({ check, passed: f.list.length === 0, failures: f.list });
  }
  return {
    sourceId: probe.capabilities.sourceId,
    connectorVersion: probe.capabilities.connectorVersion,
    passed: results.every((r) => r.passed),
    results,
  };
}
