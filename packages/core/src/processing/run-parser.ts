// Runs the parser in its own process (M04-T03, ADR-010; AX-027.03, AX-030.02). The child is a
// fresh Node process under the permission model:
//   --permission with only --allow-fs-read=<parser directory>: no network (fetch, sockets and DNS
//     are refused), no other files, no child processes or workers;
//   --disallow-code-generation-from-strings: no eval or new Function;
//   --max-old-space-size: a heap cap; an empty environment.
// The runner kills it at a deadline, and when its output grows past the limit. The input goes in on
// stdin; the outcome comes back as one JSON line. Everything that is not a well-formed outcome is
// a failure with a class the job records: parse_timeout, parse_memory, parse_crash, parse_protocol.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReaderDocument } from "../parser/document.ts";
import { LIMITS, type QuarantineReason } from "../parser/limits.ts";
import { serializeDocument } from "../parser/parse.ts";

export const PARSER_WORKER = fileURLToPath(new URL("../parser/worker.ts", import.meta.url));
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_MEMORY_MB = 512;
/** The outcome line embeds the document once; escaping can at most double it. */
const MAX_STDOUT_BYTES = 2 * LIMITS.outputBytes + 1024 * 1024;
const MAX_STDERR_BYTES = 16 * 1024;
/** The parser inherits no environment variable (typed so it also checks where Next.js requires NODE_ENV). */
const EMPTY_ENV = {} as NodeJS.ProcessEnv;

export type ParseFailureClass = "parse_timeout" | "parse_memory" | "parse_crash" | "parse_protocol";

export type RunResult =
  | { status: "ok"; document: ReaderDocument; bytes: Uint8Array; sha256: string }
  | { status: "quarantined"; reason: QuarantineReason; detail: string }
  | { status: "failed"; errorClass: ParseFailureClass; detail: string };

export interface RunOptions {
  timeoutMs?: number;
  memoryMb?: number;
  /** Test fault injection only: another worker script, run under the same restrictions. */
  workerPath?: string;
}

export function runParser(
  input: Uint8Array,
  mediaType: string,
  options: RunOptions = {},
): Promise<RunResult> {
  const worker = options.workerPath ?? PARSER_WORKER;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const memoryMb = options.memoryMb ?? DEFAULT_MEMORY_MB;
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${dirname(worker)}`,
        "--disallow-code-generation-from-strings",
        `--max-old-space-size=${memoryMb}`,
        "--no-warnings",
        worker,
        mediaType,
      ],
      { stdio: ["pipe", "pipe", "pipe"], env: EMPTY_ENV, windowsHide: true },
    );
    const out: Buffer[] = [];
    let outBytes = 0;
    let err = "";
    let killedFor: "timeout" | "output" | null = null;
    const kill = (why: "timeout" | "output") => {
      if (killedFor) return;
      killedFor = why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => kill("timeout"), timeoutMs);
    child.stdout.on("data", (c: Buffer) => {
      outBytes += c.byteLength;
      if (outBytes > MAX_STDOUT_BYTES) kill("output");
      else out.push(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      if (err.length < MAX_STDERR_BYTES) err += c.toString("utf8").slice(0, MAX_STDERR_BYTES - err.length);
    });
    child.stdin.on("error", () => {}); // the child may exit before reading everything
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({
        status: "failed",
        errorClass: "parse_crash",
        detail: `could not start the parser: ${e.message}`,
      });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve(classify(code, signal, killedFor, Buffer.concat(out), err, input, timeoutMs, memoryMb));
    });
    child.stdin.end(input);
  });
}

/** The error line of a crash ("Error: …"), else its last line; never the stack frames. */
function errorLine(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("at ") && !l.startsWith("Node.js v") && l !== "^");
  const error = lines.findLast((l) => /^[A-Za-z]*Error\b|^Uncaught\b/.test(l));
  return (error ?? lines[lines.length - 1] ?? "").slice(0, 500);
}

function classify(
  code: number | null,
  signal: NodeJS.Signals | null,
  killedFor: "timeout" | "output" | null,
  stdout: Buffer,
  stderr: string,
  input: Uint8Array,
  timeoutMs: number,
  memoryMb: number,
): RunResult {
  if (killedFor === "timeout")
    return {
      status: "failed",
      errorClass: "parse_timeout",
      detail: `the parser did not finish within ${timeoutMs} ms`,
    };
  if (killedFor === "output")
    return {
      status: "quarantined",
      reason: "output_too_large",
      detail: "the parser's output exceeded its limit",
    };
  if (code !== 0) {
    if (/heap out of memory|Reached heap limit|Allocation failed/i.test(stderr))
      return {
        status: "failed",
        errorClass: "parse_memory",
        detail: `the parser exceeded its ${memoryMb} MB heap`,
      };
    return {
      status: "failed",
      errorClass: "parse_crash",
      detail: `the parser exited with ${signal ?? `code ${code}`}: ${errorLine(stderr) || "no message"}`,
    };
  }
  let outcome: { status?: unknown; document?: ReaderDocument; reason?: unknown; detail?: unknown };
  try {
    outcome = JSON.parse(stdout.toString("utf8"));
  } catch {
    return {
      status: "failed",
      errorClass: "parse_protocol",
      detail: "the parser's output is not one JSON outcome",
    };
  }
  if (
    outcome.status === "quarantined" &&
    typeof outcome.reason === "string" &&
    typeof outcome.detail === "string"
  )
    return {
      status: "quarantined",
      reason: outcome.reason as QuarantineReason,
      detail: outcome.detail.slice(0, 500),
    };
  const document = outcome.document;
  const sha256 = createHash("sha256").update(input).digest("hex");
  if (outcome.status !== "ok" || !document || document.input?.sha256 !== sha256)
    return {
      status: "failed",
      errorClass: "parse_protocol",
      detail: "the parser's outcome does not describe this input",
    };
  const bytes = serializeDocument(document);
  if (bytes.byteLength > LIMITS.outputBytes)
    return {
      status: "quarantined",
      reason: "output_too_large",
      detail: `the output exceeds ${LIMITS.outputBytes} bytes`,
    };
  return { status: "ok", document, bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
}
