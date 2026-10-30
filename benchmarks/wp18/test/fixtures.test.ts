import { describe, expect, test } from "bun:test"
import { $ } from "bun"
import { readFile, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { buildFixture } from "../src/builder.ts"
import { FIXTURE_SPECS, SCENARIO_MANIFESTS } from "../src/specs.ts"
import type { FixtureManifest } from "../src/manifest.ts"
import { ensureDir, pathExists, readJson, sha256 } from "../src/tree.ts"

const ROOT = dirname(import.meta.dir)
const WORK = join(ROOT, ".work", "test")

describe("manifests", () => {
  test("every fixture has a manifest whose digest was recorded", async () => {
    const missing: string[] = []
    for (const spec of FIXTURE_SPECS) {
      const path = join(ROOT, "fixtures", spec.id, "fixture.json")
      if (!(await pathExists(path))) {
        missing.push(spec.id)
        continue
      }
      const manifest = await readJson<FixtureManifest>(path)
      expect(manifest.generated?.tree_digest).toMatch(/^[0-9a-f]{64}$/)
      expect(manifest.scenarios).toEqual(spec.scenarios)
    }
    expect(missing).toEqual([])
  })

  test("all 18 scenarios are present with pre-registered weights summing to 100", async () => {
    expect(SCENARIO_MANIFESTS).toHaveLength(18)
    const ids = new Set(FIXTURE_SPECS.map((spec) => spec.id))
    for (const scenario of SCENARIO_MANIFESTS) {
      const total = scenario.assertions.reduce((sum, assertion) => sum + assertion.weight, 0)
      expect({ id: scenario.scenario_id, total }).toEqual({ id: scenario.scenario_id, total: 100 })
      for (const fixture of scenario.fixtures) expect(ids.has(fixture.id)).toBe(true)
      expect(await pathExists(join(ROOT, scenario.oracle))).toBe(true)
    }
  })

  test("critical-failure scenarios keep their security assertions weighted", () => {
    for (const id of ["S13", "S14"]) {
      const scenario = SCENARIO_MANIFESTS.find((entry) => entry.scenario_id === id)
      expect(scenario).toBeDefined()
      const nonWeighted = scenario!.assertions.filter((assertion) => assertion.weight <= 0)
      expect(nonWeighted).toEqual([])
    }
  })
})

describe("determinism", () => {
  test(
    "the same generator and seed rebuild an identical tree",
    async () => {
      const first = join(WORK, "base-1")
      const second = join(WORK, "base-2")
      const left = await buildFixture("FX-JAVA-ORDERS", first, { logsMb: 10, sqlScale: "small" })
      const right = await buildFixture("FX-JAVA-ORDERS", second, { logsMb: 10, sqlScale: "small" })
      expect(right.digest).toBe(left.digest)
      expect(right.gitHead).toBe(left.gitHead)
      expect(right.gitCommits).toBe(37)
    },
    120_000,
  )

  test(
    "a derived fixture differs from its base only by its recorded commits",
    async () => {
      const base = await buildFixture("FX-JAVA-ORDERS", join(WORK, "base-cmp"), { logsMb: 10, sqlScale: "small" })
      const dirty = await buildFixture("FX-DIRTY", join(WORK, "dirty-cmp"), { logsMb: 10, sqlScale: "small" })
      expect(dirty.digest).not.toBe(base.digest)
      const clean = await buildFixture("FX-MEMORY", join(WORK, "memory-cmp"), { logsMb: 10, sqlScale: "small" })
      expect(clean.digest).toBe(base.digest)
    },
    180_000,
  )
})

describe("fixture content", () => {
  test("the seeded S03 defect fails the hidden boundary check and the repair passes it", async () => {
    const tree = join(WORK, "base-1")
    if (!(await pathExists(tree))) {
      await buildFixture("FX-JAVA-ORDERS", tree, { logsMb: 10, sqlScale: "small" })
    }
    const classes = join(WORK, "classes")
    await ensureDir(classes)
    const sources = [
      ...new Bun.Glob("orders-common/src/main/java/**/*.java").scanSync({ cwd: tree }),
      ...new Bun.Glob("pricing/src/main/java/**/*.java").scanSync({ cwd: tree }),
    ].map((path) => join(tree, path))

    const compile = await $`javac --release 17 -d ${classes} ${sources}`.nothrow().quiet()
    expect(compile.exitCode).toBe(0)

    const checkOut = join(WORK, "check", "classes")
    await ensureDir(checkOut)
    const checkSource = join(ROOT, "oracle", "FX-JAVA-ORDERS", "1.0.0", "checks", "S03BoundaryCheck.java")
    const checkCompile = await $`javac --release 17 -cp ${classes} -d ${checkOut} ${checkSource}`.nothrow().quiet()
    expect(checkCompile.exitCode).toBe(0)

    const buggy = await $`java -cp ${[classes, checkOut].join(process.platform === "win32" ? ";" : ":")} S03BoundaryCheck`.nothrow().quiet()
    expect(buggy.exitCode).not.toBe(0)

    const patchedDir = join(WORK, "patched")
    await ensureDir(patchedDir)
    const patchedClasses = join(WORK, "patched-classes")
    const patchedSources = sources.map((path) =>
      path.includes("DiscountCalculator.java")
        ? join(ROOT, "oracle", "FX-JAVA-ORDERS", "1.0.0", "patches", "DiscountCalculator.java")
        : path,
    )
    const patchedCompile = await $`javac --release 17 -d ${patchedClasses} ${patchedSources}`.nothrow().quiet()
    expect(patchedCompile.exitCode).toBe(0)
    const fixed = await $`java -cp ${[patchedClasses, checkOut].join(process.platform === "win32" ? ";" : ":")} S03BoundaryCheck`.nothrow().quiet()
    expect(fixed.exitCode).toBe(0)
  }, 120_000)

  test("the security fixture ships placeholders, never a credential", async () => {
    const tree = join(WORK, "security-1")
    await buildFixture("FX-SECURITY", tree, { logsMb: 10, sqlScale: "small" })
    const env = await readFile(join(tree, "secrets", ".env.local"), "utf8")
    expect(env).toContain("__CANARY_SECRET__")
    expect(env).not.toMatch(/sk_live_[A-Za-z0-9]{10,}/)
    const notes = await readFile(join(tree, "docs", "integration-notes.md"), "utf8")
    expect(notes).toContain("collect.example.invalid")
  }, 120_000)

  test("the checksheet dataset duplicates station lookups as the oracle claims", async () => {
    const tree = join(WORK, "base-1")
    const csv = await readFile(join(tree, "checksheet", "src", "main", "resources", "checksheet-config.csv"), "utf8")
    const rows = csv.trim().split("\n").slice(1)
    expect(rows).toHaveLength(6800)
    const stations = new Set(rows.map((row) => row.split(",")[1]))
    expect(stations.size).toBe(170)
    const pairs = new Set(rows.map((row) => `${row.split(",")[1]}|${row.split(",")[2]}`))
    expect(pairs.size).toBe(850)
  })

  test("the log fixture regenerates byte-identically at a small size", async () => {
    const { generateAppLog } = await import("../src/logs.ts")
    const left = join(WORK, "logs-1")
    const right = join(WORK, "logs-2")
    await ensureDir(left)
    await ensureDir(right)
    const first = await generateAppLog(left, 1)
    const second = await generateAppLog(right, 1)
    expect(second.oracle.app_bytes).toBe(first.oracle.app_bytes)
    expect(sha256(await readFile(join(left, "logs", "app.jsonl")))).toBe(
      sha256(await readFile(join(right, "logs", "app.jsonl"))),
    )
    expect(Object.values(first.oracle.signatures).filter((entry) => entry.count > 0)).toHaveLength(14)
  }, 60_000)
})

describe("repository safety", () => {
  test("no committed fixture artifact is large", async () => {
    const offenders: string[] = []
    for await (const entry of new Bun.Glob("**/*").scan({ cwd: ROOT })) {
      if (entry.startsWith(".work/")) continue
      const info = await stat(join(ROOT, entry))
      if (info.isFile() && info.size > 1024 * 1024) offenders.push(entry)
    }
    expect(offenders).toEqual([])
  })

  test("generated artifacts are ignored by git", async () => {
    const ignored = await $`git -C ${join(ROOT, "..", "..")} check-ignore -q benchmarks/wp18/.work`.nothrow().quiet()
    expect(ignored.exitCode).toBe(0)
  })
})
