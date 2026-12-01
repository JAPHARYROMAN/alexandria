// Prints which contract checks each reference-connector mutant fails (M02-T02 evidence).
// Usage (repo root): node tools/m02/contract-matrix.ts
import {
  CONTRACT_CHECKS,
  runConnectorContract,
} from "../../packages/core/src/discovery/connector-contract.ts";
import {
  MUTANTS,
  type Mutant,
  referenceHarness,
} from "../../packages/core/test/discovery/fixtures/reference-connector.ts";

const rows: Array<[string, string, string[]]> = [];
const baseline = await runConnectorContract(referenceHarness());
rows.push(["(none)", "-", baseline.results.filter((r) => !r.passed).map((r) => r.check)]);
let missed = 0;
for (const [mutant, target] of Object.entries(MUTANTS) as Array<[Mutant, string]>) {
  const report = await runConnectorContract(referenceHarness(mutant));
  const failed = report.results.filter((r) => !r.passed).map((r) => r.check);
  if (!failed.includes(target as (typeof CONTRACT_CHECKS)[number])) missed++;
  rows.push([mutant, target, failed]);
}
console.log(`checks: ${CONTRACT_CHECKS.join(", ")}`);
console.log("mutant | targeted check | checks that failed");
for (const [m, t, f] of rows) console.log(`${m} | ${t} | ${f.length ? f.join(", ") : "none"}`);
console.log(
  `baseline failures: ${baseline.results.filter((r) => !r.passed).length}; mutants missed: ${missed}/${Object.keys(MUTANTS).length}`,
);
process.exitCode = baseline.passed && missed === 0 ? 0 : 1;
