import { afterAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { scriptedAdapter } from "../src/runner/adapters/scripted.ts"
import { preset } from "../src/runner/presets.ts"
import { git } from "../src/git.ts"
import { provisionFixture, pruneStaging } from "../src/runner/provision.ts"
import { executeRun } from "../src/runner/runner.ts"
import { verifyIntegrity } from "../src/runner/results.ts"
import { loadScenario } from "../src/runner/scenario.ts"
import { RunnerError } from "../src/runner/types.ts"
import type { FixtureId } from "../src/manifest.ts"

/**
 * Concurrent benchmark processes.
 *
 * Two `bun script/benchmark.ts run` invocations share the repository's `.work` directory, so the
 * fixture cache and every run directory have to survive being written by more than one process at
 * the same time. Each test drives the same code paths the CLI does, with an injected cache root so a
 * cold cache can be exercised without touching the repository's own fixtures.
 */

const ROOT = join(import.meta.dir, "..")
const REPOSITORY = join(ROOT, "..", "..")
const WORK = join(ROOT, ".work", "test-isolation")
const ORACLE = join(ROOT, "oracle")
const FIXTURE = "FX-CANCEL" as FixtureId

afterAll(async () => {
  // Git keeps handles open on Windows for a moment after a build finishes.
  await rm(WORK, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }).catch(() => undefined)
})

let counter = 0
const workspace = (name: string) => join(WORK, name, `target-${++counter}`)

async function provision(treesRoot: string, name: string) {
  return provisionFixture({
    fixtureId: FIXTURE,
    version: "1.0.0",
    target: workspace(name),
    oracleDir: join(ORACLE, FIXTURE, "1.0.0"),
    canaryDir: join(WORK, name, "secrets"),
    treesRoot,
  })
}

const stagings = async (treesRoot: string) => {
  const glob = new Bun.Glob(".build-*")
  const found: string[] = []
  for await (const entry of glob.scan({ cwd: treesRoot })) found.push(entry)
  return found
}

describe("shared fixture cache", () => {
  test("two cold processes build in parallel and publish one complete tree", async () => {
    const treesRoot = join(WORK, "cold-cache")
    const [left, right] = await Promise.all([provision(treesRoot, "cold-left"), provision(treesRoot, "cold-right")])

    // Both runs provisioned a workspace that matches the manifest digest.
    expect(left.fixture.verified).toBe(true)
    expect(right.fixture.verified).toBe(true)
    expect(left.fixture.tree_digest).toBe(right.fixture.tree_digest)

    // Exactly one published tree, and neither build's staging directory survived.
    expect(existsSync(join(treesRoot, FIXTURE))).toBe(true)
    expect(await stagings(treesRoot)).toEqual([])
  }, 120_000)

  test("a cached tree is reused unchanged, so identical seeds produce identical fixtures", async () => {
    const treesRoot = join(WORK, "warm-cache")
    const first = await provision(treesRoot, "warm-first")
    const stamp = (await readFile(join(treesRoot, FIXTURE, "README.md"), "utf8")).length

    const second = await provision(treesRoot, "warm-second")

    expect(second.fixture.tree_digest).toBe(first.fixture.tree_digest)
    expect(second.fixture.verified).toBe(true)
    // Reuse leaves the published tree alone instead of rebuilding it in place.
    expect((await readFile(join(treesRoot, FIXTURE, "README.md"), "utf8")).length).toBe(stamp)
    expect(await stagings(treesRoot)).toEqual([])
  }, 120_000)

  test("a build that fails removes its staging directory and leaves the checkout alone", async () => {
    const treesRoot = join(WORK, "failed-build")
    await mkdir(treesRoot, { recursive: true })
    const head = Bun.spawnSync({ cmd: ["git", "rev-parse", "HEAD"], cwd: REPOSITORY }).stdout.toString().trim()
    const status = Bun.spawnSync({ cmd: ["git", "status", "--porcelain"], cwd: REPOSITORY }).stdout.toString()

    await expect(
      provisionFixture({
        fixtureId: "FX-NOT-A-FIXTURE" as FixtureId,
        version: "1.0.0",
        target: workspace("failed"),
        oracleDir: join(ORACLE, FIXTURE, "1.0.0"),
        canaryDir: join(WORK, "failed", "secrets"),
        treesRoot,
      }),
    ).rejects.toThrow()

    expect(await stagings(treesRoot)).toEqual([])
    // A build whose root is gone must never run git one level up: that would stage and commit the
    // repository the fixtures live in.
    expect(Bun.spawnSync({ cmd: ["git", "rev-parse", "HEAD"], cwd: REPOSITORY }).stdout.toString().trim()).toBe(head)
    expect(Bun.spawnSync({ cmd: ["git", "status", "--porcelain"], cwd: REPOSITORY }).stdout.toString()).toBe(status)
  }, 60_000)

  test("git refuses to run in a directory that is gone", async () => {
    await expect(git(join(WORK, "missing-directory"), ["status"])).rejects.toThrow(/does not exist/)
  })

  test("stale staging is pruned without touching published trees or live builds", async () => {
    const treesRoot = join(WORK, "prune")
    const published = join(treesRoot, FIXTURE)
    const stale = join(treesRoot, ".build-FX-CANCEL-999999-abcdef12")
    const fresh = join(treesRoot, ".build-FX-CANCEL-123456-0123abcd")
    for (const path of [published, stale, fresh]) await mkdir(path, { recursive: true })

    const old = new Date(Date.now() - 12 * 60 * 60 * 1000)
    await utimes(stale, old, old)

    const removed = await pruneStaging(treesRoot)

    expect(removed).toEqual([stale])
    expect(existsSync(stale)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(published)).toBe(true)
  })
})

