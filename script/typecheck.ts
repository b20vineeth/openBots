#!/usr/bin/env bun
// Runs the repository typecheck task with a configurable package concurrency.
//
// `OPENBOTS_TURBO_CONCURRENCY` defaults to 3, which is what CI uses. Lowering it to 1 gives a package's
// compiler the whole host on a memory-constrained machine without dropping any package from the run.
import { $ } from "bun"

const concurrency = process.env.OPENBOTS_TURBO_CONCURRENCY ?? "3"
await $`bun turbo typecheck --concurrency=${concurrency}`
