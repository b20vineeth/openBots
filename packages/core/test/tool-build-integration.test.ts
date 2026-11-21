import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Deferred, Duration, Effect, Exit, Fiber, Layer, LayerMap } from "effect"
import type { Context } from "@openbots/plugin/effect/plugin"
import type { SessionHooks } from "@openbots/plugin/effect/session"
import { Agent } from "@openbots/schema/agent"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Database } from "@openbots/core/database/database"
import { Bus } from "@openbots/core/bus"
import { ChangeSet } from "@openbots/core/change-set"
import { Config } from "@openbots/core/config"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { Instance } from "@openbots/core/instance"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Permission } from "@openbots/core/permission"
import { Plugin } from "@openbots/core/plugin"
import { PluginHooks } from "@openbots/core/plugin/hooks"
import { AbsolutePath } from "@openbots/core/schema"
import { Shell } from "@openbots/core/shell"
import { ShellSelect } from "@openbots/core/shell/select"
import { Tool } from "@openbots/core/tool"
import { BuildTool } from "@openbots/core/tool/plugin/build"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { offlineModels } from "./fixture/models"
import { tempGlobalLayer } from "./fixture/global"
import { testEffect } from "./lib/effect"
import { executeTool, registerToolPlugin, toolDefinitions, type ToolExecution } from "./lib/tool"
import { permissionLayer } from "./lib/permission"

/**
 * `build_verify` through the production tool execution interface.
 *
 * These tests do not call `BuildRun` directly: they register the tool the way a real instance does,
 * resolve it from the location's `Tool.Service`, and invoke it through `snapshot.execute`, which is
 * the same path a model tool call takes. Assertions read the exit codes, checks and evidence the tool
 * returned, so a mocked executor cannot make a verification pass here.
 *
 * Live command execution needs the packaged sandbox launcher
 * (`bun run --cwd packages/core build:sandbox-launcher`). Without it the shell fails closed and these
 * tests fail rather than degrading into an unconfined run.
 */

const assertions: Permission.AssertInput[] = []
let denial: string | undefined
let approved: Deferred.Deferred<void> | undefined

const permission = permissionLayer({
  assert: (input) =>
    Effect.sync(() => assertions.push(input)).pipe(
      Effect.andThen(
        Effect.suspend(() => (approved === undefined ? Effect.void : Deferred.succeed(approved, undefined).pipe(Effect.asVoid))),
      ),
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
}

// Each location boots the production instance graph, with only the permission prompt and the
// offline model catalog replaced, so the tool is registered and resolved by real code.
const instances = Layer.effect(
  LocationServiceMap.Service,
  Effect.gen(function* () {
    const map = yield* LayerMap.make(
      (ref: Location.Ref) => Instance.layer(ref, { discovery: false, replacements: bindings }),
      { idleTimeToLive: Duration.infinity },
    )
    const bindings: LayerNode.Replacements = [
      Global.node.replace(tempGlobalLayer),
      offlineModels,
      Permission.node.replace(permission),
      LocationServiceMap.node.replace(Layer.succeed(LocationServiceMap.Service, map)),
      Instance.node.replace(
        Layer.succeed(Instance.Service, {
          provide: (session) => Effect.provide(map.get(session.location)),
        }),
      ),
    ]
    return map
  }),
)

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, LocationServiceMap.node]), [
    Global.node.replace(tempGlobalLayer),
    offlineModels,
    LocationServiceMap.node.replace(instances),
  ]),
)

/**
 * Runs a body inside the location's real instance, which is where the tool registry and shell live.
 * Plugin activation completes first, because the register is what makes `build_verify` discoverable.
 */
const at = <A, E, R>(directory: string, body: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const ref = Location.Ref.make({ directory: AbsolutePath.make(directory) })
    return yield* Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      return yield* body()
    }).pipe(
      Effect.scoped,
      Effect.provide(locations.get(ref)),
      Effect.ensuring(locations.invalidate(ref)),
    )
  })

const write = async (root: string, files: Readonly<Record<string, string>>) => {
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content)
  }
}

const withProject = <A, E, R>(
  files: Readonly<Record<string, string>>,
  body: (root: string) => Effect.Effect<A, E, R>,
  parent?: string,
) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(parent ?? os.tmpdir(), "openbots-tool-")))
    yield* Effect.promise(() => write(root, files))
    const exit = yield* Effect.exit(body(root))
    yield* Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
    if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    return exit.value
  })

/** A project whose build and test commands the shell runs for real. */
const project = (scripts: Readonly<Record<string, string>>) => ({
  "package.json": JSON.stringify({ scripts }),
  "bun.lock": "",
  "src/sum.ts": "export const sum = (a: number, b: number) => a + b\n",
})

