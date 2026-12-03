// Fault-injection worker (M04-T03 tests): run by runParser under the parser's restrictions, it tries
// what the parser must not be able to do and reports each result as the quarantine detail.
// argv[2] is the port of a local server that counts connections.
const port = Number(process.argv[2]);
const results: Record<string, string> = {};
const code = (e: unknown) =>
  String(
    (e as { cause?: { code?: string }; code?: string }).cause?.code ?? (e as { code?: string }).code ?? e,
  );
try {
  await fetch(`http://127.0.0.1:${port}/`);
  results.fetch = "REACHED";
} catch (e) {
  results.fetch = code(e);
}
const net = await import("node:net");
results.socket = await new Promise<string>((resolve) => {
  try {
    const s = net.connect(port, "127.0.0.1");
    s.on("connect", () => {
      s.destroy();
      resolve("REACHED");
    });
    s.on("error", (e) => resolve(code(e)));
  } catch (e) {
    resolve(code(e));
  }
});
try {
  await (await import("node:dns/promises")).lookup("localhost");
  results.dns = "RESOLVED";
} catch (e) {
  results.dns = code(e);
}
const fs = await import("node:fs");
try {
  fs.readFileSync(new URL("../../../package.json", import.meta.url));
  results.readOutside = "READ";
} catch (e) {
  results.readOutside = code(e);
}
try {
  fs.writeFileSync(new URL("./written-by-probe.txt", import.meta.url), "x");
  results.write = "WROTE";
} catch (e) {
  results.write = code(e);
}
try {
  (await import("node:child_process")).execFileSync(process.execPath, ["-e", "1"]);
  results.spawn = "SPAWNED";
} catch (e) {
  results.spawn = code(e);
}
try {
  new (await import("node:worker_threads")).Worker("1", { eval: true });
  results.worker = "STARTED";
} catch (e) {
  results.worker = code(e);
}
try {
  new Function("return 1")();
  results.eval = "EVALUATED";
} catch (e) {
  results.eval = (e as Error).name;
}
results.env = Object.keys(process.env).sort().join(",");
process.stdout.write(
  `${JSON.stringify({ status: "quarantined", reason: "probe", detail: JSON.stringify(results) })}\n`,
);
