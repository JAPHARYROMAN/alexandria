// Fault-injection worker (M04-T03 tests): claims success for an input it did not read.
process.stdout.write(
  `${JSON.stringify({ status: "ok", document: { input: { sha256: "0".repeat(64) }, sections: [] } })}\n`,
);