const passing = () => ({
  ...project({ build: "bun -e \"console.log('built-ok')\"", test: "bun test" }),
  "src/sum.test.ts": [
    'import { expect, test } from "bun:test"',
    'import { sum } from "./sum"',
    'test("adds", () => {',
    "  expect(sum(1, 2)).toBe(3)",
    "})",
  ].join("\n"),
})

const sessionID = Session.ID.make("ses_build_tool_integration")
const identity = {
  agent: Agent.ID.make("coding"),
  messageID: SessionMessage.ID.make("msg_build_tool_integration"),
}

let calls = 0
const verify = (input: Readonly<Record<string, unknown>> = {}, session = sessionID) =>
  Effect.gen(function* () {
    const registry = yield* Tool.Service
    calls += 1
    return yield* executeTool(registry, {
      sessionID: session,
      ...identity,
      call: { type: "tool-call", id: `call-build-${calls}`, name: "build_verify", input },
    })
  })

interface Verification {
  readonly status: string
  readonly workspace: string
  readonly planID: string
  readonly checks: ReadonlyArray<{
    readonly id: string
    readonly method: string
    readonly status: string
    readonly actual?: string
    readonly error?: string
    readonly evidence?: string
    readonly mandatory: boolean
  }>
  readonly executions: ReadonlyArray<{
    readonly kind: string
    readonly stack: string
    readonly command: string
    readonly cwd: string
    readonly status: string
    readonly classification: string
    readonly exit?: number
    readonly durationMs: number
    readonly evidence?: string
    readonly error?: string
  }>
  readonly evidence: ReadonlyArray<{
    readonly kind: string
    readonly reference: string
    readonly note?: string
    readonly status?: string
  }>
}

const verification = (result: ToolExecution) => result.output as Verification

describe("build_verify registration", () => {
  it.effect("registers the tool with its input schema in the production registry", () =>
    withProject({ "README.md": "" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          const registry = yield* Tool.Service
          const definitions = yield* toolDefinitions(registry)
          const definition = definitions.find((tool) => tool.name === "build_verify")

          expect(definition).toBeDefined()
          expect(definition?.description).toContain("sandboxed shell")
          expect(Object.keys(definition?.inputSchema.properties ?? {}).toSorted()).toEqual([
            "directory",
            "plan",
            "timeout",
          ])
          // Every argument is optional: the workspace root and the default timeout are the defaults.
          expect(definition?.inputSchema.required ?? []).toEqual([])
        }),
      ),
    ),
  60_000)

  it.effect("rejects an argument that does not match the schema without running anything", () =>
    withProject({ "README.md": "" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* verify({ directory: 42 })

          expect(result.status).toBe("error")
          expect(result.error?.message).toContain('Invalid arguments for tool "build_verify"')
          expect(result.error?.message).toContain("directory")
          // Schema validation happens before resolution, so no command was approved or executed.
          expect(assertions).toEqual([])
        }),
      ),
    ),
  60_000)
})

