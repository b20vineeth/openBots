#!/usr/bin/env bun
// WP-17.06 security regression runner entry point. Executes only the suites named in
// packages/script/src/security-suite.ts and writes security-report.json + security-report.md.
//
//   bun run test:security                             full run, report under doc/fix/security/<commit>
//   bun run test:security -- --list                   print the suites without running anything
//   bun run test:security -- --only isolation,mcp     subset (a blocked/failed subset is not a full pass)
//   bun run test:security -- --out <dir> --timeout <seconds>
//   bun run test:security -- --ignore-environment     record guarded credentials instead of refusing
//
// Status: PASS (exit 0), FAIL (1), BLOCKED (2: missing suite, no verdict, credential guard), PARTIAL (3:
// skipped cases beyond the documented budget, or an overridden guard).
import { main } from "@openbots/script/security-suite"

process.exit(await main(process.argv.slice(2), process.cwd()))
