// node:test reporter for GitHub Actions: each failing test becomes an `::error` workflow command,
// so its name, location and message show as a check-run annotation (readable through the public
// API without a sign-in; the job log is not). Used next to the spec reporter, e.g.
//   node --test --test-reporter=spec --test-reporter-destination=stdout \
//               --test-reporter=./tools/ci-annotations.mjs --test-reporter-destination=stdout <files>
// Failures are emitted at the end, real failures before tests cancelled by a failing parent,
// because GitHub keeps only the first 10 error annotations of a step.
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_MESSAGE = 1500;

/** Workflow-command escaping (data and property values). */
const data = (s) => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const prop = (s) => data(s).replaceAll(":", "%3A").replaceAll(",", "%2C");

function pathOf(file) {
  if (!file) return null;
  const p = file.startsWith("file:") ? fileURLToPath(file) : file;
  return relative(process.cwd(), p).replaceAll("\\", "/");
}

function messageOf(error) {
  // node:test wraps the thrown value in ERR_TEST_FAILURE; the cause is what the test threw.
  const e = error?.cause ?? error;
  if (e instanceof Error) {
    const stack = (e.stack ?? "")
      .split("\n")
      .filter((l) => /^\s+at /.test(l))
      .slice(0, 5)
      .join("\n");
    return `${e.name}: ${e.message}${stack ? `\n${stack}` : ""}`;
  }
  return String(e);
}

export default async function* githubAnnotations(source) {
  const failures = [];
  for await (const event of source) {
    if (event.type !== "test:fail") continue;
    const d = event.data;
    const type = d.details?.error?.failureType;
    // 0: the test itself failed; 1: a suite whose subtests failed; 2: cancelled by a failing parent.
    const rank = type === "cancelledByParent" ? 2 : type === "subtestsFailed" ? 1 : 0;
    failures.push({ rank, name: d.name, file: pathOf(d.file), line: d.line, error: d.details?.error });
  }
  failures.sort((a, b) => a.rank - b.rank);
  for (const f of failures) {
    const props = [];
    if (f.file) props.push(`file=${prop(f.file)}`);
    if (f.file && f.line) props.push(`line=${f.line}`);
    props.push(`title=${prop(`${f.rank === 2 ? "cancelled" : "failed"}: ${f.name}`)}`);
    yield `::error ${props.join(",")}::${data(messageOf(f.error).slice(0, MAX_MESSAGE))}\n`;
  }
  if (failures.length > 0) yield `::notice::${failures.length} test failure(s) reported as annotations\n`;
}