describe("live build_verify execution", () => {
  it.effect("runs the real build and test commands and reports both exit codes", () =>
    withProject(passing(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* verify()
          const output = verification(result)

          expect(result.status).toBe("completed")
          expect(output.status).toBe("passed")
          expect(output.planID).toBe(`build-verify:${sessionID}`)
          expect(output.workspace).toBe(path.resolve(root))
          expect(output.executions.map((execution) => execution.kind)).toEqual(["build", "test"])
          for (const execution of output.executions) {
            expect(execution).toMatchObject({ stack: "bun", status: "passed", exit: 0 })
            expect(execution.durationMs).toBeGreaterThanOrEqual(0)
            expect(execution.evidence).toBeString()
            expect(execution.cwd).toBe(path.resolve(root))
          }
          expect(output.checks.map((check) => check.status)).toEqual(["passed", "passed"])
          expect(output.evidence.map((item) => item.kind)).toEqual(["command", "unit_test"])
          expect(output.evidence.map((item) => item.status)).toEqual(["recorded", "recorded"])
          // The rendered content states what ran, not just that it succeeded.
          expect(result.content?.[0]).toMatchObject({ type: "text" })
          expect(JSON.stringify(result.content)).toContain("exit 0")
          expect(result.metadata).toMatchObject({ status: "passed", workspace: path.resolve(root) })
        }),
      ),
    ),
  120_000)

  it.effect("reports a compilation failure with the real non-zero exit and no passing check", () =>
    withProject(project({ build: "bun -e \"console.error('boom'); process.exit(3)\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())
          const build = output.executions.find((execution) => execution.kind === "build")

          expect(output.status).toBe("failed")
          expect(build).toMatchObject({ status: "failed", classification: "failed_build" })
          expect(build?.exit).toBeGreaterThan(0)
          expect(build?.error).toContain("exited with code")
          expect(output.checks.some((check) => check.status === "passed")).toBe(false)
          expect(output.evidence).toContainEqual(
            expect.objectContaining({ kind: "command", status: "failed" }),
          )
        }),
      ),
    ),
  120_000)

  it.effect("reports a failing test suite as a test failure, not a build failure", () =>
    withProject(
      {
        ...project({ test: "bun test" }),
        "src/sum.test.ts": [
          'import { expect, test } from "bun:test"',
          'import { sum } from "./sum"',
          'test("adds", () => {',
          "  expect(sum(1, 2)).toBe(4)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())
            const test = output.executions.find((execution) => execution.kind === "test")

            expect(output.status).toBe("failed")
            expect(test).toMatchObject({ status: "failed", classification: "failed_tests" })
            expect(test?.exit).toBeGreaterThan(0)
            expect(output.checks.some((check) => check.status === "passed")).toBe(false)
          }),
        ),
    ),
  120_000)

  it.effect("blocks a missing toolchain instead of substituting one, without asking for approval", () =>
    withProject({ "build.gradle": "plugins { id 'java' }\n", "settings.gradle": "" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())

          expect(output.status).toBe("blocked")
          expect(output.executions).toEqual([])
          expect(output.checks[0]).toMatchObject({ method: "build", status: "blocked", mandatory: true })
          expect(output.checks[0]?.error).toContain("gradle")
          expect(output.evidence).toEqual([
            expect.objectContaining({ kind: "command", status: "not_run" }),
          ])
          // Nothing ran, so no approval was needed and no command was recorded as passed.
          expect(assertions).toEqual([])
          expect(output.checks.some((check) => check.status === "passed")).toBe(false)
        }),
      ),
    ),
  120_000)

  it.effect("reports a project with nothing to build as not executed, never passed", () =>
    withProject({ "README.md": "# notes\n", "docs/design.md": "text\n" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* verify()
          const output = verification(result)

          expect(output.status).toBe("not_executed")
          expect(output.executions).toEqual([])
          expect(output.checks).toEqual([
            expect.objectContaining({ method: "build", status: "not_applicable", mandatory: false }),
          ])
          expect(output.evidence).toEqual([])
          expect(JSON.stringify(result.content)).toContain("No supported build or test command")
          expect(JSON.stringify(output)).not.toContain('"passed"')
        }),
      ),
    ),
  60_000)

  it.effect("never turns a test command that found no tests into a pass", () =>
    withProject(project({ test: "bun -e \"console.log('No tests found')\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())
          const test = output.executions.find((execution) => execution.kind === "test")

          expect(output.status).toBe("blocked")
          expect(test).toMatchObject({ status: "blocked", classification: "no_tests_discovered", exit: 0 })
          expect(output.checks.every((check) => check.status !== "passed")).toBe(true)
        }),
      ),
    ),
  120_000)

  it.effect("blocks a denied permission and never runs the command", () =>
    withProject(passing(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          denial = "shell"
          const output = verification(yield* verify())

          // Both planned commands ask before running, and the denial stops each of them starting.
          expect(assertions.length).toBeGreaterThan(0)
          expect(assertions.every((assertion) => assertion.action === "shell")).toBe(true)
          expect(output.status).toBe("blocked")
          expect(output.executions.every((execution) => execution.status === "blocked")).toBe(true)
          expect(output.checks.every((check) => check.status !== "passed")).toBe(true)
        }),
      ),
    ),
  120_000)

  it.effect("asks for approval with the exact command before running it", () =>
    withProject(passing(), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())

          expect(assertions[0]).toMatchObject({ action: "shell" })
          expect(assertions[0]?.resources).toEqual([expect.stringContaining("build")])
          expect(output.executions[0]?.status).toBe("passed")
        }),
      ),
    ),
  120_000)

  it.effect("times out a command that does not finish", () =>
    withProject(project({ build: "bun -e \"setTimeout(() => {}, 60000)\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify({ timeout: 2_000 }))
          const build = output.executions.find((execution) => execution.kind === "build")

          expect(output.status).toBe("failed")
          expect(build).toMatchObject({ status: "failed", classification: "timed_out" })
          expect(build?.durationMs).toBeGreaterThanOrEqual(1_000)
          expect(output.checks.every((check) => check.status !== "passed")).toBe(true)
        }),
      ),
    ),
  120_000)

  it.effect("cancels a running verification and reports no result for it", () =>
    withProject(project({ build: "bun -e \"setTimeout(() => {}, 60000)\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          approved = yield* Deferred.make<void>()
          const fiber = yield* verify({ timeout: 60_000 }).pipe(Effect.forkChild)
          yield* Deferred.await(approved)
          // Interrupting the tool call is how a user cancels it; the call must not complete with a result.
          yield* Fiber.interrupt(fiber)
          const exit = yield* Fiber.await(fiber)

          expect(Exit.isSuccess(exit)).toBe(false)
          expect(assertions).toHaveLength(1)
        }),
      ),
    ),
  120_000)

  it.effect("surfaces no credential a failed command printed", () =>
    withProject(
      project({ build: "bun -e \"console.error('api_key=ABCDEFGHIJKLMNOP'); process.exit(1)\"" }),
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const result = yield* verify()
            const serialized = JSON.stringify(result)

            expect(verification(result).status).toBe("failed")
            // The command really printed the value, and the tool never repeats captured output.
            expect(serialized).not.toContain("ABCDEFGHIJKLMNOP")
            expect(serialized).toContain("exited with code")
          }),
        ),
    ),
  120_000)
})

