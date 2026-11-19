#!/usr/bin/env bun
// Checks committed security evidence for credential shapes, reusing the security runner's patterns.
//
//   bun run scan:evidence
//
// Prints `file:line rule` per finding and exits 1. The matched text is never printed.
import { scanRepository } from "@openbots/script/evidence-scan"

const findings = await scanRepository(process.cwd())
if (findings.length === 0) {
  console.log("evidence-scan: no credential shape in doc/fix/security")
  process.exit(0)
}
for (const finding of findings) console.log(`${finding.file}:${finding.line}  ${finding.rule}`)
console.error(`evidence-scan: ${findings.length} finding(s) in committed evidence; remove the value, not this check`)
process.exit(1)
