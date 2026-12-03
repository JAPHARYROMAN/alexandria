// The parser process (M04-T03, ADR-010). Started by processing/run-parser.ts with Node's permission
// model: it may read only this directory (its own code), and may not use the network, start
// processes or workers, or generate code from strings; its heap is capped and it is killed at a
// deadline. Protocol: the input bytes arrive on stdin and the declared media type as the one
// argument; one JSON line goes to stdout: {"status":"ok","document":…} or
// {"status":"quarantined","reason":…,"detail":…}. Anything else (an exception, being killed) is a
// crash, which the runner reports.
import { LIMITS } from "./limits.ts";
import { parseDocument } from "./parse.ts";

const mediaType = process.argv[2] ?? "";
const chunks: Buffer[] = [];
let size = 0;
let tooLarge = false;
for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
  size += chunk.byteLength;
  if (size > LIMITS.inputBytes) {
    tooLarge = true;
    break;
  }
  chunks.push(chunk);
}
const outcome = tooLarge
  ? { status: "quarantined", reason: "too_large", detail: `the input exceeds ${LIMITS.inputBytes} bytes` }
  : parseDocument(new Uint8Array(Buffer.concat(chunks)), mediaType);
process.stdout.write(`${JSON.stringify(outcome)}\n`);
