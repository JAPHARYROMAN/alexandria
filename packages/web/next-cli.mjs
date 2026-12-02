// Runs the Next.js CLI with its telemetry off: no usage data leaves the machine (no third party
// receives anything about this project). Usage: node next-cli.mjs <dev|build|start> [options]
import { createRequire } from "node:module";

process.env.NEXT_TELEMETRY_DISABLED = "1";
createRequire(import.meta.url)("next/dist/bin/next");
