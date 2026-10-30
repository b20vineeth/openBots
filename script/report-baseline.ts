#!/usr/bin/env bun
// WP-03 baseline runner entry point. Discovery executes nothing; suites run only with `--run`.
// Implementation lives in @openbots/script/report-baseline so it is covered by the package's test suite.
//
//   bun script/report-baseline.ts --list                       discovery only (default)
//   bun script/report-baseline.ts --run --only @openbots/util
//   bun script/report-baseline.ts --run [--exclude <text>] [--resume] [--include-browser]
//                                     [--out <dir>] [--timeout <seconds>]
//   bun script/report-baseline.ts --report <dir>               write summary.json + summary.md
//
// Status per target: pass, fail, skip (declared out of scope), not-run (selected but never completed);
// reporting adds execution-error for a suite that exited without producing a test verdict.
// Exit code: 0 pass/skip only, 1 any failure or execution error, 2 incomplete.
import { main } from "@openbots/script/report-baseline"

process.exit(await main(process.argv.slice(2), process.cwd()))
