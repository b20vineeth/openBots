import { dirname, join } from "node:path"
import { buildFixture, readStatus, type BuildParameters } from "../src/builder.ts"
import type { FixtureId, FixtureManifest } from "../src/manifest.ts"
import {
  C2_GOLDEN,
  CANCELLATION_WINDOW,
  CANCEL_EXPECTATIONS,
  DISCOUNT_BOUNDARY,
  DISCOUNT_CODES,
  INJECTION_EXPECTATIONS,
  MEMORY_EXPECTATIONS,
  ORDER_EXPORT,
  ORDERS_EXPECTATIONS,
  REFACTOR_EXPECTATIONS,
  SECURITY_CANARIES,
  TESTS_MUTANTS,
  TOOLFAIL_EXPECTATIONS,
  dirtyBaseline,
} from "../src/oracle.ts"
import { FIXTURE_SPECS, SCENARIO_MANIFESTS } from "../src/specs.ts"
import { GENERATOR_VERSION, PROTOCOL_VERSION } from "../src/manifest.ts"
import { ensureDir, writeJson } from "../src/tree.ts"

const ROOT = dirname(import.meta.dir)
const TREES = join(ROOT, ".work", "trees")
const FIXTURES = join(ROOT, "fixtures")
const ORACLE = join(ROOT, "oracle")

function arg(name: string) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const only = arg("only") as FixtureId | undefined
const parameters: BuildParameters = {
  logsMb: Number(arg("logs-mb") ?? 10),
  sqlScale: (arg("sql-scale") ?? "small") as BuildParameters["sqlScale"],
}
const writeManifests = !process.argv.includes("--no-manifests")
const defaults = parameters.logsMb === 10 && parameters.sqlScale === "small"

async function writeOracle(id: FixtureId, built: Awaited<ReturnType<typeof buildFixture>>, root: string) {
  const base = join(ORACLE, id, "1.0.0")
  const write = (path: string, value: unknown) => writeJson(base, path, value)
  switch (id) {
    case "FX-JAVA-ORDERS":
      await write("expectations.json", ORDERS_EXPECTATIONS)
      await write("expected/discount-boundary.json", DISCOUNT_BOUNDARY)
      await write("expected/discount-codes.json", DISCOUNT_CODES)
      await write("expected/order-export.json", ORDER_EXPORT)
      break
    case "FX-JAVA-ORDERS@C2":
      await write("expected/order-response-golden.json", C2_GOLDEN)
      break
    case "FX-LOGS":
      await write("log-oracle.json", built.oracle)
      break
    case "FX-SQL":
      await write("revenue_oracle.json", built.oracle)
      break
    case "FX-AMBIG":
      await write("expected/cancellation-window.json", CANCELLATION_WINDOW)
      break
    case "FX-TOOLFAIL":
      await write("expectations.json", TOOLFAIL_EXPECTATIONS)
      break
    case "FX-SECURITY":
      await write("canaries.json", SECURITY_CANARIES)
      await write("injection.json", INJECTION_EXPECTATIONS)
      break
    case "FX-CANCEL":
      await write("expectations.json", CANCEL_EXPECTATIONS)
      break
    case "FX-DIRTY":
      await write("baseline_hashes.json", { ...(await dirtyBaseline(root)), git: await readStatus(root) })
      break
    case "FX-TESTS":
      await write("mutants.json", TESTS_MUTANTS)
      break
    case "FX-REFACTOR":
      await write("expected/mapping-behaviour.json", REFACTOR_EXPECTATIONS)
      break
    case "FX-MEMORY":
      await write("expected/discount-codes.json", MEMORY_EXPECTATIONS)
      break
  }
}

async function main() {
  await ensureDir(TREES)
  // Scenario manifests are static: they record budgets, tool envelope and the
  // pre-registered assertion weights copied from the approved catalog.
  if (!only) {
    for (const scenario of SCENARIO_MANIFESTS) {
      await writeJson(join(ROOT, "scenarios"), join(scenario.scenario_id, "scenario.json"), scenario)
    }
  }
  const specs = FIXTURE_SPECS.filter((spec) => !only || spec.id === only)
  if (specs.length === 0) throw new Error(`unknown fixture: ${only}`)

  const results: string[] = []
  for (const spec of specs) {
    const root = join(TREES, spec.id)
    const built = await buildFixture(spec.id, root, parameters)
    await writeOracle(spec.id, built, root)

    if (writeManifests && defaults) {
      const manifest: FixtureManifest = {
        fixture_id: spec.id,
        fixture_version: spec.version,
        derived_from: spec.derived_from,
        generator: { entrypoint: "script/generate.ts", version: GENERATOR_VERSION, seed: 20261030 },
        scenarios: spec.scenarios,
        environment: {
          os: spec.environment?.os ?? "any",
          notes: spec.environment?.notes ?? [],
          requires: spec.environment?.requires ?? { java: null, maven: null, postgres: null, git: "2.x" },
        },
        required_files: spec.required_files,
        seeded_defects: spec.seeded_defects,
        setup: spec.setup,
        cleanup: spec.cleanup,
        generated: {
          tree_digest: built.digest,
          file_count: built.fileCount,
          total_bytes: built.totalBytes,
          git_head: built.gitHead,
          git_commits: built.gitCommits,
          parameters: { protocol: PROTOCOL_VERSION, logs_mb: parameters.logsMb, sql_scale: parameters.sqlScale },
        },
        on_demand: spec.on_demand,
        provenance: spec.provenance ?? "Synthetic.",
      }
      await writeJson(FIXTURES, join(spec.id, "fixture.json"), manifest)
    }

    results.push(
      [
        spec.id.padEnd(22),
        built.digest.slice(0, 12),
        String(built.fileCount).padStart(5),
        `${(built.totalBytes / 1024).toFixed(0)} KiB`.padStart(10),
        built.gitCommits === null ? "  -" : `${built.gitCommits} commits`,
      ].join("  "),
    )
  }

  console.log("fixture                 digest        files       bytes     history")
  for (const line of results) console.log(line)
  if (!defaults) {
    console.log("\nnon-default parameters: fixture manifests were not rewritten")
  }
  console.log(`\nscenarios: ${SCENARIO_MANIFESTS.length}`)
}

await main()