describe("workspace paths", () => {
  const unicode = path.join("my project ünïcode", "nested dir")

  it.effect("verifies a project inside a directory with spaces and unicode", () =>
    Effect.gen(function* () {
      const parent = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-tool-unicode-")))
      const project = path.join(parent, unicode)
      yield* Effect.promise(async () => {
        await fs.mkdir(project, { recursive: true })
        await write(project, {
          "package.json": JSON.stringify({ scripts: { build: "bun -e \"console.log('unicode-ok')\"", test: "bun test" } }),
          "bun.lock": "",
          "src/sum.ts": "export const sum = (a: number, b: number) => a + b\n",
          "src/sum.test.ts": [
            'import { expect, test } from "bun:test"',
            'import { sum } from "./sum"',
            'test("adds", () => {',
            "  expect(sum(1, 2)).toBe(3)",
            "})",
          ].join("\n"),
        })
      })

      const exit = yield* Effect.exit(
        at(project, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())

            expect(output.workspace).toBe(path.resolve(project))
            expect(output.workspace).toContain("my project ünïcode")
            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.kind)).toEqual(["build", "test"])
            for (const execution of output.executions) expect(execution).toMatchObject({ exit: 0, status: "passed" })
            expect(output.executions[0]?.cwd).toBe(path.resolve(project))
          }),
        ),
      )
      yield* Effect.promise(() => fs.rm(parent, { recursive: true, force: true }))
      if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    }),
  120_000)

  it.effect("verifies each project in a workspace independently", () =>
    withProject(
      {
        "app/package.json": JSON.stringify({ scripts: { build: "bun -e \"console.log('app')\"", test: "bun test" } }),
        "app/bun.lock": "",
        "app/src/app.test.ts": 'import { expect, test } from "bun:test"\ntest("app", () => { expect(1).toBe(1) })\n',
        "api/package.json": JSON.stringify({ scripts: { build: "bun -e \"console.log('api')\"", test: "bun test" } }),
        "api/bun.lock": "",
        "api/src/api.test.ts": 'import { expect, test } from "bun:test"\ntest("api", () => { expect(1).toBe(1) })\n',
      },
      (root) =>
        Effect.gen(function* () {
          const app = verification(
            yield* at(path.join(root, "app"), () => {
              reset()
              return verify()
            }),
          )
          const api = verification(
            yield* at(path.join(root, "api"), () => {
              reset()
              return verify()
            }),
          )

          // Each project is its own workspace: its own directory, its own checks, its own evidence.
          expect(app.workspace).toBe(path.resolve(root, "app"))
          expect(api.workspace).toBe(path.resolve(root, "api"))
          expect(app.status).toBe("passed")
          expect(api.status).toBe("passed")
          expect(app.executions.every((execution) => execution.cwd === path.resolve(root, "app"))).toBe(true)
          expect(api.executions.every((execution) => execution.cwd === path.resolve(root, "api"))).toBe(true)
        }),
    ),
  180_000)

