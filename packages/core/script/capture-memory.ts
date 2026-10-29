#!/usr/bin/env bun
// WP-04 P1.04 memory capture. On demand only; it samples nothing until it is run.
//
//   bun run packages/core/script/capture-memory.ts                       this process and its children
//   bun run packages/core/script/capture-memory.ts --pid <electron pid>  another process tree
//   bun run packages/core/script/capture-memory.ts --interval 1000 --duration 60000 --out captures
//
// Exit code: 0 window completed, 1 partial or failed capture, 2 bad arguments.
import { main } from "../src/memory/capture-cli.js"

process.exit(await main(process.argv.slice(2), process.cwd()))
