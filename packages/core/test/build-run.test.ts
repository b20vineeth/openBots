import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Deferred, Effect } from "effect"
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
 * Runtime tests for `BuildRun.run` through the real `Shell.Service`.
 *
 * These execute commands for real: the project's build script is a bun script, the run is confined by
 * the Windows AppContainer launcher, and the assertions read back the exit code, the captured output
 * and the capture file. They require the packaged launcher (`bun run --cwd packages/core
 * build:sandbox-launcher`); without it the gate fails closed and these tests fail rather than degrade
 * into an unconfined run.
 */

const planID = "plan-run-test" as TaskPlan.ID

const assertions: Permission.AssertInput[] = []
let denial: string | undefined
let duringApproval = (_input: Permission.AssertInput): Effect.Effect<void> => Effect.void
/** Completes on the first approval, so a test can interrupt the run at a known point, not a guessed one. */
let approved: Deferred.Deferred<void> | undefined

const permission = permissionLayer({
  assert: (input) =>
    Effect.sync(() => assertions.push(input)).pipe(
      Effect.andThen(
        Effect.suspend(() => (approved === undefined ? Effect.void : Deferred.succeed(approved, undefined).pipe(Effect.asVoid))),
      ),
      Effect.andThen(Effect.suspend(() => duringApproval(input))),
      Effect.andThen(
        input.action === denial
          ? Effect.fail(new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }))
          : Effect.void,
      ),
    ),
})

const reset = () => {
  assertions.length = 0
  denial = undefined
  approved = undefined
  duringApproval = () => Effect.void
}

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
  sessionID: Session.ID.make("ses_build_run_test"),
  agent: Agent.ID.make("code"),
  messageID: SessionMessage.ID.create(),
  id: "call-build-run" as Tool.CallID,
  progress: () => Effect.void,
}

/** A bun project whose build script is a real command the shell runs. */
const project = (script = "bun -e \"console.log('built-ok')\"") => ({
  "package.json": JSON.stringify({ scripts: { build: script } }),
  "bun.lock": "",
})

const withProject = <A, E, R>(files: Readonly<Record<string, string>>, body: (root: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-run-")))
    yield* Effect.promise(async () => {
      for (const [name, content] of Object.entries(files)) await fs.writeFile(path.join(root, name), content)
    })
    const exit = yield* Effect.exit(body(root))
    yield* Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
    if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    return exit.value
  })

/** Runs the body against a location-scoped layer graph, which is where Shell lives. */
const at = <A, E, R>(directory: string, body: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const location = Location.Ref.make({ directory: AbsolutePath.make(directory) })
    return yield* body().pipe(
      Effect.provide(locations.get(location)),
      Effect.ensuring(locations.invalidate(location)),
    )
  })

const run = (root: string, overrides: Partial<Omit<BuildRun.RunInput, "planID" | "context" | "fs" | "root">> = {}) =>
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
      timeout: 20_000,
      ...overrides,
      // Duplicate-command protection is a policy this suite does not exercise; the build path is
      // what is under test here, and ChangeSet's own suite covers the refusal.
    }).pipe(Effect.provide(ChangeSet.noopLayer))
  })

describe("BuildRun.run", () => {
  /**
   * Live command execution through the sandboxed shell.
   *
   * These run for real: the launcher is built by `bun run --cwd packages/core build:sandbox-launcher`,
   * and a host without it fails closed rather than degrading into an unconfined run.
   */
  describe("live command execution", () => {

  it.effect("blocks a denied permission and never reaches the shell", () =>
    withProject(project(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          denial = "shell"
          const result = yield* run(root)

          expect(assertions).toHaveLength(1)
          expect(result.executions[0]).toMatchObject({ status: "blocked", classification: "not_verified", output: "" })
          expect(result.checks.some((check) => check.status === "passed")).toBe(false)
        }),
      ),
    ),
  )

  it.effect("blocks a missing toolchain before asking for permission", () =>
    withProject({ "pom.xml": "<project/>" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run(root, { executables: new Set(), lookup: () => undefined })

          expect(assertions).toEqual([])
          expect(result.executions).toEqual([])
          expect(result.checks[0]).toMatchObject({ status: "blocked", error: expect.stringContaining("mvn") })
        }),
      ),
    ),
  )

  it.effect("revalidates the working directory after approval", () =>
    withProject(project(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          duringApproval = () => Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
          const result = yield* run(root)

          // Approval was granted, and the command was then refused because its directory was gone.
          expect(assertions).toHaveLength(1)
          expect(result.checks.every((check) => check.status !== "passed")).toBe(true)
          expect(result.executions.every((execution) => execution.output === "")).toBe(true)
        }),
      ),
    ),
  )

  it.effect("runs a real build and reports its exit code and output", () =>
    withProject(project(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run(root)
          const build = result.executions.find((execution) => execution.kind === "build")

          expect(build).toMatchObject({ status: "passed", classification: "passed", exit: 0 })
          expect(build?.output).toContain("built-ok")
          expect(build?.evidence).toBeString()
          expect(result.checks).toContainEqual(
            expect.objectContaining({ method: "build", status: "passed" }),
          )
        }),
      ),
    ),
    60_000,
  )

  it.effect("reports a failing build with the real non-zero exit", () =>
    withProject(project('bun -e "console.error(\'boom\'); process.exit(3)"'), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run(root)
          const build = result.executions.find((execution) => execution.kind === "build")

          // The script runner wraps its child, so the reported code is the runner's own non-zero
          // exit; what the check must never do is read that as a pass.
          expect(build).toMatchObject({ status: "failed", classification: "failed_build" })
          expect(build?.exit).toBeGreaterThan(0)
          expect(build?.output).toContain("boom")
          expect(result.checks.some((check) => check.status === "passed")).toBe(false)
        }),
      ),
    ),
    60_000,
  )

  it.effect("times out a build that does not finish", () =>
    withProject(project('bun -e "setTimeout(() => {}, 60000)"'), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run(root, { timeout: 2_000 })
          const build = result.executions.find((execution) => execution.kind === "build")

          expect(build).toMatchObject({ status: "failed", classification: "timed_out" })
        }),
      ),
    ),
    60_000,
  )

  it.effect("never turns a test command that found no tests into a pass", () =>
    withProject(
      { "package.json": JSON.stringify({ scripts: { test: "bun -e \"console.log('No tests found')\"" } }), "bun.lock": "" },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const result = yield* run(root)
            const test = result.executions.find((execution) => execution.kind === "test")

            expect(test).toMatchObject({ status: "blocked", classification: "no_tests_discovered", exit: 0 })
          }),
        ),
    ),
    60_000,
  )

  it.effect("does not retry an interrupted command", () =>
    withProject(project('bun -e "setTimeout(() => {}, 60000)"'), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          approved = yield* Deferred.make<void>()
          // The approval wins the race, which interrupts the running command the way a cancelled tool
          // call does. Waiting on the signal rather than a timer keeps this stable under load.
          yield* Effect.race(run(root, { timeout: 60_000 }), Deferred.await(approved))

          expect(assertions).toHaveLength(1)
        }),
      ),
    ),
  )
  })
})