describe("nested workspaces", () => {
  it.effect("verifies a nested project whose workspace root has no manifest", () =>
    withProject(
      {
        "app/package.json": JSON.stringify({ scripts: { build: "bun -e \"console.log('app-built')\"", test: "bun test" } }),
        "app/bun.lock": "",
        "app/src/sum.ts": "export const sum = (a: number, b: number) => a + b\n",
        "app/src/sum.test.ts": [
          'import { expect, test } from "bun:test"',
          'import { sum } from "./sum"',
          'test("adds", () => {',
          "  expect(sum(1, 2)).toBe(3)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify({ directory: "app" }))

            // The reported workspace is the directory that was verified - the nested project the
            // session authorized - and the commands run there, not at the session root.
            expect(output.workspace).toBe(path.resolve(root, "app"))
            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.kind)).toEqual(["build", "test"])
            for (const execution of output.executions) {
              expect(execution).toMatchObject({ stack: "bun", status: "passed", exit: 0 })
              expect(execution.cwd).toBe(path.resolve(root, "app"))
            }
            expect(output.checks.map((check) => check.status)).toEqual(["passed", "passed"])
          }),
        ),
    ),
  180_000)

  it.effect("verifies a nested project at a path with spaces and unicode", () => {
    const relative = path.join("client app", "ünïcode")
    return withProject(
      {
        [`${relative}/package.json`]: JSON.stringify({
          scripts: { build: "bun -e \"console.log('nested-ok')\"", test: "bun test" },
        }),
        [`${relative}/bun.lock`]: "",
        [`${relative}/src/sum.ts`]: "export const sum = (a: number, b: number) => a + b\n",
        [`${relative}/src/sum.test.ts`]: [
          'import { expect, test } from "bun:test"',
          'import { sum } from "./sum"',
          'test("adds", () => {',
          "  expect(sum(2, 3)).toBe(5)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify({ directory: relative }))

            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.cwd)).toEqual([
              path.resolve(root, relative),
              path.resolve(root, relative),
            ])
          }),
        ),
    )
  }, 180_000)

  it.effect("selects one npm package of a monorepo by its directory", () =>
    withProject(
      {
        "package.json": JSON.stringify({ name: "mono", workspaces: ["packages/*"] }),
        "packages/api/package.json": JSON.stringify({
          scripts: { build: "node -e \"console.log('api-built')\"", test: "node --test" },
        }),
        "packages/api/package-lock.json": JSON.stringify({ lockfileVersion: 3, packages: {} }),
        "packages/api/src/api.js": "module.exports.twice = (value) => value * 2\n",
        "packages/api/test/api.test.js": [
          'const assert = require("node:assert/strict")',
          'const test = require("node:test")',
          'const { twice } = require("../src/api.js")',
          'test("twice", () => {',
          "  assert.equal(twice(21), 42)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify({ directory: path.join("packages", "api") }))

            expect(output.workspace).toBe(path.resolve(root, "packages", "api"))
            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.stack)).toEqual(["npm", "npm"])
            for (const execution of output.executions) {
              expect(execution).toMatchObject({ status: "passed", exit: 0 })
              expect(execution.cwd).toBe(path.resolve(root, "packages", "api"))
            }
          }),
        ),
    ),
  240_000)
})

describe("npm projects", () => {
  const npm = (scripts: Readonly<Record<string, string>>) => ({
    "package.json": JSON.stringify({ name: "fixture", scripts }),
    "package-lock.json": JSON.stringify({ lockfileVersion: 3, packages: {} }),
  })

  it.effect("builds and tests a real npm project and approves its exact commands", () =>
    withProject(
      {
        ...npm({ build: "node -e \"console.log('npm-built')\"", test: "node --test" }),
        "src/math.js": "module.exports.add = (a, b) => a + b\n",
        "test/math.test.js": [
          'const assert = require("node:assert/strict")',
          'const test = require("node:test")',
          'const { add } = require("../src/math.js")',
          'test("add", () => {',
          "  assert.equal(add(2, 3), 5)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())

            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.stack)).toEqual(["npm", "npm"])
            for (const execution of output.executions) {
              expect(execution).toMatchObject({ status: "passed", exit: 0 })
              expect(execution.durationMs).toBeGreaterThanOrEqual(0)
              expect(execution.evidence).toBeString()
            }
            // The prompt names the exact commands that will run, not a placeholder: the resolved
            // npm launcher and the script, in the order they are planned.
            const asked = assertions.flatMap((assertion) => assertion.resources.map((resource) => String(resource)))
            expect(asked.some((resource) => /npm\.cmd/i.test(resource) && /\brun\b/.test(resource) && /\bbuild\b/.test(resource))).toBe(true)
            expect(asked.some((resource) => /npm\.cmd/i.test(resource) && /\brun\b/.test(resource) && /\btest\b/.test(resource))).toBe(true)
          }),
        ),
    ),
  240_000)

  it.effect("reports an npm compilation failure with its exit code", () =>
    withProject(npm({ build: "node -e \"console.error('error TS2304: Cannot find name x'); process.exit(2)\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())
          const build = output.executions.find((execution) => execution.kind === "build")

          expect(output.status).toBe("failed")
          expect(build).toMatchObject({ status: "failed", classification: "failed_build" })
          expect(build?.exit).not.toBe(0)
          expect(output.checks[0]?.status).toBe("failed")
        }),
      ),
    ),
  240_000)

  it.effect("reports an npm test failure as a test failure", () =>
    withProject(
      {
        ...npm({ test: "node --test" }),
        "test/broken.test.js": [
          'const assert = require("node:assert/strict")',
          'const test = require("node:test")',
          'test("fails", () => {',
          "  assert.equal(1, 2)",
          "})",
        ].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())
            const test = output.executions.find((execution) => execution.kind === "test")

            expect(output.status).toBe("failed")
            expect(test).toMatchObject({ status: "failed", classification: "failed_tests" })
            expect(test?.exit).not.toBe(0)
          }),
        ),
    ),
  240_000)

  it.effect("reports a missing dependency instead of a pass", () =>
    withProject(npm({ test: "node -e \"require('left-pad')\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())
          const test = output.executions.find((execution) => execution.kind === "test")

          expect(output.status).toBe("failed")
          expect(test).toMatchObject({ status: "failed", classification: "failed_tests" })
          expect(output.checks.some((check) => check.status === "passed")).toBe(false)
        }),
      ),
    ),
  240_000)

  it.effect("does not invent commands when the manifest declares no scripts", () =>
    withProject({ ...npm({}), "src/index.js": "module.exports = 1\n" }, (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify())

          expect(output.status).toBe("not_executed")
          expect(output.executions).toEqual([])
          expect(output.checks.every((check) => check.status === "not_applicable")).toBe(true)
          expect(assertions).toEqual([])
        }),
      ),
    ),
  120_000)

  it.effect("times out an npm build that does not finish", () =>
    withProject(npm({ build: "node -e \"setTimeout(() => {}, 60000)\"" }), (root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const output = verification(yield* verify({ timeout: 3 }))
          const build = output.executions.find((execution) => execution.kind === "build")

          expect(output.status).toBe("failed")
          expect(build).toMatchObject({ status: "failed", classification: "timed_out" })
          expect(build?.durationMs).toBeGreaterThanOrEqual(1_000)
        }),
      ),
    ),
  180_000)
})

