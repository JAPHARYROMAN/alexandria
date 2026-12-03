// M04-T03: the parser process is isolated and every way it can fail is a stated failure class.
// Fault-injection workers (fault-workers/) run under exactly the restrictions of the real parser
// (runParser's workerPath): one probes the network, files, processes and eval; the others hang,
// exhaust their heap, crash, lie about their input or flood their output.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type RunResult, runParser } from "../../src/processing/run-parser.ts";

const worker = (name: string) => fileURLToPath(new URL(`./fault-workers/${name}.ts`, import.meta.url));
const enc = (s: string) => new TextEncoder().encode(s);
const WINDOWS_REQUIRED = new Set(
  "HOMEDRIVE HOMEPATH LOGONSERVER PATH SYSTEMDRIVE SYSTEMROOT TEMP USERDOMAIN USERNAME USERPROFILE WINDIR".split(
    " ",
  ),
);
const failed = (r: RunResult) => r as Extract<RunResult, { status: "failed" }>;

test("the parser process cannot reach the network, read or write other files, start processes or evaluate strings", async () => {
  let connections = 0;
  const server = createServer((s) => {
    connections++;
    s.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as { port: number }).port;
    process.env.ALEXANDRIA_SECRET_PROBE = "must-not-reach-the-parser";
    const r = await runParser(enc("probe"), String(port), { workerPath: worker("probe") });
    delete process.env.ALEXANDRIA_SECRET_PROBE;
    assert.equal(r.status, "quarantined", JSON.stringify(r));
    const { env, ...results } = JSON.parse((r as Extract<RunResult, { status: "quarantined" }>).detail);
    // The environment is empty; on Windows libuv always adds these system variables to a child.
    for (const name of env ? env.split(",") : [])
      assert.ok(WINDOWS_REQUIRED.has(name), `${name} reached the parser`);
    if (process.platform !== "win32") assert.equal(env, "");
    assert.deepEqual(results, {
      fetch: "ERR_ACCESS_DENIED",
      socket: "ERR_ACCESS_DENIED",
      dns: "ERR_ACCESS_DENIED",
      readOutside: "ERR_ACCESS_DENIED",
      write: "ERR_ACCESS_DENIED",
      spawn: "ERR_ACCESS_DENIED",
      worker: "ERR_ACCESS_DENIED",
      eval: "EvalError",
    });
    assert.equal(connections, 0, "the server saw no connection");
    assert.equal(
      existsSync(fileURLToPath(new URL("./fault-workers/written-by-probe.txt", import.meta.url))),
      false,
    );
  } finally {
    server.close();
  }
});

test("a parser that never finishes is killed at the deadline: parse_timeout", {
  timeout: 30_000,
}, async () => {
  const started = Date.now();
  const r = await runParser(enc("x"), "text/plain", { workerPath: worker("hang"), timeoutMs: 1500 });
  assert.equal(r.status, "failed");
  assert.equal(failed(r).errorClass, "parse_timeout");
  assert.match(failed(r).detail, /within 1500 ms/);
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
});

test("the real parser is also killed at its deadline", async () => {
  const r = await runParser(enc("<p>x</p>"), "text/html", { timeoutMs: 1 });
  assert.equal(failed(r).errorClass, "parse_timeout");
});

test("a parser that exhausts its heap: parse_memory", async () => {
  const r = await runParser(enc("x"), "text/plain", {
    workerPath: worker("oom"),
    memoryMb: 64,
    timeoutMs: 60_000,
  });
  assert.equal(r.status, "failed", JSON.stringify(r));
  assert.equal(failed(r).errorClass, "parse_memory");
  assert.match(failed(r).detail, /64 MB heap/);
});

test("a parser that crashes: parse_crash, with its message", async () => {
  const r = await runParser(enc("x"), "text/plain", { workerPath: worker("crash") });
  assert.equal(failed(r).errorClass, "parse_crash");
  assert.match(failed(r).detail, /parser bug \(simulated\)/);
});

test("a parser that answers with no outcome, or an outcome for other bytes: parse_protocol", async () => {
  assert.equal(
    failed(await runParser(enc("x"), "text/plain", { workerPath: worker("garbage") })).errorClass,
    "parse_protocol",
  );
  assert.equal(
    failed(await runParser(enc("x"), "text/plain", { workerPath: worker("lie") })).errorClass,
    "parse_protocol",
  );
});

test("a parser whose output grows past the limit is killed and its input quarantined", async () => {
  const r = await runParser(enc("x"), "text/plain", { workerPath: worker("flood"), timeoutMs: 120_000 });
  assert.equal(r.status, "quarantined", JSON.stringify(r).slice(0, 200));
  assert.equal((r as Extract<RunResult, { status: "quarantined" }>).reason, "output_too_large");
});