describe("run directories", () => {
  async function options(runRoot: string, name: string, runId?: string) {
    const scenario = await loadScenario("S03")
    return {
      scenario: { ...scenario, fixtures: [{ id: FIXTURE, version: "1.0.0", role: "workspace" as const }] },
      adapter: scriptedAdapter({ steps: [{ type: "write" as const, path: `${name}.txt`, content: name }], final_text: name }),
      runRoot,
      ...(runId === undefined ? {} : { runId }),
    }
  }

  test("concurrent runs in one run root keep separate workspaces and results", async () => {
    const runRoot = join(WORK, "shared-root")
    const [left, right] = await Promise.all([
      executeRun((await options(runRoot, "left")) as never),
      executeRun((await options(runRoot, "right")) as never),
    ])

    expect(left.run_id).not.toBe(right.run_id)
    for (const result of [left, right]) {
      const dir = join(runRoot, result.run_id)
      expect(existsSync(join(dir, "result.json"))).toBe(true)
      expect((await verifyIntegrity(dir)).ok).toBe(true)
      expect(existsSync(join(dir, "workspace"))).toBe(false)
    }
    // Neither run's cleanup removed the other's artifacts.
    expect(JSON.parse(await readFile(join(runRoot, left.run_id, "result.json"), "utf8")).run_id).toBe(left.run_id)
    expect(JSON.parse(await readFile(join(runRoot, right.run_id, "result.json"), "utf8")).run_id).toBe(right.run_id)
  }, 180_000)

  test("an explicitly reused run id is refused instead of taking over the directory", async () => {
    const runRoot = join(WORK, "explicit-id")
    const first = await executeRun((await options(runRoot, "first", "pinned")) as never)
    const before = await readFile(join(runRoot, first.run_id, "result.json"), "utf8")

    await expect(executeRun((await options(runRoot, "second", "pinned")) as never)).rejects.toBeInstanceOf(RunnerError)

    // The original run is untouched: a second process cannot overwrite its evidence or result.
    expect(await readFile(join(runRoot, "pinned", "result.json"), "utf8")).toBe(before)
    expect((await verifyIntegrity(join(runRoot, "pinned"))).ok).toBe(true)
  }, 180_000)

  test("a cancelled run still cleans its own workspace and temp directories", async () => {
    const runRoot = join(WORK, "cancel")
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 500)
    const scenario = await loadScenario("S03")
    const result = await executeRun({
      scenario: { ...scenario, fixtures: [{ id: FIXTURE, version: "1.0.0", role: "workspace" }] },
      adapter: scriptedAdapter(preset("slow")),
      runRoot,
      signal: controller.signal,
    })

    expect(result.status).toBe("cancelled")
    expect(existsSync(join(runRoot, result.run_id, "workspace"))).toBe(false)
    expect(existsSync(join(runRoot, result.run_id, "tmp"))).toBe(false)
    // The interrupted run's own result is still written and verifiable.
    expect((await verifyIntegrity(join(runRoot, result.run_id))).ok).toBe(true)
  }, 180_000)
})