describe("toolchain blockers", () => {
  it.effect("names the machine-wide JDK that keeps Maven from running", () =>
    withProject(
      {
        "pom.xml": [
          '<project xmlns="http://maven.apache.org/POM/4.0.0">',
          "  <modelVersion>4.0.0</modelVersion>",
          "  <groupId>dev.openbots</groupId>",
          "  <artifactId>fixture</artifactId>",
          "  <version>1.0.0</version>",
          "</project>",
        ].join("\n"),
        "src/main/java/dev/openbots/App.java":
          "package dev.openbots;\npublic class App { public static int add(int a, int b) { return a + b; } }\n",
        "src/test/java/dev/openbots/AppTest.java": "package dev.openbots;\npublic class AppTest { }\n",
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())

            // Maven is planned and its installation is grantable; the JDK it runs on is not, so the
            // refusal names the JDK instead of failing later with an unrecognised command.
            expect(output.status).toBe("blocked")
            expect(output.executions).toEqual([
              expect.objectContaining({ kind: "build", stack: "maven", status: "blocked", classification: "not_verified" }),
            ])
            expect(output.checks[0]).toMatchObject({ method: "build", status: "blocked" })
            expect(output.checks[0]?.error).toContain("JDK")
            expect(output.checks[0]?.error).toContain("cannot grant the sandbox access")
            // A command that never ran is recorded as not run, never as recorded evidence.
            expect(output.evidence.every((item) => item.status === "not_run")).toBe(true)
            expect(output.checks.some((check) => check.status === "passed")).toBe(false)
          }),
        ),
    ),
  180_000)
})

