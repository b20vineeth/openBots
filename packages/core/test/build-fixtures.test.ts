import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect } from "effect"
import type { TaskPlan } from "@openbots/schema/task-plan"
import type { Tool } from "@openbots/schema/tool"
import { Agent } from "@openbots/schema/agent"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { filesystem } from "@openbots/util/effect/app-node-platform"
import { Database } from "@openbots/core/database/database"
import { Bus } from "@openbots/core/bus"
import { ChangeSet } from "@openbots/core/change-set"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Permission } from "@openbots/core/permission"
import { Sandbox } from "@openbots/core/sandbox"
import { AbsolutePath } from "@openbots/core/schema"
import { ShellSelect } from "@openbots/core/shell/select"
import { BuildRun } from "@openbots/core/build/run"
import { testEffect } from "./lib/effect"
import { tempGlobalLayer } from "./fixture/global"
import { permissionLayer } from "./lib/permission"

/**
 * A real project, built and tested for real.
 *
 * The fixture is a disposable TypeScript project written into a temporary directory and executed
 * through `BuildRun.run`, which drives the authorized sandboxed shell. Assertions read the exit code,
 * the captured output and the verification checks: a generated test file is not evidence, and neither
 * is a model's opinion. The cycle is deliberately fail → correct → rerun, which is the workflow the
 * verification report has to describe truthfully.
 *
 * Maven, Gradle, Python, .NET, Go and Rust plans are covered by the detection and planning suites;
 * their execution is not exercised here because this host's Windows AppContainer cannot write a
 * toolchain's local repository or reach the network, which is a sandbox grant rather than a build
 * result. Those technologies are reported as blocked, never passed.
 */

const planID = "plan-fixture-test" as TaskPlan.ID

const permission = permissionLayer({ assert: () => Effect.void })

const nodes = LayerNode.group([
  Database.node,
  Bus.node,
  filesystem,
  FSUtil.node,
  Global.node,
  Sandbox.node,
  LocationServiceMap.node,
])

const it = testEffect(
  AppNodeBuilder.build(nodes, [Global.node.replace(tempGlobalLayer), Permission.node.replace(permission)]),
)

const context: Tool.Context = {
  sessionID: Session.ID.make("ses_build_fixture_test"),
  agent: Agent.ID.make("coding"),
  messageID: SessionMessage.ID.create(),
  id: "call-build-fixture" as Tool.CallID,
  progress: () => Effect.void,
}

const withProject = <A, E, R>(files: Readonly<Record<string, string>>, body: (root: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-fixture-")))
    yield* Effect.promise(async () => {
      for (const [name, content] of Object.entries(files)) {
        const target = path.join(root, name)
        await fs.mkdir(path.dirname(target), { recursive: true })
        await fs.writeFile(target, content)
      }
    })
    const exit = yield* Effect.exit(body(root))
    yield* Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
    if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    return exit.value
  })

const at = <A, E, R>(directory: string, body: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const location = Location.Ref.make({ directory: AbsolutePath.make(directory) })
    return yield* body().pipe(Effect.provide(locations.get(location)), Effect.ensuring(locations.invalidate(location)))
  })

const run = (root: string, timeout = 120_000) =>
  Effect.gen(function* () {
    const fsService = yield* FSUtil.Service
    const selection = yield* ShellSelect.Service
    const shell = yield* selection.resolve({ priority: "compat" })
    return yield* BuildRun.run({
      planID,
      context,
      fs: fsService,
      root,
      platform: process.platform === "win32" ? "win32" : "linux",
      shell,
      timeout,
    }).pipe(Effect.provide(ChangeSet.noopLayer))
  })

const suite = (expected: number) =>
  [
    'import { expect, test } from "bun:test"',
    'import { sum } from "./sum"',
    "",
    'test("adds", () => {',
    `  expect(sum(1, 2)).toBe(${expected})`,
    "})",
  ].join("\n")

describe("real project verification", () => {
  it.effect(
    "runs a real bun test suite, then reports and recovers from a failing assertion",
    () =>
      withProject(
        {
          "package.json": JSON.stringify({ scripts: { test: "bun test" } }),
          "bun.lock": "",
          "src/sum.ts": "export const sum = (a: number, b: number) => a + b\n",
          "src/sum.test.ts": suite(4),
        },
        (root) =>
          at(root, () =>
            Effect.gen(function* () {
              const failed = yield* run(root)
              const first = failed.executions.find((execution) => execution.kind === "test")

              expect(first).toMatchObject({ stack: "bun", status: "failed", classification: "failed_tests" })
              expect(first?.exit).toBeGreaterThan(0)
              expect(failed.checks.some((check) => check.status === "passed")).toBe(false)

              // The correction changes only the disposable fixture, then the same verification reruns.
              yield* Effect.promise(() => fs.writeFile(path.join(root, "src/sum.test.ts"), suite(3)))
              const corrected = yield* run(root)
              const test = corrected.executions.find((execution) => execution.kind === "test")

              expect(test).toMatchObject({ status: "passed", classification: "passed", exit: 0 })
              expect(test?.output).toContain("1 pass")
              expect(test?.evidence).toBeString()
              expect(corrected.checks).toContainEqual(expect.objectContaining({ method: "test", status: "passed" }))
            }),
          ),
      ),
    180_000,
  )
})