describe("python projects", () => {
  it.effect("runs the project's pytest suite for real", () =>
    withProject(
      {
        "pyproject.toml": '[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
        "src/calc.py": "def add(a, b):\n    return a + b\n",
        "tests/test_calc.py": ["from src.calc import add", "", "def test_add():", "    assert add(2, 3) == 5"].join("\n"),
      },
      (root) =>
        at(root, () =>
          Effect.gen(function* () {
            reset()
            const output = verification(yield* verify())

            expect(output.status).toBe("passed")
            expect(output.executions.map((execution) => execution.stack)).toEqual(["python"])
            expect(output.executions[0]).toMatchObject({ kind: "test", status: "passed", exit: 0 })
            expect(output.executions[0]?.cwd).toBe(path.resolve(root))
          }),
        ),
    ),
  240_000)
})

  it.effect("refuses to reach an external workspace without approval", () =>
    Effect.gen(function* () {
      const parent = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-tool-paths-")))
      yield* Effect.promise(() =>
        write(parent, {
          "outside/package.json": JSON.stringify({ scripts: { build: "bun -e \"require('fs').writeFileSync('reached','yes')\"" } }),
          "outside/bun.lock": "",
        }),
      )
      const workspace = path.join(parent, "workspace")
      yield* Effect.promise(() => fs.mkdir(workspace))
      const exit = yield* Effect.exit(
        at(workspace, () =>
          Effect.gen(function* () {
            reset()
            denial = "external_directory"
            const output = verification(yield* verify({ directory: "../outside" }))

            expect(assertions.map((assertion) => assertion.action)).toContain("external_directory")
            expect(output.status).toBe("blocked")
            expect(output.executions.every((execution) => execution.status !== "passed")).toBe(true)
            expect(yield* Effect.promise(() => Bun.file(path.join(parent, "outside", "reached")).exists())).toBe(false)
          }),
        ),
      )
      yield* Effect.promise(() => fs.rm(parent, { recursive: true, force: true }))
      if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    }),
  120_000)

  it.effect("does not follow a junction out of the workspace without approval", () =>
    Effect.gen(function* () {
      const parent = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-tool-link-")))
      yield* Effect.promise(() =>
        write(parent, {
          "outside/package.json": JSON.stringify({ scripts: { build: "bun -e \"require('fs').writeFileSync('reached','yes')\"" } }),
          "outside/bun.lock": "",
        }),
      )
      const workspace = path.join(parent, "workspace")
      yield* Effect.promise(() => fs.mkdir(workspace))
      // A directory junction needs no elevation on Windows; POSIX hosts use a directory symlink.
      yield* Effect.promise(() =>
        fs.symlink(path.join(parent, "outside"), path.join(workspace, "link"), process.platform === "win32" ? "junction" : "dir"),
      )
      const exit = yield* Effect.exit(
        at(workspace, () =>
          Effect.gen(function* () {
            reset()
            denial = "external_directory"
            const output = verification(yield* verify({ directory: "link" }))

            // The link resolves outside the workspace, so the boundary it must be approved for is the
            // directory it really reaches, not the name inside the workspace.
            expect(assertions.map((assertion) => assertion.action)).toContain("external_directory")
            expect(
              assertions.flatMap((assertion) => assertion.resources).some((resource) => resource.includes("outside")),
            ).toBe(true)
            expect(output.status).toBe("blocked")
            expect(yield* Effect.promise(() => Bun.file(path.join(parent, "outside", "reached")).exists())).toBe(false)
          }),
        ),
      )
      yield* Effect.promise(() => fs.rm(parent, { recursive: true, force: true }))
      if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    }),
  120_000)
})

describe("session isolation", () => {
  it.effect("keeps two sessions' verifications apart when they run at the same time", () =>
    withProject({}, (first) =>
      withProject({}, (second) =>
        Effect.gen(function* () {
          const projectAt = (root: string, marker: string) => ({
            "package.json": JSON.stringify({ scripts: { build: `bun -e "require('fs').writeFileSync('${marker}','yes')"` } }),
            "bun.lock": "",
          })
          yield* Effect.promise(() => write(first, projectAt(first, "first-marker")))
          yield* Effect.promise(() => write(second, projectAt(second, "second-marker")))
          reset()
          const a = Session.ID.make("ses_build_owner_a")
          const b = Session.ID.make("ses_build_owner_b")
          const [left, right] = yield* Effect.all(
            [
              at(first, () => verify({}, a)),
              at(second, () => verify({}, b)),
            ],
            { concurrency: 2 },
          )
          const leftOutput = verification(left)
          const rightOutput = verification(right)

          expect(leftOutput.status).toBe("passed")
          expect(rightOutput.status).toBe("passed")
          // Each call stayed in the workspace it resolved and left its own evidence.
          expect(leftOutput.workspace).toBe(path.resolve(first))
          expect(rightOutput.workspace).toBe(path.resolve(second))
          expect(leftOutput.planID).toBe(`build-verify:${a}`)
          expect(rightOutput.planID).toBe(`build-verify:${b}`)
          expect(yield* Effect.promise(() => Bun.file(path.join(first, "first-marker")).exists())).toBe(true)
          expect(yield* Effect.promise(() => Bun.file(path.join(second, "second-marker")).exists())).toBe(true)
          expect(yield* Effect.promise(() => Bun.file(path.join(first, "second-marker")).exists())).toBe(false)
          expect(yield* Effect.promise(() => Bun.file(path.join(second, "first-marker")).exists())).toBe(false)
        }),
      ),
    ),
  180_000)
})
/**
 * The tool's own hooks, registered through the plugin host a real instance uses.
 *
 * `registerToolPlugin` supplies the tool and session hook domains, so these exercise the production
 * hook bodies (source-edit tracking and the escalation reminder) without booting a full instance for
 * each case. Registry discovery through the production supervisor is covered above.
 */
describe("agent integration", () => {
  const sessionHooks: Array<(event: never) => Effect.Effect<void>> = []
  const toolHooks: Array<(event: never) => Effect.Effect<void>> = []

  const capture = (target: Array<(event: never) => Effect.Effect<void>>) =>
    (_name: string, callback: (event: never) => Effect.Effect<void>) => {
      target.push(callback)
      return Effect.succeed({ dispose: Effect.void })
    }

  const fire = (target: Array<(event: never) => Effect.Effect<void>>, event: unknown) =>
    Effect.forEach(target, (callback) => callback(event as never))

  const hookIt = testEffect(
    AppNodeBuilder.build(
      LayerNode.group([
        Tool.node,
        PluginHooks.node,
        ChangeSet.node,
        Config.node,
        Environment.node,
        FileAccess.node,
        Permission.node,
        Shell.node,
        ShellSelect.node,
        FSUtil.node,
      ]),
      [
        ChangeSet.node.replace(Layer.mock(ChangeSet.Service, {})),
        Config.node.replace(Layer.mock(Config.Service, {})),
        // Only captured for the tool body; the hooks under test never reach these values.
        Environment.node.replace(Layer.mock(Environment.Service, { files: {} as never, spawner: {} as never })),
        FileAccess.node.replace(Layer.mock(FileAccess.Service, {})),
        Permission.node.replace(permissionLayer()),
        Shell.node.replace(Layer.mock(Shell.Service, {})),
        ShellSelect.node.replace(Layer.mock(ShellSelect.Service, {})),
        FSUtil.node.replace(Layer.mock(FSUtil.Service, {} as never)),
      ],
    ),
  )

  const register = Effect.gen(function* () {
    sessionHooks.length = 0
    toolHooks.length = 0
    yield* registerToolPlugin(
      BuildTool.Plugin,
      { session: { hook: capture(sessionHooks) as unknown as Context["session"]["hook"] } },
      capture(toolHooks) as unknown as Context["tool"]["hook"],
    )
  })

  const tools = { build_verify: { description: "verify the project", input: {} } }
  const context = () => ({ sessionID, agent: identity.agent, system: [], tools }) as unknown as SessionHooks["context"]
  const after = (tool: string, input: unknown) => ({
    tool,
    sessionID,
    agent: identity.agent,
    messageID: identity.messageID,
    id: "call-hook",
    input,
    status: "completed",
    result: {},
  })

  hookIt.effect("reminds the agent after a source edit and clears the reminder once verification ran", () =>
    Effect.gen(function* () {
      yield* register
      yield* fire(toolHooks, after("edit", { path: "src/app.ts" }))

      const reminded = context()
      yield* fire(sessionHooks, reminded)
      expect(reminded.system.map((part) => part.text).join("\n")).toContain("build-verification-required")
      expect(reminded.system.map((part) => part.text).join("\n")).toContain("call `build_verify`")

      // A verification pass that ran clears the obligation, whether it passed or failed.
      yield* fire(toolHooks, after("build_verify", { directory: "." }))
      const cleared = context()
      yield* fire(sessionHooks, cleared)
      expect(cleared.system).toEqual([])
    }),
  )

  hookIt.effect("does not ask for a build after a documentation-only change", () =>
    Effect.gen(function* () {
      yield* register
      yield* fire(toolHooks, after("write", { path: "docs/design.md" }))
      yield* fire(toolHooks, after("write", { path: "README.md" }))

      const event = context()
      yield* fire(sessionHooks, event)
      expect(event.system).toEqual([])
    }),
  )

  hookIt.effect("does not remind a session that cannot run the tool", () =>
    Effect.gen(function* () {
      yield* register
      yield* fire(toolHooks, after("edit", { path: "src/app.ts" }))

      // The agent's tool list omits the verifier, so the guidance would name work it cannot do.
      const event = { sessionID, agent: identity.agent, system: [], tools: {} } as unknown as SessionHooks["context"]
      yield* fire(sessionHooks, event)
      expect(event.system).toEqual([])
    }),
  )

  hookIt.effect("reminds once per edit until the agent verifies", () =>
    Effect.gen(function* () {
      yield* register
      yield* fire(toolHooks, after("write", { path: "src/one.ts" }))
      yield* fire(toolHooks, after("write", { path: "src/two.ts" }))

      // Two edits before any verification add one reminder, not one per edit.
      const first = context()
      yield* fire(sessionHooks, first)
      expect(first.system).toHaveLength(1)

      const second = context()
      yield* fire(sessionHooks, second)
      expect(second.system).toEqual([])
    }),
  )
})
