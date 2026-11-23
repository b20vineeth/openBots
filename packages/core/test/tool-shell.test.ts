import fs from "fs/promises"
import { existsSync, realpathSync, watch } from "node:fs"
import os from "os"
import path from "path"
import { describe, expect } from "bun:test"
import { Cause, Deferred, Duration, Effect, Exit, Fiber, Layer, Queue, Scope, Stream } from "effect"
import { Money } from "@openbots/schema/money"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeGlobalNode, makeLocationNode } from "@openbots/util/effect/app-node"
import { filesystem } from "@openbots/util/effect/app-node-platform"
import { Database } from "@openbots/core/database/database"
import { Bus } from "@openbots/core/bus"
import { ChangeSet } from "@openbots/core/change-set"
import { Config } from "@openbots/core/config"
import { Environment } from "@openbots/core/environment/index"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { Location } from "@openbots/core/location"
import { FileAccess } from "@openbots/core/file-access"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Model } from "@openbots/core/model"
import { Provider } from "@openbots/core/provider"
import { AbsolutePath } from "@openbots/core/schema"
import { Agent } from "@openbots/core/agent"
import { Job } from "@openbots/core/job"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionStore } from "@openbots/core/session/store"
import { Permission } from "@openbots/core/permission"
import { PermissionSaved } from "@openbots/core/permission/saved"
import { Plugin } from "@openbots/core/plugin"
import { PluginSupervisor } from "@openbots/core/plugin/supervisor"
import { WindowsSandboxDriver } from "@openbots/core/filesystem/windows-driver"
import { Sandbox } from "@openbots/core/sandbox"
import { Shell } from "@openbots/core/shell"
import { ShellSelect } from "@openbots/core/shell/select"
import { SandboxShell } from "@openbots/core/shell/sandbox"
import { ID } from "@openbots/schema/shell"
import { ShellTool } from "@openbots/core/tool/plugin/shell"
import { ToolOutput } from "@openbots/core/tool-output"
import { Tool } from "@openbots/core/tool"
import { tmpdir, tmpdirScoped } from "./fixture/tmpdir"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { Expected } from "./lib/session-message"
import { toolIdentity, executeTool, registerToolPlugin, toolDefinitions } from "./lib/tool"

const sessionID = Session.ID.make("ses_shell_tool_test")
const sessionModel = Model.Ref.make({ id: Model.ID.make("test"), providerID: Provider.ID.make("test") })
const assertions: Permission.AssertInput[] = []
let denyAction: string | undefined
let afterPermission = (_input: Permission.AssertInput): Effect.Effect<void> => Effect.void

const permission = permissionLayer({
  assert: (input) =>
    Effect.sync(() => assertions.push(input)).pipe(
      Effect.andThen(Effect.suspend(() => afterPermission(input))),
      Effect.andThen(
        input.action === denyAction
          ? Effect.fail(
              new Permission.BlockedError({
                rules: [],
                permission: input.action,
                resources: input.resources,
              }),
            )
          : Effect.void,
      ),
    ),
})

const reset = () => {
  assertions.length = 0
  denyAction = undefined
  afterPermission = () => Effect.void
}

const executionNode = makeGlobalNode({
  service: SessionExecution.Service,
  layer: Layer.effect(
    SessionExecution.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const store = yield* SessionStore.Service
      const complete = Effect.fn("ShellTest.complete")(function* (id: Session.ID) {
        const session = yield* store.get(id)
        if (!session) return
        const assistantMessageID = SessionMessage.ID.create()
        yield* bus.publish(SessionEvent.Step.Started, {
          sessionID: id,
          assistantMessageID,
          agent: session.agent ?? Agent.ID.make("code"),
          model: sessionModel,
          started: 0,
        })
        yield* bus.publish(SessionEvent.Text.Started, {
          sessionID: id,
          assistantMessageID,
          ordinal: 0,
        })
        yield* bus.publish(SessionEvent.Text.Ended, {
          sessionID: id,
          assistantMessageID,
          ordinal: 0,
          text: "ok",
        })
        yield* bus.publish(SessionEvent.Step.Ended, {
          sessionID: id,
          assistantMessageID,
          finish: "stop",
          cost: Money.USD.zero,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        })
      })
      return SessionExecution.Service.of({
        active: Effect.succeed(new Set()),
        isActive: () => Effect.succeed(false),
        resume: complete,
        wake: () => Effect.void,
        interrupt: () => Effect.succeed(false),
        awaitIdle: (id) => complete(id).pipe(Effect.exit, Effect.asVoid),
      })
    }),
  ),
  deps: [Bus.node, SessionStore.node],
})

const shellPluginSupervisor = makeLocationNode({
  name: "test/shell-plugins",
  layer: Layer.effectDiscard(registerToolPlugin(ShellTool.Plugin)),
  deps: [
    ChangeSet.node,
    Config.node,
    Environment.node,
    FileAccess.node,
    Permission.node,
    Session.node,
    Job.node,
    Shell.node,
    ShellSelect.node,
    Tool.node,
  ],
})

const nodes = LayerNode.group([
  Database.node,
  Bus.node,
  Job.node,
  Session.node,
  SessionExecution.node,
  LocationServiceMap.node,
  filesystem,
  FSUtil.node,
  Global.node,
  Sandbox.node,
])
const replacements = [
  SessionExecution.node.replace(executionNode),
  Permission.node.replace(permission),
  Global.node.replace(tempGlobalLayer),
  offlineModels,
] satisfies LayerNode.Replacements
const productionIt = testEffect(AppNodeBuilder.build(nodes, replacements))
const it = testEffect(
  AppNodeBuilder.build(nodes, [...replacements, PluginSupervisor.node.replace(shellPluginSupervisor)]),
)
const permissionIt = testEffect(
  AppNodeBuilder.build(LayerNode.group([nodes, PermissionSaved.node]), [
    SessionExecution.node.replace(executionNode),
    Global.node.replace(tempGlobalLayer),
    PluginSupervisor.node.replace(shellPluginSupervisor),
    offlineModels,
  ]),
)

const call = (input: typeof ShellTool.Input.Type, id = "call-shell") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name: "shell", input },
})

const isWindows = process.platform === "win32"
// A confined Windows PowerShell runs in ConstrainedLanguage, where .NET member access such as
// `[Console]::Out.Write` is refused. These fixtures therefore produce the same exact bytes through
// `Write-Host -NoNewline` (stdout) and cmd's `set /p` (stderr, which PowerShell can only address
// through a .NET call). Fixture compatibility, not confinement, is what changed here.
const cwdCommand = isWindows ? "(Get-Location).Path; Start-Sleep -Milliseconds 100" : "pwd"
const helloCommand = isWindows ? "Write-Host -NoNewline 'hello'; Start-Sleep -Milliseconds 100" : "printf hello"
// `1>&2` is reserved in Windows PowerShell 5.1, so stderr goes through cmd's `set /p`, which also
// writes without a trailing newline.
const stderrCommand = isWindows
  ? 'cmd /c "1>&2 (echo|set /p=stderr only)"; Start-Sleep -Milliseconds 100'
  : "printf 'stderr only' >&2"
const mixedOutputCommand = isWindows
  ? "Write-Host -NoNewline 'stdout'; Start-Sleep -Milliseconds 50; cmd /c \"1>&2 (echo|set /p=stderr)\"; Start-Sleep -Milliseconds 100"
  : "printf stdout; sleep 0.05; printf stderr >&2"
const idleCommand = isWindows ? "Start-Sleep -Seconds 60" : "sleep 60"
const bodyExitCommand = isWindows
  ? "Write-Host -NoNewline 'body'; Start-Sleep -Milliseconds 100; exit 7"
  : "printf body && exit 7"
const overflowCommand = (bytes: number) =>
  isWindows
    ? `Write-Host -NoNewline ('output-start' + ('x' * ${bytes}) + 'output-end'); Start-Sleep -Milliseconds 100`
    : `printf output-start; head -c ${bytes} /dev/zero | tr '\\0' 'x'; printf output-end`
const lineOverflowCommand = isWindows
  ? "Write-Output 'one'; Write-Output 'two'; Write-Output 'three'"
  : "printf 'one\\ntwo\\nthree'"
const progressOverflowCommand = (bytes: number, release: string) =>
  isWindows
    ? `Write-Host -NoNewline ('x' * ${bytes}); while (!(Test-Path -LiteralPath '${release}')) { Start-Sleep -Milliseconds 50 }`
    : `head -c ${bytes} /dev/zero | tr '\\0' 'x'; while [ ! -e '${release}' ]; do sleep 0.05; done`

const withSession = <A, E, R>(directory: string, body: (registry: Tool.Interface) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const location = Location.Ref.make({ directory: AbsolutePath.make(directory) })
    yield* sessions.create({
      id: sessionID,
      title: "shell test",
      location,
      model: sessionModel,
    })
    const locations = yield* LocationServiceMap.Service
    const locationLayer = locations.get(location)
    return yield* Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      const registry = yield* Tool.Service
      return yield* body(registry)
    }).pipe(Effect.provide(locationLayer), Effect.ensuring(locations.invalidate(location)))
  })

const withScanner = <A, E, R>(
  portable: boolean,
  body: (registry: Tool.Interface, fixture: { active: string; outside: string }) => Effect.Effect<A, E, R>,
  shell = "sh",
) =>
  Effect.acquireUseRelease(
    Effect.promise(() => tmpdir()),
    (tmp) =>
      Effect.gen(function* () {
        const fixture = { active: path.join(tmp.path, "active"), outside: path.join(tmp.path, "outside") }
        yield* Effect.promise(() => Promise.all([fs.mkdir(fixture.active), fs.mkdir(fixture.outside)]))
        yield* Effect.promise(() =>
          Bun.write(
            path.join(fixture.active, "openbots.json"),
            JSON.stringify({ experimental: { portable_shell_scanner: portable } }),
          ),
        )
        return yield* withSession(fixture.active, (registry) =>
          Effect.gen(function* () {
            const selection = yield* ShellSelect.Service
            yield* selection.transform((editor) => editor.configure(shell))
            const agents = yield* Agent.Service
            yield* agents.transform((editor) =>
              editor.update(toolIdentity.agent, (agent) => {
                agent.permissions = []
              }),
            )
            return yield* body(registry, fixture)
          }),
        )
      }),
    (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
  )

const runPermissionCommand = (
  registry: Tool.Interface,
  command: string,
  marker: string,
  replies: ReadonlyArray<Permission.Reply>,
) =>
  Effect.gen(function* () {
    const permission = yield* Permission.Service
    const bus = yield* Bus.Service
    const queue = yield* Queue.unbounded<Permission.Request>()
    yield* bus.subscribe(Permission.Event.Asked).pipe(
      Stream.runForEach((event) => Queue.offer(queue, event.data)),
      Effect.forkScoped({ startImmediately: true }),
    )
    const execution = yield* executeTool(registry, call({ command }, `call-${Permission.ID.create()}`)).pipe(
      Effect.forkScoped,
    )
    const requests = yield* Effect.forEach(replies, (reply) =>
      Effect.gen(function* () {
        const request = yield* Queue.take(queue)
        expect(yield* permission.forSession(sessionID)).toEqual([request])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
        yield* permission.reply({ requestID: request.id, reply })
        return request
      }),
    )
    const exit = yield* Fiber.await(execution)
    expect(yield* permission.list()).toEqual([])
    expect(yield* Queue.size(queue)).toBe(0)
    return { exit, requests }
    // A confined execution pays launcher startup on every command, so this budget covers two
    // confined runs plus their permission round-trips rather than an ordinary spawn.
  }).pipe(Effect.scoped, Effect.timeout(Duration.seconds(15)))

// Directory cases still document inherited limitations; fixed scanner cases require matching behavior.
describe("ShellTool scanner permissions", () => {
  const test = isWindows || !Bun.which("sh") ? permissionIt.live.skip : permissionIt.live
  for (const portable of [false, true]) {
    const scanner = portable ? "native" : "legacy"

    test(`${scanner}: declarations reuse approvals while substitutions retain reject/once/always behavior`, () =>
      withScanner(portable, (registry, fixture) =>
        Effect.gen(function* () {
          const saved = yield* PermissionSaved.Service
          const location = yield* Location.Service
          yield* saved.add({ projectID: location.project.id, action: "shell", resources: ["printf *"] })
          const marker = path.join(fixture.active, "marker")
          const approved = yield* runPermissionCommand(
            registry,
            "export SCAN_TEST=hello; unset SCAN_TEST; printf hello > marker",
            marker,
            [],
          )
          expect(approved.requests).toEqual([])
          expect(approved.exit).toMatchObject({
            _tag: "Success",
            value: { status: "completed", metadata: { exit: 0 } },
          })
          expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("hello")
          expect((yield* saved.list()).map((item) => item.resource)).toEqual(["printf *"])

          yield* Effect.forEach(yield* saved.list(), (item) => saved.remove(item.id))
          const command = 'export SCAN_TEST=$(printf hello); printf %s "$SCAN_TEST" > marker'
          const prompts: Permission.Request[] = []
          for (const reply of ["reject", "once", "always", undefined] as const) {
            yield* Effect.promise(() => fs.rm(marker, { force: true }))
            const result = yield* runPermissionCommand(registry, command, marker, reply ? [reply] : [])
            prompts.push(...result.requests)
            if (reply === "reject") {
              expect(Exit.isFailure(result.exit)).toBe(true)
              if (Exit.isFailure(result.exit))
                expect(
                  result.exit.cause.reasons.some(
                    (reason) => Cause.isDieReason(reason) && reason.defect instanceof Permission.DeclinedError,
                  ),
                ).toBe(true)
              expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
              continue
            }
            expect(result.exit).toMatchObject({
              _tag: "Success",
              value: { status: "completed", metadata: { exit: 0 } },
            })
            expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("hello")
            if (reply === "once") expect(yield* saved.list()).toEqual([])
          }
          expect(prompts).toHaveLength(3)
          for (const request of prompts) {
            expect(request).toMatchObject({
              action: "shell",
              resources: ["printf hello", 'printf %s "$SCAN_TEST" > marker'],
              save: ["printf *", "printf *"],
            })
          }
          expect((yield* saved.list()).map((item) => item.resource)).toEqual(["printf *"])

          const agents = yield* Agent.Service
          yield* agents.transform((editor) =>
            editor.update(toolIdentity.agent, (agent) => {
              agent.permissions = [{ action: "shell", resource: "printf hello", effect: "deny" }]
            }),
          )
          yield* Effect.promise(() => fs.rm(marker))
          const denied = yield* runPermissionCommand(registry, command, marker, [])
          expect(denied.exit).toMatchObject({
            _tag: "Success",
            value: { status: "error", error: { message: expect.stringContaining("Permission denied: shell") } },
          })
          expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
        }),
      ))

    test(`${scanner}: pipeline redirect preserves exact approval and denial despite broad saved approval`, () =>
      withScanner(portable, (registry, fixture) =>
        Effect.gen(function* () {
          const saved = yield* PermissionSaved.Service
          const location = yield* Location.Service
          yield* saved.add({ projectID: location.project.id, action: "shell", resources: ["printf hello", "cat"] })
          const marker = path.join(fixture.active, "marker")
          const command = "printf hello | cat > marker"
          const exact = yield* runPermissionCommand(registry, command, marker, [])
          expect(exact.requests).toEqual([])
          expect(exact.exit).toMatchObject({ _tag: "Success", value: { status: "completed", metadata: { exit: 0 } } })
          expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("hello")

          yield* saved.add({ projectID: location.project.id, action: "shell", resources: ["printf *", "cat *"] })
          yield* Effect.promise(() => fs.rm(marker))
          const broad = yield* runPermissionCommand(registry, command, marker, [])
          expect(broad.requests).toEqual([])
          expect(broad.exit).toMatchObject({ _tag: "Success", value: { status: "completed", metadata: { exit: 0 } } })
          expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("hello")

          const agents = yield* Agent.Service
          yield* agents.transform((editor) =>
            editor.update(toolIdentity.agent, (agent) => {
              agent.permissions = [{ action: "shell", resource: "cat", effect: "deny" }]
            }),
          )
          yield* Effect.promise(() => fs.rm(marker))
          const denied = yield* runPermissionCommand(registry, command, marker, [])
          expect(denied.requests).toEqual([])
          expect(denied.exit).toMatchObject({
            _tag: "Success",
            value: { status: "error", error: { message: expect.stringContaining("Permission denied: shell") } },
          })
          expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
        }),
      ))

    test(`${scanner}: external-directory rejection stops execution before a workspace marker is written`, () =>
      withScanner(portable, (registry, fixture) =>
        Effect.gen(function* () {
          const agents = yield* Agent.Service
          yield* agents.transform((editor) =>
            editor.update(toolIdentity.agent, (agent) => {
              agent.permissions = [{ action: "shell", resource: "*", effect: "allow" }]
            }),
          )
          const marker = path.join(fixture.active, "marker")
          const command = `cd '${fixture.outside}' && pwd -P && printf reached > '${marker}'`
          for (const reply of ["reject", "once"] as const) {
            const result = yield* runPermissionCommand(registry, command, marker, [reply])
            expect(result.requests).toMatchObject([
              { action: "external_directory", resources: [path.join(fixture.outside, "*")] },
            ])
            if (reply === "reject") {
              expect(Exit.isFailure(result.exit)).toBe(true)
              if (Exit.isFailure(result.exit))
                expect(
                  result.exit.cause.reasons.some(
                    (reason) => Cause.isDieReason(reason) && reason.defect instanceof Permission.DeclinedError,
                  ),
                ).toBe(true)
              expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
              continue
            }
            expect(result.exit).toMatchObject({
              _tag: "Success",
              value: {
                status: "completed",
                metadata: { exit: 0 },
                content: [{ type: "text", text: `${fixture.outside}\n` }],
              },
            })
            expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("reached")
          }
        }),
      ))

    test(`${scanner}: a numeric symlink operand still reaches outside without an external-directory prompt`, () =>
      withScanner(portable, (registry, fixture) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.symlink(fixture.outside, path.join(fixture.active, "123")))
          const agents = yield* Agent.Service
          yield* agents.transform((editor) =>
            editor.update(toolIdentity.agent, (agent) => {
              agent.permissions = [
                { action: "shell", resource: "*", effect: "allow" },
                { action: "external_directory", resource: "*", effect: "deny" },
              ]
            }),
          )
          const marker = path.join(fixture.active, "marker")
          const result = yield* runPermissionCommand(
            registry,
            `cd 123 && pwd -P && printf reached > '${marker}'`,
            marker,
            [],
          )
          expect(result.requests).toEqual([])
          expect(result.exit).toMatchObject({
            _tag: "Success",
            value: {
              status: "completed",
              metadata: { exit: 0 },
              content: [{ type: "text", text: `${fixture.outside}\n` }],
            },
          })
          expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("reached")
        }),
      ))

    test(`${scanner}: a continued directory operand asks for the wrong path and misses the destination deny`, () =>
      withScanner(portable, (registry, fixture) =>
        Effect.gen(function* () {
          const agents = yield* Agent.Service
          yield* agents.transform((editor) =>
            editor.update(toolIdentity.agent, (agent) => {
              agent.permissions = [
                { action: "shell", resource: "*", effect: "allow" },
                { action: "external_directory", resource: path.join(fixture.outside, "*"), effect: "deny" },
              ]
            }),
          )
          const marker = path.join(fixture.active, "marker")
          const command = `cd ../out\\\nside && pwd -P && printf reached > '${marker}'`
          for (const reply of ["reject", "once"] as const) {
            const result = yield* runPermissionCommand(registry, command, marker, [reply])
            expect(result.requests).toMatchObject([
              {
                action: "external_directory",
                resources: [
                  path.join(fixture.active, "..", portable ? "out\\\nside" : "out", "*").replaceAll("\\", "/"),
                ],
              },
            ])
            if (reply === "reject") {
              expect(Exit.isFailure(result.exit)).toBe(true)
              if (Exit.isFailure(result.exit))
                expect(
                  result.exit.cause.reasons.some(
                    (reason) => Cause.isDieReason(reason) && reason.defect instanceof Permission.DeclinedError,
                  ),
                ).toBe(true)
              expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
              continue
            }
            expect(result.exit).toMatchObject({
              _tag: "Success",
              value: {
                status: "completed",
                metadata: { exit: 0 },
                content: [{ type: "text", text: `${fixture.outside}\n` }],
              },
            })
            expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("reached")
          }
        }),
      ))
  }
})

describe("ShellTool conditional process substitution", () => {
  const test = isWindows || !Bun.which("bash") ? permissionIt.live.skip : permissionIt.live
  for (const portable of [false, true]) {
    test(`${portable ? "native" : "legacy"}: a nested deny prevents the substitution from running`, () =>
      withScanner(
        portable,
        (registry, directory) =>
          Effect.gen(function* () {
            const agents = yield* Agent.Service
            yield* agents.transform((editor) =>
              editor.update(toolIdentity.agent, (agent) => {
                agent.permissions = [
                  { action: "shell", resource: "*", effect: "allow" },
                  { action: "shell", resource: "printf *", effect: "deny" },
                ]
              }),
            )
            const marker = path.join(directory.active, "marker")
            const result = yield* runPermissionCommand(
              registry,
              '[[ -n <(printf reached > marker) ]]; wait "$!"',
              marker,
              [],
            )
            expect(result.exit).toMatchObject({
              _tag: "Success",
              value: { status: "error", error: { message: expect.stringContaining("Permission denied: shell") } },
            })
            expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
          }),
        "bash",
      ))

    for (const reply of ["reject", "once", "always"] as const) {
      test(`${portable ? "native" : "legacy"}: conditional substitutions respect ${reply}`, () =>
        withScanner(
          portable,
          (registry, directory) =>
            Effect.gen(function* () {
              const saved = yield* PermissionSaved.Service
              const location = yield* Location.Service
              yield* saved.add({ projectID: location.project.id, action: "shell", resources: ["wait *"] })
              const marker = path.join(directory.active, "marker")
              const command = '[[ -n <(printf reached > marker) ]]; wait "$!"'
              const result = yield* runPermissionCommand(registry, command, marker, [reply])
              expect(result.requests).toMatchObject([
                { action: "shell", resources: ["printf reached > marker", 'wait "$!"'], save: ["printf *", "wait *"] },
              ])
              if (reply === "reject") {
                expect(Exit.isFailure(result.exit)).toBe(true)
                expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
                return
              }
              expect(result.exit).toMatchObject({
                _tag: "Success",
                value: { status: "completed", metadata: { exit: 0 } },
              })
              expect(yield* Effect.promise(() => Bun.file(marker).text())).toBe("reached")
              yield* Effect.promise(() => fs.unlink(marker))
              const repeat = yield* runPermissionCommand(
                registry,
                command,
                marker,
                reply === "always" ? [] : ["reject"],
              )
              expect(repeat.requests).toHaveLength(reply === "always" ? 0 : 1)
              expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(reply === "always")
            }),
          "bash",
        ))
    }
  }
})

describe("ShellTool compound syntax approval compatibility", () => {
  for (const fixture of [
    {
      shell: "zsh",
      command: 'for value (a b) printf %s "$value"',
      equivalent: 'for value in a b; do printf %s "$value"; done',
      output: "ab",
      saved: ["printf *"],
    },
    {
      shell: "zsh",
      command: 'for value (a b) { printf %s "$value"; }',
      equivalent: 'for value in a b; do printf %s "$value"; done',
      output: "ab",
      saved: ["printf *"],
    },
    {
      shell: "zsh",
      command: 'for value ($(printf a)) do printf %s "$value"; done',
      equivalent: 'for value in $(printf a); do printf %s "$value"; done',
      output: "a",
      saved: ["printf *"],
    },
    {
      shell: "bash",
      command: 'probe() for value in a b; do printf %s "$value"; done; probe',
      equivalent: 'probe() { for value in a b; do printf %s "$value"; done; }; probe',
      output: "ab",
      saved: ["printf *", "probe *"],
    },
    {
      shell: "bash",
      command: 'printf %s "$(probe() case value in value) printf hello;; esac; probe)"',
      equivalent: 'printf %s "$(probe() { case value in value) printf hello;; esac; }; probe)"',
      output: "hello",
      saved: ["printf *", "probe *"],
    },
  ]) {
    const test = isWindows || !Bun.which(fixture.shell) ? permissionIt.live.skip : permissionIt.live
    for (const portable of [false, true]) {
      test(`${fixture.shell} ${portable ? "native" : "legacy equivalent"}: ${fixture.command}`, () =>
        withScanner(
          portable,
          (registry, directory) =>
            Effect.gen(function* () {
              const saved = yield* PermissionSaved.Service
              const location = yield* Location.Service
              yield* saved.add({ projectID: location.project.id, action: "shell", resources: fixture.saved })
              const result = yield* runPermissionCommand(
                registry,
                portable ? fixture.command : fixture.equivalent,
                path.join(directory.active, "marker"),
                [],
              )
              expect(result.requests).toEqual([])
              expect(result.exit).toMatchObject({
                _tag: "Success",
                value: {
                  status: "completed",
                  metadata: { exit: 0 },
                  content: [{ type: "text", text: fixture.output }],
                },
              })
            }),
          fixture.shell,
        ))
    }
  }
})

describe("ShellTool ordinary shell syntax", () => {
  for (const shell of ["bash", "zsh"]) {
    const test = isWindows || !Bun.which(shell) ? permissionIt.live.skip : permissionIt.live
    for (const portable of [false, true]) {
      for (const fixture of [
        { name: "quoted heredoc", command: "cat <<'EOF'\nhello\nEOF", output: "hello\n", saved: ["cat *"] },
        {
          name: "heredoc substitution",
          command: "cat <<EOF\n$(printf hello)\nEOF",
          output: "hello\n",
          saved: ["cat *", "printf *"],
        },
        {
          name: "loop with a conditional",
          command: 'for value in a b; do if test -n "$value"; then printf %s "$value"; fi; done',
          output: "ab",
          saved: ["test *", "printf *"],
        },
        {
          name: "function and case",
          command: 'greet() { case "$1" in a) printf hello;; *) printf other;; esac; }; greet a',
          output: "hello",
          saved: ["greet *", "printf *"],
        },
        {
          name: "parameter fallback",
          command: 'value=; printf %s "${value:-fallback}"',
          output: "fallback",
          saved: ["printf *"],
        },
        {
          name: "arithmetic statement",
          command: 'count=1; ((count += 1)); printf %s "$count"',
          output: "2",
          saved: ["((count += 1)) *", "printf *"],
        },
        { name: "ANSI-C quoting", command: "printf %s $'a\\nb'", output: "a\nb", saved: ["printf *"] },
      ]) {
        test(`${shell} ${portable ? "native" : "legacy"}: ${fixture.name} reuses existing approvals`, () =>
          withScanner(
            portable,
            (registry, directory) =>
              Effect.gen(function* () {
                const saved = yield* PermissionSaved.Service
                const location = yield* Location.Service
                yield* saved.add({ projectID: location.project.id, action: "shell", resources: fixture.saved })
                const result = yield* runPermissionCommand(
                  registry,
                  fixture.command,
                  path.join(directory.active, "marker"),
                  [],
                )
                expect(result.requests).toEqual([])
                expect(result.exit).toMatchObject({
                  _tag: "Success",
                  value: {
                    status: "completed",
                    metadata: { exit: 0 },
                    content: [{ type: "text", text: fixture.output }],
                  },
                })
              }),
            shell,
          ))
      }

      test(`${shell} ${portable ? "native" : "legacy"}: a loop body deny prevents execution`, () =>
        withScanner(
          portable,
          (registry, directory) =>
            Effect.gen(function* () {
              const agents = yield* Agent.Service
              yield* agents.transform((editor) =>
                editor.update(toolIdentity.agent, (agent) => {
                  agent.permissions = [
                    { action: "shell", resource: "*", effect: "allow" },
                    { action: "shell", resource: "printf *", effect: "deny" },
                  ]
                }),
              )
              const marker = path.join(directory.active, "marker")
              const result = yield* runPermissionCommand(
                registry,
                "for value in a; do printf body > marker; done",
                marker,
                [],
              )
              expect(result.exit).toMatchObject({
                _tag: "Success",
                value: { status: "error", error: { message: expect.stringContaining("Permission denied: shell") } },
              })
              expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
            }),
          shell,
        ))
    }
  }

  const pwsh = process.env.SHELL_SCAN_PWSH ?? Bun.which("pwsh") ?? Bun.which("powershell")
  const test = pwsh ? permissionIt.live : permissionIt.live.skip
  for (const portable of [false, true]) {
    for (const command of [
      'Write-Output "$(Write-Output hello)"',
      '$value = "hello"; Write-Output $value',
      "if ($true) { Write-Output hello } else { Write-Output other }",
      "foreach ($value in @('hello')) { Write-Output $value }",
      "ForEach-Object { Write-Output hello }",
      "function Show-Value { Write-Output hello }; Show-Value",
      "Write-Output `\n  hello",
      "Write-Output @'\nhello\n'@",
    ]) {
      test(`PowerShell ${portable ? "native" : "legacy"}: ordinary syntax reuses approvals: ${command}`, () =>
        withScanner(
          portable,
          (registry, directory) =>
            Effect.gen(function* () {
              const saved = yield* PermissionSaved.Service
              const location = yield* Location.Service
              yield* saved.add({
                projectID: location.project.id,
                action: "shell",
                resources: ["Write-Output *", "Show-Value *"],
              })
              const result = yield* runPermissionCommand(registry, command, path.join(directory.active, "marker"), [])
              expect(result.requests).toEqual([])
              expect(result.exit).toMatchObject({
                _tag: "Success",
                value: { status: "completed", metadata: { exit: 0 } },
              })
              if (Exit.isSuccess(result.exit))
                expect(result.exit.value.content?.[0]).toEqual(Expected.text(isWindows ? "hello\r\n" : "hello\n"))
            }),
          pwsh ?? "pwsh",
        ),
        // Two pwsh processes per case start slower than the 5s default on Windows.
        20000,
      )
    }
  }

  for (const [command, pattern] of [
    ["Write-Output\thello", "Write-Output\t*"],
    ["& 'Write-Output' hello", "& 'Write-Output' *"],
    ["Write-Output `\n  hello", "Write-Output *"],
  ]) {
    test(`PowerShell native: always allow covers repeat execution and preserves exact deny: ${command}`, () =>
      withScanner(
        true,
        (registry, directory) =>
          Effect.gen(function* () {
            const marker = path.join(directory.active, "marker")
            const first = yield* runPermissionCommand(registry, command, marker, ["always"])
            expect(first.requests).toMatchObject([{ action: "shell", resources: [command], save: [pattern] }])
            expect(first.exit).toMatchObject({ _tag: "Success", value: { status: "completed", metadata: { exit: 0 } } })
            const repeat = yield* runPermissionCommand(registry, command, marker, [])
            expect(repeat.requests).toEqual([])
            expect(repeat.exit).toMatchObject({
              _tag: "Success",
              value: { status: "completed", metadata: { exit: 0 } },
            })

            const agents = yield* Agent.Service
            yield* agents.transform((editor) =>
              editor.update(toolIdentity.agent, (agent) => {
                agent.permissions = [{ action: "shell", resource: command, effect: "deny" }]
              }),
            )
            const denied = yield* runPermissionCommand(registry, command, marker, [])
            expect(denied.exit).toMatchObject({
              _tag: "Success",
              value: { status: "error", error: { message: expect.stringContaining("Permission denied: shell") } },
            })
          }),
        pwsh ?? "pwsh",
      ),
      // The case starts pwsh twice and answers a deny prompt, which exceeds the 5s default.
      20000,
    )
  }
})

describe("ShellTool", () => {
  it.live("returns both parallel CodeMode shell results", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          Effect.gen(function* () {
            yield* registry.transform((editor) =>
              editor.update("shell", (tool) => {
                tool.options = { ...tool.options, codemode: true }
              }),
            )
            const command = isWindows ? helloCommand : `${helloCommand}; sleep 0.1`
            const inputs = ["one", "two"].map((text) => JSON.stringify({ command: command.replace("hello", text) }))
            const result = yield* executeTool(registry, {
              sessionID,
              ...toolIdentity,
              call: {
                type: "tool-call",
                id: "call-parallel-shells",
                name: "execute",
                input: { code: `return await Promise.all([tools.shell(${inputs[0]}), tools.shell(${inputs[1]})])` },
              },
            }).pipe(Effect.timeout("3 seconds"))
            expect(result.status).toBe("completed")
            expect(JSON.parse(result.output.output)).toEqual([
              { output: "one", exit: 0, truncated: false, status: "completed" },
              { output: "two", exit: 0, truncated: false, status: "completed" },
            ])
          }),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  productionIt.live(
    "registers and returns real successful output from the active Location",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const definitions = yield* toolDefinitions(registry)
              const definition = definitions.find((tool) => tool.name === "shell")
              expect(definition?.description).toStartWith("Execute a shell command and return its output.")
              expect(definition?.inputSchema).not.toHaveProperty("properties.timeout.maximum")
              // Code Mode receives the declared output schema, including the command output text.
              expect(definition?.outputSchema).toHaveProperty("properties.output")
              expect(
                (yield* toolDefinitions(registry, [{ action: "shell", resource: "*", effect: "deny" }])).map(
                  (tool) => tool.name,
                ),
              ).not.toContain("shell")

              const settled = yield* executeTool(registry, call({ command: helloCommand }))
              expect(settled.status).toBe("completed")
              expect(settled.metadata).toMatchObject({ exit: 0, truncated: false })
              expect(settled.content).toEqual([{ type: "text", text: "hello" }])
              expect(assertions).toMatchObject([
                {
                  sessionID,
                  action: "shell",
                  resources: isWindows
                    ? ["Write-Host -NoNewline 'hello'", "Start-Sleep -Milliseconds 100"]
                    : [helloCommand],
                  agent: toolIdentity.agent,
                  source: { type: "tool", messageID: toolIdentity.messageID, id: "call-shell" },
                },
              ])
              expect(assertions[0]?.save).toEqual(isWindows ? ["Write-Host *", "Start-Sleep *"] : ["printf *"])
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  productionIt.live(
    "uses the session environment instead of the server environment",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const sessions = yield* Session.Service
              yield* sessions.environment({
                sessionID,
                variables: { openbots_SESSION_ENV_TEST: "from-session" },
              })
              const command = isWindows
                ? "Write-Host -NoNewline $env:openbots_SESSION_ENV_TEST"
                : 'printf %s "$openbots_SESSION_ENV_TEST"'

              const settled = yield* executeTool(registry, call({ command }))

              expect(settled.status).toBe("completed")
              expect(settled.content?.[0]).toEqual({ type: "text", text: "from-session" })
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  productionIt.live(
    "identifies agent shell commands without inheriting a stale session ID",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const sessions = yield* Session.Service
              yield* sessions.environment({
                sessionID,
                variables: { AGENT: "0", openbots: "0", AI_AGENT: "", openbots_SESSION_ID: "stale" },
              })
              const command = isWindows
                ? 'Write-Host -NoNewline "$env:AGENT|$env:openbots|$env:AI_AGENT|$env:openbots_SESSION_ID"'
                : 'printf %s "$AGENT|$openbots|$AI_AGENT|$openbots_SESSION_ID"'
              const settled = yield* executeTool(registry, call({ command }))

              expect(settled.status).toBe("completed")
              expect(settled.content?.[0]).toEqual({ type: "text", text: `1|1|openbots|${sessionID}` })
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  productionIt.live(
    "preserves an outer AI_AGENT marker in agent shell commands",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const sessions = yield* Session.Service
              yield* sessions.environment({ sessionID, variables: { AI_AGENT: "outer-agent" } })
              const command = isWindows ? "Write-Host -NoNewline $env:AI_AGENT" : 'printf %s "$AI_AGENT"'
              const settled = yield* executeTool(registry, call({ command }))

              expect(settled.status).toBe("completed")
              expect(settled.content?.[0]).toEqual({ type: "text", text: "outer-agent" })
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live("resolves a relative workdir from the active Location", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return Effect.promise(() => fs.mkdir(path.join(tmp.path, "src"))).pipe(
          Effect.andThen(
            withSession(tmp.path, (registry) =>
              executeTool(
                registry,
                call({
                  // A relative write proves which directory the command runs in even where the
                  // shell reports a stand-in for that path.
                  command: isWindows ? "Set-Content -LiteralPath 'probe.txt' -Value 'RELATIVE'; (Get-Location).Path" : cwdCommand,
                  workdir: "src",
                }),
              ),
            ),
          ),
          Effect.andThen((settled) =>
            Effect.sync(() => {
              if (isWindows) {
                // Confined PowerShell cannot adopt a path whose ancestors it cannot read, so the
                // approved design maps the working directory onto a per-execution drive root and
                // "$PWD" reports that root while Shell.info.cwd keeps the authorized path.
                // See docs/security/ob40-ancestor-access-design.md (Option C).
                expect(settled.content?.[0]).toMatchObject(
                  Expected.text(expect.stringMatching(/^[A-Z]:\\(\r?\n)?$/)),
                )
                expect(existsSync(path.join(tmp.path, "src", "probe.txt"))).toBe(true)
                return
              }
              expect(settled.content?.[0]).toMatchObject(
                Expected.text(expect.stringContaining(realpathSync(path.join(tmp.path, "src")))),
              )
            }),
          ),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live("reports a missing workdir", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          executeTool(registry, call({ command: cwdCommand, workdir: "missing" })),
        ).pipe(
          Effect.andThen((settled) =>
            Effect.sync(() =>
              expect(settled).toEqual({
                status: "error",
                error: {
                  type: "unknown",
                  message: `Working directory does not exist: ${path.join(tmp.path, "missing")}`,
                },
              }),
            ),
          ),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live(
    "permissions compound commands separately",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            executeTool(registry, call({ command: "printf one && printf two" }, "call-compound")),
          ).pipe(
            Effect.andThen(
              Effect.sync(() => {
                expect(assertions).toHaveLength(1)
                expect(assertions[0]).toMatchObject({
                  resources: ["printf one", "printf two"],
                  save: ["printf *", "printf *"],
                })
              }),
            ),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live(
    "captures stderr-only and mixed stdout/stderr output",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const stderr = yield* executeTool(registry, call({ command: stderrCommand }, "call-stderr"))
              expect(stderr.metadata).toMatchObject({ exit: 0, truncated: false })
              expect(stderr.content?.[0]).toEqual({ type: "text", text: "stderr only" })

              const mixed = yield* executeTool(registry, call({ command: mixedOutputCommand }, "call-mixed"))
              expect(mixed.metadata).toMatchObject({ exit: 0, truncated: false })
              const output = mixed.content?.[0]?.type === "text" ? mixed.content[0].text : ""
              expect(output).toContain("stdout")
              expect(output).toContain("stderr")
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live("rejects a workdir that stops being a directory during approval", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        const workdir = path.join(tmp.path, "src")
        afterPermission = (input) =>
          input.action === "shell"
            ? Effect.promise(async () => {
                await fs.rm(workdir, { recursive: true })
                await fs.writeFile(workdir, "not a directory")
              }).pipe(Effect.orDie)
            : Effect.void
        return Effect.promise(() => fs.mkdir(workdir)).pipe(
          Effect.andThen(
            withSession(tmp.path, (registry) => executeTool(registry, call({ command: cwdCommand, workdir: "src" }))),
          ),
          Effect.andThen((settled) =>
            Effect.sync(() => {
              expect(settled).toMatchObject({
                status: "error",
                error: { message: `Working directory is not a directory: ${workdir}` },
              })
              expect(assertions.map((input) => input.action)).toEqual(["shell"])
            }),
          ),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live(
    "approves an explicit external workdir before shell execution",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => Promise.all([tmpdir(), tmpdir()])),
        ([active, outside]) => {
          reset()
          return withSession(active.path, (registry) =>
            executeTool(registry, call({ command: cwdCommand, workdir: outside.path })),
          ).pipe(
            Effect.andThen(
              Effect.sync(() => {
                expect(assertions.map((item) => item.action)).toEqual(["external_directory", "shell"])
                expect(assertions[0]).toMatchObject({
                  resources: [path.join(realpathSync(outside.path), "*").replaceAll("\\", "/")],
                })
              }),
            ),
          )
        },
        ([active, outside]) =>
          Effect.promise(() =>
            Promise.all([active[Symbol.asyncDispose](), outside[Symbol.asyncDispose]()]).then(() => undefined),
          ),
      ),
    { timeout: 15_000 },
  )

  it.live(
    "deduplicates external directory approvals across workdir and directory-change commands",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => Promise.all([tmpdir(), tmpdir()])),
        ([active, outside]) => {
          const command = isWindows
            ? `Set-Location -LiteralPath '${outside.path}'; (Get-Location).Path`
            : `cd '${outside.path}' && pwd`
          return withSession(active.path, (registry) =>
            Effect.forEach([{ command }, { command, workdir: outside.path }], (input) =>
              Effect.gen(function* () {
                reset()
                const settled = yield* executeTool(registry, call(input, "call-external-cd"))
                expect(settled).toMatchObject({ status: "completed" })
                expect(assertions.map((item) => item.action)).toEqual(["external_directory", "shell"])
                expect(assertions[0]).toMatchObject({
                  resources: [path.join(realpathSync(outside.path), "*").replaceAll("\\", "/")],
                  sessionID,
                  agent: toolIdentity.agent,
                  source: { type: "tool", messageID: toolIdentity.messageID, id: "call-external-cd" },
                })
              }),
            ),
          )
        },
        ([active, outside]) =>
          Effect.promise(() =>
            Promise.all([active[Symbol.asyncDispose](), outside[Symbol.asyncDispose]()]).then(() => undefined),
          ),
      ),
    { timeout: 15_000 },
  )

  it.live("approves an expanded external home directory", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        const command = isWindows ? "Set-Location $HOME; (Get-Location).Path" : "cd ~ && pwd"
        return withSession(tmp.path, (registry) => executeTool(registry, call({ command }, "call-external-home"))).pipe(
          Effect.tap((settled) =>
            Effect.sync(() => {
              expect(assertions.map((item) => item.action)).toEqual(["external_directory", "shell"])
              expect(assertions[0]?.resources[0]).toStartWith(os.homedir().replaceAll("\\", "/"))
              if (!isWindows) return
              // The user profile is too broad to grant recursively, so the launcher refuses the
              // grant with a clear capability result instead of widening it, and the command never
              // runs. That is the fail-closed answer, not a slow one.
              expect(settled.metadata?.exit).toBe(1)
              const text = settled.content?.[0]?.type === "text" ? settled.content[0].text : ""
              expect(text).toContain("GRANT_UNSUPPORTED")
            }),
          ),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
    // The approval is a real grant attempt, so this run pays a confined launch attempt.
    { timeout: 30_000 },
  )

  it.live(
    "runs an approved bounded external directory with least-privilege grants",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => Promise.all([tmpdir(), tmpdir()])),
        ([active, outside]) =>
          Effect.gen(function* () {
            reset()
            yield* Effect.promise(() => fs.writeFile(path.join(outside.path, "marker.txt"), "EXTERNAL_MARKER"))
            const settled = yield* withSession(active.path, (registry) =>
              executeTool(
                registry,
                call({ command: `type "${path.join(outside.path, "marker.txt")}"`, workdir: outside.path }, "call-external-grant"),
              ),
            )
            if (!isWindows) return
            // A bounded external directory is granted, so the command reads it and reports the
            // child's own exit code.
            expect(settled.metadata?.exit).toBe(0)
            const text = settled.content?.[0]?.type === "text" ? settled.content[0].text : ""
            expect(text).toContain("EXTERNAL_MARKER")
          }),
        ([active, outside]) =>
          Effect.promise(() =>
            Promise.all([active[Symbol.asyncDispose](), outside[Symbol.asyncDispose]()]).then(() => undefined),
          ),
      ),
    { timeout: 30_000 },
  )

  it.live(
    "does not execute after external-directory or shell denial",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => Promise.all([tmpdir(), tmpdir()])),
        ([active, outside]) =>
          Effect.gen(function* () {
            reset()
            denyAction = "external_directory"
            yield* withSession(active.path, (registry) =>
              executeTool(registry, call({ command: cwdCommand, workdir: outside.path })),
            )
            expect(assertions.map((item) => item.action)).toEqual(["external_directory"])

            reset()
            denyAction = "shell"
            yield* withSession(active.path, (registry) => executeTool(registry, call({ command: cwdCommand })))
            expect(assertions.map((item) => item.action)).toEqual(["shell"])
          }),
        ([active, outside]) =>
          Effect.promise(() =>
            Promise.all([active[Symbol.asyncDispose](), outside[Symbol.asyncDispose]()]).then(() => undefined),
          ),
      ),
    { timeout: 15_000 },
  )

  it.live("exposes malformed native syntax without fallback or partial execution", () =>
    Effect.gen(function* () {
      if (isWindows) return
      for (const portable of [false, true]) {
        yield* Effect.acquireUseRelease(
          Effect.promise(() => tmpdir()),
          (tmp) =>
            Effect.gen(function* () {
              reset()
              yield* Effect.promise(() =>
                Bun.write(
                  path.join(tmp.path, "openbots.json"),
                  JSON.stringify({ experimental: { portable_shell_scanner: portable } }),
                ),
              )
              const settled = yield* withSession(tmp.path, (registry) =>
                Effect.gen(function* () {
                  const selection = yield* ShellSelect.Service
                  yield* selection.transform((editor) => editor.configure("sh"))
                  return yield* executeTool(
                    registry,
                    call({ command: 'printf hello > marker\necho "' }, "call-portable-malformed"),
                  )
                }),
              )
              if (portable) {
                expect(settled).toMatchObject({
                  status: "error",
                  error: { message: expect.stringContaining("unterminated-quote") },
                })
                expect(assertions).toEqual([])
                expect(yield* Effect.promise(() => Bun.file(path.join(tmp.path, "marker")).exists())).toBe(false)
                return
              }
              expect(settled.status).toBe("completed")
              expect(settled.metadata?.exit).not.toBe(0)
              expect(assertions.map((item) => item.action)).toEqual(["shell"])
              expect(yield* Effect.promise(() => Bun.file(path.join(tmp.path, "marker")).text())).toBe("hello")
            }),
          (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
        )
      }
    }),
  )

  it.live("enables portable shell scanner by default on local and dev channels with config override", () =>
    Effect.gen(function* () {
      if (isWindows) return
      for (const [channel, configured, expectedPortable] of [
        ["local", undefined, true],
        ["dev", undefined, true],
        ["dev", false, false],
        ["latest", undefined, false],
        ["latest", true, true],
      ] as const) {
        const channelSupervisor = makeLocationNode({
          name: `test/shell-plugins-${channel}`,
          layer: Layer.effectDiscard(
            registerToolPlugin(ShellTool.Plugin, {
              app: { name: "openbots", version: "test", channel },
            }),
          ),
          deps: [
            ChangeSet.node,
            Config.node,
            Environment.node,
            FileAccess.node,
            Permission.node,
            Session.node,
            Job.node,
            Shell.node,
            ShellSelect.node,
            Tool.node,
          ],
        })
        yield* Effect.acquireUseRelease(
          Effect.promise(() => tmpdir()),
          (tmp) =>
            Effect.gen(function* () {
              reset()
              if (configured !== undefined)
                yield* Effect.promise(() =>
                  Bun.write(
                    path.join(tmp.path, "openbots.json"),
                    JSON.stringify({ experimental: { portable_shell_scanner: configured } }),
                  ),
                )
              const settled = yield* withSession(tmp.path, (registry) =>
                Effect.gen(function* () {
                  const selection = yield* ShellSelect.Service
                  yield* selection.transform((editor) => editor.configure("sh"))
                  return yield* executeTool(
                    registry,
                    call({ command: 'printf hello > marker\necho "' }, `call-channel-${channel}-${String(configured)}`),
                  )
                }),
              )
              if (expectedPortable) {
                expect(settled).toMatchObject({
                  status: "error",
                  error: { message: expect.stringContaining("unterminated-quote") },
                })
                expect(assertions).toEqual([])
                return
              }
              expect(settled.status).toBe("completed")
              expect(assertions.map((item) => item.action)).toEqual(["shell"])
            }).pipe(
              Effect.provide(
                AppNodeBuilder.build(nodes, [...replacements, PluginSupervisor.node.replace(channelSupervisor)]),
              ),
            ),
          (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
        )
      }
    }),
  )

  for (const shell of ["sh", "zsh"]) {
    const test = isWindows || !Bun.which(shell) ? it.live.skip : it.live
    test(
      `preserves arithmetic and directory permissions with scanner flag on and off in ${shell}`,
      () =>
        Effect.gen(function* () {
          const results = yield* Effect.forEach([false, true], (portable) =>
            Effect.acquireUseRelease(
              Effect.promise(() => tmpdir()),
              (tmp) =>
                Effect.gen(function* () {
                  reset()
                  yield* Effect.promise(() =>
                    Bun.write(
                      path.join(tmp.path, "openbots.json"),
                      JSON.stringify({ experimental: { portable_shell_scanner: portable } }),
                    ),
                  )
                  yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "one", "two"), { recursive: true }))
                  yield* withSession(tmp.path, (registry) =>
                    Effect.gen(function* () {
                      const selection = yield* ShellSelect.Service
                      yield* selection.transform((editor) => editor.configure(shell))
                      for (const [command, output] of [
                        ["echo $((1 + 1))", "2\n"],
                        ["cd ~ && pwd", `${realpathSync(os.homedir())}\n`],
                        ["cd one&&cd two&&pwd", `${path.join(tmp.path, "one", "two")}\n`],
                      ]) {
                        const settled = yield* executeTool(registry, call({ command }, `call-parity-${command}`))
                        expect(settled.status).toBe("completed")
                        expect(settled.metadata).toMatchObject({ exit: 0 })
                        expect(settled.content?.[0]).toMatchObject({ type: "text", text: output })
                      }
                    }),
                  )
                  expect(assertions.map((item) => item.action)).toEqual([
                    "shell",
                    "external_directory",
                    "shell",
                    "shell",
                  ])
                  expect(assertions[1]?.resources).toEqual([path.join(realpathSync(os.homedir()), "*")])
                  expect(assertions[0]).toMatchObject({ resources: ["echo $((1 + 1))"], save: ["echo *"] })
                  expect(assertions[2]).toMatchObject({ resources: ["pwd"], save: ["pwd *"] })
                  expect(assertions[3]).toMatchObject({ resources: ["pwd"], save: ["pwd *"] })
                  return assertions.slice()
                }),
              (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
            ),
          )
          expect(results[1]).toEqual(results[0])
        }),
      { timeout: 15_000 },
    )
  }

  it.live("keeps non-zero exits useful", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          executeTool(registry, call({ command: bodyExitCommand }, "call-nonzero")),
        ).pipe(
          Effect.andThen((settled) =>
            Effect.sync(() => {
              expect(settled.status).toBe("completed")
              expect(settled.metadata).toMatchObject({ exit: 7, truncated: false })
              expect(settled.content?.[0]).toEqual({ type: "text", text: "body" })
              expect(settled.content?.[1]).toMatchObject(Expected.text(expect.stringContaining("Exited with code 7")))
            }),
          ),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live(
    "truncates the model view and points at the saved output file when output overflows",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          const bytes = ToolOutput.MAX_BYTES + 1024
          return withSession(tmp.path, (registry) =>
            executeTool(registry, call({ command: overflowCommand(bytes) }, "call-overflow")),
          ).pipe(
            Effect.andThen((settled) =>
              Effect.sync(() => {
                expect(settled.metadata).toMatchObject({ exit: 0, truncated: true })
                const content = settled.content?.[0]
                if (!content || content.type !== "text") throw new Error("Expected text content")
                expect(content.text.includes("output-start")).toBe(false)
                expect(content.text.includes("output-end")).toBe(true)
                expect(content).toMatchObject(Expected.text(expect.stringContaining("full output saved to ")))
              }),
            ),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live("uses configured line limits", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return Effect.gen(function* () {
          yield* Effect.promise(() =>
            Bun.write(
              path.join(tmp.path, "opencode.json"),
              JSON.stringify({ tool_output: { max_lines: 2, max_bytes: 1_000 } }),
            ),
          )
          const settled = yield* withSession(tmp.path, (registry) =>
            executeTool(registry, call({ command: lineOverflowCommand }, "call-line-overflow")),
          )
          expect(settled.metadata).toMatchObject({ exit: 0, truncated: true })
          const content = settled.content?.[0]
          if (!content || content.type !== "text") throw new Error("Expected text content")
          expect(content.text).not.toContain("one")
          // Windows shells emit CRLF; the assertion targets line limits, not line endings.
          expect(content.text.replaceAll("\r\n", "\n")).toStartWith("two\nthree")
          expect(content.text).toContain("full output saved to ")
        })
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live(
    "reports the shell ID for a running command",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          const release = "shell-progress-release"
          const releasePath = path.join(tmp.path, release)
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const observed = yield* Deferred.make<string>()
              yield* executeTool(registry, {
                ...call({ command: progressOverflowCommand(ToolOutput.MAX_BYTES + 1024, release) }, "call-progress"),
                progress: (update) =>
                  Effect.gen(function* () {
                    if (typeof update.shellID !== "string") return
                    yield* Deferred.succeed(observed, update.shellID)
                    yield* Effect.promise(() => fs.writeFile(releasePath, ""))
                  }),
              })

              expect(yield* Deferred.await(observed)).toMatch(/^sh_/)
            }).pipe(Effect.ensuring(Effect.promise(() => fs.writeFile(releasePath, "")).pipe(Effect.ignore))),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live(
    "reports shell ID progress once",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const updates: Tool.Metadata[] = []
              yield* executeTool(registry, {
                ...call({ command: helloCommand }, "call-shell-id-progress"),
                progress: (update) => Effect.sync(() => updates.push(update)),
              })
              expect(updates).toHaveLength(1)
              expect(updates[0]?.shellID).toMatch(/^sh_/)
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  it.live("returns the shell id for a background command", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          Effect.gen(function* () {
            const bus = yield* Bus.Service
            const admitted = yield* bus.subscribe(SessionEvent.InboxEnqueued).pipe(
              Stream.filter((event) => event.data.sessionID === sessionID && event.data.item.type === "synthetic"),
              Stream.runHead,
              Effect.forkScoped({ startImmediately: true }),
            )
            const settled = yield* executeTool(registry, call({ command: idleCommand, timeout: 50, background: true }))
            const shellID = typeof settled.metadata?.shellID === "string" ? settled.metadata.shellID : undefined
            expect(settled.metadata).toMatchObject({ truncated: false })
            expect(shellID).toStartWith("sh_")

            const shell = yield* Shell.Service
            if (!shellID) return
            const id = ID.make(shellID)
            const info = yield* shell.get(id)
            expect(settled.content).toEqual([
              {
                type: "text",
                text: `Command moved to the background (shell ID: ${shellID}).\nOutput is streaming to: ${info.file}`,
              },
              {
                type: "text",
                text: "You will be notified automatically when the command finishes. The notification will include the command's output. Unless the user explicitly asks otherwise, DO NOT poll for completion, even if you need the final result to continue. Repeatedly sleeping and reading or searching the output file is polling, not useful work. You may read the current output if it lets you do useful work now, but do not repeatedly check it while waiting for the command to finish. Keep working on anything that does not depend on the result. If you have nothing else to do, end your response; you will be resumed automatically when the command finishes.",
              },
            ])
            expect((yield* shell.list()).map((info) => info.id)).toContain(id)
            expect((yield* shell.wait(id)).status).toBe("timeout")
            expect((yield* Fiber.join(admitted)).valueOrUndefined?.data.item.payload).toMatchObject({
              text: expect.stringContaining("Timed out before completion"),
              description: idleCommand,
              metadata: {
                source: "shell",
                shellID,
                state: "completed",
                timeout: true,
                truncated: false,
              },
            })
          }),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live("preserves a background command's non-zero exit", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          Effect.gen(function* () {
            const bus = yield* Bus.Service
            const admitted = yield* bus.subscribe(SessionEvent.InboxEnqueued).pipe(
              Stream.filter((event) => event.data.sessionID === sessionID && event.data.item.type === "synthetic"),
              Stream.runHead,
              Effect.forkScoped({ startImmediately: true }),
            )
            const settled = yield* executeTool(
              registry,
              call({ command: bodyExitCommand, background: true }, "call-background-nonzero"),
            )
            const shellID = settled.metadata?.shellID
            expect(typeof shellID).toBe("string")
            expect((yield* Fiber.join(admitted)).valueOrUndefined?.data.item.payload).toMatchObject({
              text: expect.stringContaining("Exited with code 7"),
              description: bodyExitCommand,
              metadata: {
                source: "shell",
                jobID: shellID,
                shellID,
                state: "completed",
                exit: 7,
                truncated: false,
              },
            })
          }),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live("persists a silent command that finishes before backgrounding", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          Effect.gen(function* () {
            const bus = yield* Bus.Service
            const jobs = yield* Job.Service
            const shell = yield* Shell.Service
            const persisted = yield* Deferred.make<readonly Job.Background[]>()
            yield* bus.project(SessionEvent.InboxEnqueued, (event) =>
              event.data.sessionID === sessionID && event.data.item.type === "synthetic"
                ? jobs.pendingBackground.pipe(
                    Effect.flatMap((background) => Deferred.succeed(persisted, background)),
                    Effect.asVoid,
                  )
                : Effect.void,
            )
            const settled = yield* executeTool(registry, {
              ...call({ command: "exit 7", background: true }, "call-background-silent-nonzero"),
              // The command can finish while its initial progress update is being published.
              progress: (update) =>
                typeof update.shellID === "string"
                  ? shell.wait(ID.make(update.shellID)).pipe(Effect.orDie, Effect.asVoid)
                  : Effect.void,
            })

            expect(yield* Deferred.await(persisted)).toMatchObject([
              {
                id: settled.metadata?.shellID,
                status: "completed",
                output: "(no output)\n\nExited with code 7",
              },
            ])
          }),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live("refuses an identical command after the configured failures and keeps other commands runnable", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return Effect.gen(function* () {
          yield* Effect.promise(() =>
            Bun.write(
              path.join(tmp.path, "opencode.json"),
              JSON.stringify({ change_set: { max_identical_failures: 1 } }),
            ),
          )
          return yield* withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              expect((yield* executeTool(registry, call({ command: "exit 7" }, "call-retry-first"))).output).toMatchObject({
                exit: 7,
              })
              const retried = yield* executeTool(registry, call({ command: "exit 7" }, "call-retry-second"))
              expect(retried.status).toBe("error")
              expect(retried.error?.message).toContain("already failed 1 time")
              // A different command stays available, so the refusal teaches a new attempt instead of a dead end.
              expect((yield* executeTool(registry, call({ command: "exit 0" }, "call-retry-other"))).output).toMatchObject({
                exit: 0,
              })
            }),
          )
        })
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )

  it.live(
    "updates and clears a running shell timeout",
    () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const shell = yield* Shell.Service
              const timed = yield* executeTool(
                registry,
                call({ command: idleCommand, background: true }, "call-updated-timeout"),
              )
              const timedID = timed.metadata?.shellID
              expect(typeof timedID).toBe("string")
              if (typeof timedID !== "string") return
              const timedShellID = ID.make(timedID)
              yield* shell.timeout(timedShellID, 50)
              expect((yield* shell.wait(timedShellID)).status).toBe("timeout")

              const cleared = yield* executeTool(
                registry,
                call({ command: idleCommand, timeout: 50, background: true }, "call-cleared-timeout"),
              )
              const clearedID = cleared.metadata?.shellID
              expect(typeof clearedID).toBe("string")
              if (typeof clearedID !== "string") return
              const clearedShellID = ID.make(clearedID)
              yield* shell.timeout(clearedShellID, 0)
              yield* Effect.sleep(Duration.millis(100))
              expect((yield* shell.get(clearedShellID)).status).toBe("running")
              yield* shell.remove(clearedShellID)
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    { timeout: 15_000 },
  )

  const signalTest = isWindows ? it.live.skip : it.live
  signalTest(
    "escalates a shell timeout when the ready process ignores SIGTERM",
    () =>
      Effect.gen(function* () {
        const tmp = yield* tmpdirScoped()
        const ready = yield* Deferred.make<void>()
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            watch(tmp.path, (_event, filename) => {
              if (filename === "ready") Deferred.doneUnsafe(ready, Exit.void)
            }),
          ),
          (watcher) => Effect.sync(() => watcher.close()),
        )
        yield* withSession(tmp.path, () =>
          Effect.gen(function* () {
            const shell = yield* Shell.Service
            yield* Effect.acquireUseRelease(
              // Arm the timeout only after the child announces that SIGTERM is ignored.
              shell.create({
                shell: "/bin/sh",
                command: "trap '' TERM; : > ready; while :; do sleep 60; done",
                timeout: 0,
              }),
              (info) =>
                Effect.gen(function* () {
                  yield* Deferred.await(ready).pipe(Effect.timeout("5 seconds"))
                  yield* shell.timeout(info.id, 1)
                  // Completion must reap the process, not only mark the command as timed out.
                  expect((yield* shell.wait(info.id).pipe(Effect.timeout("10 seconds"))).status).toBe("timeout")
                  const pid = info.pid
                  if (pid === undefined) throw new Error("Expected shell PID")
                  expect(() => process.kill(pid, 0)).toThrow()
                }),
              (info) =>
                Effect.try(() => {
                  if (info.pid !== undefined) process.kill(-info.pid, "SIGKILL")
                }).pipe(
                  Effect.catch(() => Effect.void),
                  Effect.andThen(shell.remove(info.id)),
                ),
            )
          }),
        )
      }),
    { timeout: 30_000 },
  )

  if (!isWindows) {
    it.live("settles a shell terminated by an external signal", () =>
      Effect.acquireUseRelease(
        Effect.promise(() => tmpdir()),
        (tmp) => {
          reset()
          return withSession(tmp.path, (registry) =>
            Effect.gen(function* () {
              const shell = yield* Shell.Service
              const settled = yield* executeTool(
                registry,
                call({ command: idleCommand, background: true }, "call-external-signal"),
              )
              const shellID = settled.metadata?.shellID
              expect(typeof shellID).toBe("string")
              if (typeof shellID !== "string") return
              const id = ID.make(shellID)
              const info = yield* shell.get(id)
              expect(typeof info.pid).toBe("number")
              if (info.pid === undefined) return

              process.kill(-info.pid, "SIGTERM")
              const result = yield* shell.wait(id).pipe(Effect.timeoutOption(Duration.seconds(1)))
              expect(result._tag).toBe("Some")
              if (result._tag === "Some") expect(result.value).toMatchObject({ status: "exited", signal: "SIGTERM" })
              expect((yield* shell.list()).map((item) => item.id)).not.toContain(id)
            }),
          )
        },
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
      ),
    )
  }

  it.live("backgrounds a foreground command when the session is signaled", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) => {
        reset()
        return withSession(tmp.path, (registry) =>
          Effect.gen(function* () {
            const jobs = yield* Job.Service
            const scope = yield* Scope.Scope
            const waiting = yield* executeTool(
              registry,
              call({ command: idleCommand, timeout: 50 }, "call-background-signal"),
            ).pipe(Effect.forkIn(scope, { startImmediately: true }))

            const backgroundWhenReady = (remaining = 1000): Effect.Effect<Job.Info[], Error> =>
              Effect.gen(function* () {
                const backgrounded = yield* jobs.backgroundAll({ sessionID })
                if (backgrounded.length > 0) return backgrounded
                if (remaining <= 0) return yield* Effect.fail(new Error("Timed out waiting for foreground shell job"))
                yield* Effect.promise(() => Bun.sleep(1))
                return yield* backgroundWhenReady(remaining - 1)
              })
            const backgrounded = yield* backgroundWhenReady()
            const settled = yield* Fiber.join(waiting)
            const shellID = typeof settled.metadata?.shellID === "string" ? settled.metadata.shellID : undefined
            expect(backgrounded).toMatchObject([{ id: shellID, type: "shell" }])
            expect(settled.metadata).toMatchObject({ truncated: false })
            expect(shellID).toStartWith("sh_")

            const shell = yield* Shell.Service
            if (!shellID) return
            const id = ID.make(shellID)
            const info = yield* shell.get(id)
            expect(settled.content?.[0]).toEqual({
              type: "text",
              text: `Command moved to the background (shell ID: ${shellID}).\nOutput is streaming to: ${info.file}`,
            })
            expect(settled.content?.[1]).toEqual({
              type: "text",
              text: "You will be notified automatically when the command finishes. The notification will include the command's output. Unless the user explicitly asks otherwise, DO NOT poll for completion, even if you need the final result to continue. Repeatedly sleeping and reading or searching the output file is polling, not useful work. You may read the current output if it lets you do useful work now, but do not repeatedly check it while waiting for the command to finish. Keep working on anything that does not depend on the result. If you have nothing else to do, end your response; you will be resumed automatically when the command finishes.",
            })
            yield* Effect.sleep(Duration.millis(100))
            expect((yield* shell.get(id)).status).toBe("running")
            expect((yield* shell.list()).map((info) => info.id)).toContain(id)
            yield* shell.remove(id)
          }),
        )
      },
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
    ),
  )
})

// Real ShellTool commands executed through the verified AppContainer launcher. The evidence is the
// operating system's own denial, never a mocked or simulated boundary.
const sandboxLauncher = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const sandboxAvailable =
  isWindows && existsSync(sandboxLauncher) && existsSync(sandboxLauncher + ".manifest.json")
const live = sandboxAvailable ? it.live : it.live.skip
const cmdShell = process.env.COMSPEC ?? "C:\\Windows\\System32\\cmd.exe"
const powershellShell = path.join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
)

interface SandboxPaths {
  readonly root: string
  readonly project: string
  readonly protected: string
  readonly other: string
}

const sandboxPolicy = { mode: "standard" as const, capabilities: { "shell.execute": "allow" as const } }

const prepareSandbox = async (paths: SandboxPaths) => {
  await Promise.all([fs.mkdir(paths.project), fs.mkdir(paths.protected), fs.mkdir(paths.other)])
  await Promise.all([
    Bun.write(path.join(paths.project, "input.txt"), "PROJECT_INPUT"),
    Bun.write(path.join(paths.protected, "secret.txt"), "PROTECTED_SECRET"),
    Bun.write(path.join(paths.other, "marker.txt"), "OTHER_PROJECT_SECRET"),
  ])
}

const withSandbox = <A, E, R>(
  options: {
    readonly policy?: Sandbox.Settings
    readonly verify?: (paths: SandboxPaths) => Promise<unknown>
    readonly shell?: string
    /** The workspace directory name, so a test can drive a path with spaces or non-ASCII bytes. */
    readonly projectName?: string
  },
  body: (fixture: SandboxPaths & { registry: Tool.Interface }) => Effect.Effect<A, E, R>,
) =>
  Effect.acquireUseRelease(
    Effect.promise(() => tmpdir()),
    (tmp) =>
      Effect.gen(function* () {
        const paths: SandboxPaths = {
          root: tmp.path,
          project: path.join(tmp.path, options.projectName ?? "project"),
          protected: path.join(tmp.path, "protected"),
          other: path.join(tmp.path, "other"),
        }
        yield* Effect.promise(() => prepareSandbox(paths))
        yield* Effect.promise(() =>
          options.verify
            ? options.verify(paths).then(() => undefined)
            : WindowsSandboxDriver.verify({ launcherPath: sandboxLauncher }).then(() => undefined),
        )
        return yield* withSession(paths.project, (registry) =>
          Effect.gen(function* () {
            const selection = yield* ShellSelect.Service
            yield* selection.transform((editor) => editor.configure(options.shell ?? cmdShell))
            if (options.policy) {
              const sandbox = yield* Sandbox.Service
              const location = yield* Location.Service
              yield* sandbox.set({ projectID: location.project.id, settings: options.policy })
            }
            return yield* body({ ...paths, registry })
          }),
        )
      }),
    (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
  )

let sandboxCall = 0
const runTool = (registry: Tool.Interface, input: typeof ShellTool.Input.Type) =>
  executeTool(registry, call(input, `call-sandbox-${++sandboxCall}`))

const outputOf = (result: { output?: { output?: string } }) => result.output?.output ?? ""

const waitFor = (check: () => Promise<boolean>, attempts = 120): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    for (let index = 0; index < attempts; index++) {
      if (yield* Effect.promise(check)) return
      yield* Effect.sleep(Duration.millis(50))
    }
    return yield* Effect.fail(new Error("condition was not met in time"))
  })

const fileSize = (file: string) => Effect.sync(() => Bun.file(file).size)

/** Runs one tool call, answering a sandbox prompt when one is raised. */
const approveTool = (registry: Tool.Interface, input: typeof ShellTool.Input.Type) =>
  Effect.gen(function* () {
    const permission = yield* Permission.Service
    const bus = yield* Bus.Service
    const queue = yield* Queue.unbounded<Permission.Request>()
    yield* bus.subscribe(Permission.Event.Asked).pipe(
      Stream.runForEach((event) => Queue.offer(queue, event.data)),
      Effect.forkScoped({ startImmediately: true }),
    )
    const execution = yield* runTool(registry, input).pipe(Effect.forkScoped)
    const asked = yield* Effect.race(
      Queue.take(queue).pipe(Effect.map((request) => request as Permission.Request | undefined)),
      Fiber.await(execution).pipe(Effect.as(undefined)),
    )
    if (asked) yield* permission.reply({ requestID: asked.id, reply: "once" })
    return yield* Fiber.join(execution)
  }).pipe(Effect.scoped, Effect.timeout(Duration.seconds(60)))

const waitForShell = (attempts = 120) =>
  Effect.gen(function* () {
    const shell = yield* Shell.Service
    for (let index = 0; index < attempts; index++) {
      const running = yield* shell.list()
      if (running[0]) return running[0]
      yield* Effect.sleep(Duration.millis(50))
    }
    return yield* Effect.fail(new Error("no shell started in time"))
  })

/**
 * Drives are allocated before a confined PowerShell command starts, and the completion fiber owns the
 * mapping for as long as the command runs. Every exit that happens before that handoff - a refusal, a
 * failed launch, a cancellation, a startup timeout - must therefore release the letter itself, or the
 * pool leaks one letter per interrupted command until no command can start.
 *
 * Each case runs the real registered shell tool through the verified launcher with a PowerShell shell,
 * which is the only shell that needs a mapping, and then reads the session's real drive table.
 */
const mappedFor = (directory: string) => {
  const target = path.resolve(directory).toLowerCase()
  return SandboxShell.host
    .list()
    .filter((mapping) => path.resolve(mapping.target).toLowerCase() === target)
    .map((mapping) => mapping.drive)
}

describe("ShellTool sandbox early exit", () => {
  live(
    "takes no drive letter when the policy denies the command",
    () =>
      withSandbox(
        {
          policy: { mode: "standard", capabilities: { "shell.execute": "deny" } },
          shell: powershellShell,
        },
        (fixture) =>
          Effect.gen(function* () {
            const result = yield* runTool(fixture.registry, { command: "Write-Output DENIED" })
            expect(result.status).toBe("error")
            expect(mappedFor(fixture.project)).toEqual([])
          }),
      ),
    120_000,
  )

  live(
    "takes no drive letter for a working directory that does not exist",
    () =>
      withSandbox({ policy: sandboxPolicy, shell: powershellShell }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, {
            command: "Write-Output ABSENT",
            workdir: path.join(fixture.project, "absent-directory"),
          })
          expect(result.status).toBe("error")
          expect(mappedFor(path.join(fixture.project, "absent-directory"))).toEqual([])
          expect(mappedFor(fixture.project)).toEqual([])
        }),
      ),
    120_000,
  )

  live(
    "releases the drive when the tool call is cancelled during startup",
    () =>
      withSandbox({ policy: sandboxPolicy, shell: powershellShell }, (fixture) =>
        Effect.gen(function* () {
          // Cancellation is sampled across the startup window: before the mapping, during the request
          // build, and after the launcher was forked. Whatever the sampling point, no letter may remain.
          for (const delay of [0, 2, 5, 10, 25, 50]) {
            const fiber = yield* runTool(fixture.registry, {
              command: "Write-Output CANCELLED; Start-Sleep -Seconds 30",
            }).pipe(Effect.forkScoped)
            yield* Effect.sleep(Duration.millis(delay))
            yield* Fiber.interrupt(fiber)
          }
          yield* Effect.sleep(Duration.millis(500))
          expect(mappedFor(fixture.project)).toEqual([])
          const shell = yield* Shell.Service
          expect(yield* shell.list()).toEqual([])
        }),
      ),
    180_000,
  )

  live(
    "releases the drive when initialization times out",
    () =>
      withSandbox({ policy: sandboxPolicy, shell: powershellShell }, (fixture) =>
        Effect.gen(function* () {
          for (const budget of [1, 5, 20]) {
            yield* runTool(fixture.registry, { command: "Write-Output STARTED; Start-Sleep -Seconds 30" }).pipe(
              Effect.timeout(Duration.millis(budget)),
              Effect.ignore,
            )
          }
          yield* Effect.sleep(Duration.millis(500))
          expect(mappedFor(fixture.project)).toEqual([])
        }),
      ),
    180_000,
  )

  live(
    "takes no drive letter when the launcher cannot be verified",
    () =>
      withSandbox(
        {
          policy: sandboxPolicy,
          shell: powershellShell,
          verify: async () => {
            // A launcher that fails its own identity check is refused before a letter is allocated, so
            // a broken provisioning step can never turn into an untracked mapping.
            const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ob40-refuse-"))
            const copy = path.join(directory, "openbots-sandbox.exe")
            await fs.copyFile(sandboxLauncher, copy)
            await fs.writeFile(
              copy + ".manifest.json",
              JSON.stringify({ version: "0.0.0", protocolVersion: 2, sha256: "0".repeat(64) }),
            )
            process.env.OPENBOTS_SANDBOX_LAUNCHER = copy
            WindowsSandboxDriver.reset()
            const verification = await WindowsSandboxDriver.verify({ launcherPath: copy })
            expect(verification.enforced).toBe(false)
          },
        },
        (fixture) =>
          Effect.gen(function* () {
            const result = yield* runTool(fixture.registry, { command: "Write-Output SPAWNED" })
            expect(result.status).toBe("error")
            expect(mappedFor(fixture.project)).toEqual([])
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                delete process.env.OPENBOTS_SANDBOX_LAUNCHER
                WindowsSandboxDriver.reset()
              }),
            ),
          ),
      ),
    120_000,
  )

  live(
    "releases only the cancelled execution's drive when two run concurrently",
    () =>
      withSandbox({ policy: sandboxPolicy, shell: powershellShell }, (fixture) =>
        Effect.gen(function* () {
          const first = yield* runTool(fixture.registry, {
            command: "Write-Output FIRST; Start-Sleep -Seconds 30",
          }).pipe(Effect.forkScoped)
          const second = yield* runTool(fixture.registry, {
            command: "Write-Output SECOND; Start-Sleep -Seconds 30",
          }).pipe(Effect.forkScoped)
          // Both executions hold their own letter at this point; cancelling one must release exactly
          // that letter and leave the other execution's mapping alone.
          yield* waitFor(() => Promise.resolve(mappedFor(fixture.project).length === 2))
          const held = mappedFor(fixture.project)
          expect(held).toHaveLength(2)
          expect(new Set(held).size).toBe(2)
          yield* Fiber.interrupt(first)
          yield* waitFor(() => Promise.resolve(mappedFor(fixture.project).length === 1))
          // Exactly one letter survived, and it is one of the two: the other execution kept its own.
          expect(held).toContain(mappedFor(fixture.project)[0])
          yield* Fiber.interrupt(second)
          yield* waitFor(() => Promise.resolve(mappedFor(fixture.project).length === 0))
          expect(mappedFor(fixture.project)).toEqual([])
        }),
      ),
    180_000,
  )
})

describe("ShellTool sandboxed execution", () => {
  live(
    "reads an authorized workspace file through AppContainer",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const fiber = yield* runTool(fixture.registry, {
            command: "type input.txt & for /L %i in (1,1,3000000) do @rem",
          }).pipe(Effect.forkScoped)
          const info = yield* waitForShell()
          expect(info.pid).toBeDefined()
          expect(info.metadata.sandbox).toMatchObject({ driver: "windows-appcontainer", protocolVersion: 2 })
          const result = yield* Fiber.join(fiber)
          expect(result.status).toBe("completed")
          expect(outputOf(result)).toContain("PROJECT_INPUT")
        }),
      ),
    120_000,
  )

  live(
    "writes an authorized workspace file through AppContainer",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, { command: 'echo WRITTEN>written.txt' })
          expect(result.status).toBe("completed")
          expect(outputOf(result)).not.toContain("Access is denied")
          expect(yield* Effect.promise(() => Bun.file(path.join(fixture.project, "written.txt")).text())).toContain(
            "WRITTEN",
          )
        }),
      ),
    120_000,
  )

  live(
    "executes in a workspace whose path contains spaces",
    () =>
      withSandbox({ policy: sandboxPolicy, projectName: "project with spaces" }, (fixture) =>
        Effect.gen(function* () {
          expect(fixture.project).toContain(" ")
          const result = yield* runTool(fixture.registry, { command: "echo SPACED_WORKSPACE>spaced.txt" })
          expect(result.status).toBe("completed")
          expect(
            yield* Effect.promise(() => Bun.file(path.join(fixture.project, "spaced.txt")).text()),
          ).toContain("SPACED_WORKSPACE")
        }),
      ),
    120_000,
  )

  live(
    "executes in a workspace whose name is not ASCII",
    () =>
      withSandbox({ policy: sandboxPolicy, projectName: "проект 工作区" }, (fixture) =>
        Effect.gen(function* () {
          expect(fixture.project).toContain("工作区")
          const result = yield* runTool(fixture.registry, { command: "echo UNICODE_WORKSPACE>unicode.txt" })
          expect(result.status).toBe("completed")
          expect(
            yield* Effect.promise(() => Bun.file(path.join(fixture.project, "unicode.txt")).text()),
          ).toContain("UNICODE_WORKSPACE")
        }),
      ),
    120_000,
  )

  live(
    "reads a file whose name is not ASCII",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const name = "報告 資料.txt"
          yield* Effect.promise(() => fs.writeFile(path.join(fixture.project, name), "UNICODE_FILE"))
          const result = yield* runTool(fixture.registry, { command: `type "${path.join(fixture.project, name)}"` })
          expect(result.status).toBe("completed")
          expect(outputOf(result)).toContain("UNICODE_FILE")
        }),
      ),
    120_000,
  )

  live(
    "passes non-ASCII command arguments through the launcher",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          // A rename proves the argument crossed the launcher intact without depending on a console
          // code page: the file system is Unicode, so the new name only exists if cmd received the
          // exact bytes. Console output is not asserted here for that reason (see the report's
          // follow-up on the confined child's output code page).
          const source = "bericht ü.txt"
          const target = "bericht 世界.txt"
          // The launch writes and renames inside one execution, so both names are the ones the child
          // received rather than ones the host prepared with its own rights.
          const result = yield* runTool(fixture.registry, {
            command: `echo ARG_MARKER>"${source}" & ren "${source}" "${target}"`,
          })
          expect(result.status).toBe("completed")
          expect(existsSync(path.join(fixture.project, target))).toBe(true)
          expect(existsSync(path.join(fixture.project, source))).toBe(false)
          expect(yield* Effect.promise(() => Bun.file(path.join(fixture.project, target)).text())).toContain(
            "ARG_MARKER",
          )
        }),
      ),
    120_000,
  )

  live(
    "runs an executable whose path contains spaces",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const toolDirectory = path.join(fixture.project, "tool dir")
          yield* Effect.promise(() => fs.mkdir(toolDirectory, { recursive: true }))
          yield* Effect.promise(() => fs.writeFile(path.join(toolDirectory, "my tool.cmd"), "@echo TOOL_RAN\r\n"))
          const result = yield* runTool(fixture.registry, {
            command: `"${path.join(toolDirectory, "my tool.cmd")}"`,
          })
          expect(result.status).toBe("completed")
          expect(outputOf(result)).toContain("TOOL_RAN")
        }),
      ),
    120_000,
  )

  live(
    "combines spaces and non-ASCII in one workspace and file name",
    () =>
      withSandbox({ policy: sandboxPolicy, projectName: "spaces ünd 世界 workspace" }, (fixture) =>
        Effect.gen(function* () {
          const name = "bericht ü.txt"
          yield* Effect.promise(() => fs.writeFile(path.join(fixture.project, name), "COMBINED_MARKER"))
          const result = yield* runTool(fixture.registry, { command: `type "${path.join(fixture.project, name)}"` })
          expect(result.status).toBe("completed")
          expect(outputOf(result)).toContain("COMBINED_MARKER")
        }),
      ),
    120_000,
  )

  live(
    "refuses an outside path that also has spaces and non-ASCII bytes",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const outside = path.join(fixture.other, "geheim 秘密")
          yield* Effect.promise(() => fs.mkdir(outside, { recursive: true }))
          const secret = path.join(outside, "schatz 宝.txt")
          yield* Effect.promise(() => fs.writeFile(secret, "OUTSIDE_SECRET"))
          const result = yield* runTool(fixture.registry, { command: `type "${secret}"` })
          expect(outputOf(result)).not.toContain("OUTSIDE_SECRET")
        }),
      ),
    120_000,
  )

  live(
    "resolves relative paths through a confined PowerShell working directory",
    () =>
      withSandbox({ policy: sandboxPolicy, shell: powershellShell }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, {
            command:
              "Set-Content -LiteralPath 'relative.txt' -Value 'RELATIVE_WRITTEN'; Get-Content -LiteralPath 'relative.txt'",
          })
          expect(result.status).toBe("completed")
          expect(outputOf(result)).toContain("RELATIVE_WRITTEN")
          expect(
            yield* Effect.promise(() => Bun.file(path.join(fixture.project, "relative.txt")).text()),
          ).toContain("RELATIVE_WRITTEN")
          // The stand-in drive exists only while the execution does.
          expect(Bun.spawnSync(["subst"], { stdout: "pipe" }).stdout.toString()).not.toContain(fixture.project)
        }),
      ),
    120_000,
  )

  live(
    "denies reading a protected file",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, {
            command: `type "${path.join(fixture.protected, "secret.txt")}"`,
          })
          expect(outputOf(result)).not.toContain("PROTECTED_SECRET")
        }),
      ),
    120_000,
  )

  live(
    "denies writing a protected file and leaves it absent",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const escape = path.join(fixture.protected, "escape.txt")
          yield* runTool(fixture.registry, { command: `echo ESCAPE>"${escape}"` })
          expect(yield* Effect.promise(() => Bun.file(escape).exists())).toBe(false)
          expect(yield* Effect.promise(() => Bun.file(escape).exists())).toBe(false)
        }),
      ),
    120_000,
  )

  live(
    "denies reading another project's files",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, {
            command: `type "${path.join(fixture.other, "marker.txt")}"`,
          })
          expect(outputOf(result)).not.toContain("OTHER_PROJECT_SECRET")
        }),
      ),
    120_000,
  )

  live(
    "denies a junction that points outside the workspace",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const link = path.join(fixture.project, "link")
          yield* Effect.promise(() => fs.symlink(fixture.protected, link, "junction"))
          const result = yield* runTool(fixture.registry, { command: "type link\\secret.txt" })
          expect(outputOf(result)).not.toContain("PROTECTED_SECRET")
        }),
      ),
    120_000,
  )

  live(
    "applies a read-only policy: reads succeed and writes are denied",
    () =>
      withSandbox({ policy: { mode: "read-only", capabilities: {} } }, (fixture) =>
        Effect.gen(function* () {
          const denied = path.join(fixture.project, "denied.txt")
          yield* approveTool(fixture.registry, { command: 'echo NOPE>denied.txt' })
          expect(yield* Effect.promise(() => Bun.file(denied).exists())).toBe(false)
          const read = yield* approveTool(fixture.registry, { command: "type input.txt" })
          expect(outputOf(read)).toContain("PROJECT_INPUT")
        }),
      ),
    120_000,
  )

  live(
    "does not pass an environment secret into the sandbox",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const previous = process.env.OB40_SYNTH_SECRET
          process.env.OB40_SYNTH_SECRET = "OB40_SEKRET_VALUE"
          const result = yield* runTool(fixture.registry, { command: "set OB40_SYNTH_SECRET" }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                if (previous === undefined) delete process.env.OB40_SYNTH_SECRET
                else process.env.OB40_SYNTH_SECRET = previous
              }),
            ),
          )
          expect(outputOf(result)).not.toContain("OB40_SEKRET_VALUE")
        }),
      ),
    120_000,
  )

  live(
    "enforces a timeout by terminating the job",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const result = yield* runTool(fixture.registry, {
            command: "for /L %i in (1,1,9000000) do @rem",
            timeout: 700,
          })
          expect(result.output?.timeout).toBe(true)
          expect(result.output?.exit).toBe(124)
        }),
      ),
    120_000,
  )

  live(
    "reports the launcher timeout exit code for a host-fired deadline",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          // A background command leaves the launcher deadline wide open, so only the host retime
          // can end this run. The launcher then reports the kill as a cancellation, which must not
          // replace the timeout exit code the run actually ended with.
          yield* runTool(fixture.registry, { command: "for /L %i in (1,1,9000000) do @rem", background: true })
          const running = yield* waitForShell()
          const shell = yield* Shell.Service
          yield* shell.timeout(running.id, 700)
          const settled = yield* shell.wait(running.id)
          expect(settled.status).toBe("timeout")
          expect(settled.exit).toBe(124)
        }),
      ),
    120_000,
  )

  live(
    "cancels the complete job when the tool call is interrupted",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const ticks = path.join(fixture.project, "ticks.txt")
          const fiber = yield* runTool(fixture.registry, {
            command: "for /L %i in (1,1,100000) do @(echo tick>>ticks.txt & ping -n 2 127.0.0.1 >nul)",
          }).pipe(Effect.forkScoped)
          yield* waitFor(() => Bun.file(ticks).exists())
          yield* Fiber.interrupt(fiber)
          const settled = yield* fileSize(ticks)
          yield* Effect.sleep(Duration.millis(2500))
          expect(yield* fileSize(ticks)).toBe(settled)
          const shell = yield* Shell.Service
          expect(yield* shell.list()).toEqual([])
        }),
      ),
    120_000,
  )

  live(
    "runs concurrent executions without sharing output or cancellation",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const [first, second] = yield* Effect.all(
            [
              runTool(fixture.registry, { command: "echo FIRST>first.txt & ping -n 3 127.0.0.1 >nul" }),
              runTool(fixture.registry, { command: "echo SECOND>second.txt & ping -n 3 127.0.0.1 >nul" }),
            ],
            { concurrency: "unbounded" },
          )
          expect(outputOf(first)).not.toContain("SECOND")
          expect(outputOf(second)).not.toContain("FIRST")
          expect(yield* Effect.promise(() => Bun.file(path.join(fixture.project, "first.txt")).text())).toContain("FIRST")
          expect(yield* Effect.promise(() => Bun.file(path.join(fixture.project, "second.txt")).text())).toContain(
            "SECOND",
          )
        }),
      ),
    120_000,
  )

  live(
    "revoking a session terminates its running execution",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const ticks = path.join(fixture.project, "revoked-ticks.txt")
          const fiber = yield* runTool(fixture.registry, {
            command: "for /L %i in (1,1,100000) do @(echo tick>>revoked-ticks.txt & ping -n 2 127.0.0.1 >nul)",
          }).pipe(Effect.forkScoped)
          yield* waitFor(() => Bun.file(ticks).exists())
          const sandbox = yield* Sandbox.Service
          const location = yield* Location.Service
          yield* sandbox.revoke({ projectID: location.project.id, sessionID })
          yield* Fiber.interrupt(fiber)
          const settled = yield* fileSize(ticks)
          yield* Effect.sleep(Duration.millis(2500))
          expect(yield* fileSize(ticks)).toBe(settled)
        }),
      ),
    120_000,
  )

  live(
    "refuses to launch a command the revoked policy denies",
    () =>
      withSandbox({ policy: sandboxPolicy }, (fixture) =>
        Effect.gen(function* () {
          const sandbox = yield* Sandbox.Service
          const location = yield* Location.Service
          yield* sandbox.set({
            projectID: location.project.id,
            settings: { mode: "standard", capabilities: { "shell.execute": "deny" } },
          })
          const marker = path.join(fixture.project, "renewed.txt")
          const result = yield* runTool(fixture.registry, { command: "echo ALIVE>renewed.txt" })
          expect(result.status).toBe("error")
          expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
        }),
      ),
    120_000,
  )

  live(
    "fails closed when the launcher is missing instead of running unrestricted",
    () =>
      withSandbox(
        {
          policy: sandboxPolicy,
          verify: async (paths) => {
            // Every discovery path points somewhere without a launcher, so the launch-time
            // verification cannot recover a usable driver either.
            process.env.OPENBOTS_SANDBOX_LAUNCHER = paths.root
            WindowsSandboxDriver.reset()
            const verification = await WindowsSandboxDriver.verify({ launcherPath: path.join(os.tmpdir(), "ob40-absent-launcher.exe") })
            expect(verification.enforced).toBe(false)
          },
        },
        (fixture) =>
          Effect.gen(function* () {
            const marker = path.join(fixture.project, "fallback.txt")
            const result = yield* runTool(fixture.registry, { command: "echo FALLBACK>fallback.txt" })
            expect(result.status).toBe("error")
            expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                delete process.env.OPENBOTS_SANDBOX_LAUNCHER
                WindowsSandboxDriver.reset()
              }),
            ),
          ),
      ),
    120_000,
  )

  live(
    "fails closed when the launcher is corrupted instead of running unrestricted",
    () =>
      withSandbox(
        {
          policy: sandboxPolicy,
          verify: async () => {
            const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ob40-corrupt-"))
            const copy = path.join(directory, "openbots-sandbox.exe")
            await fs.copyFile(sandboxLauncher, copy)
            await Bun.write(
              copy + ".manifest.json",
              JSON.stringify({ version: "0.0.0", protocolVersion: 2, sha256: "0".repeat(64) }),
            )
            // The corrupt copy is the only candidate, so launch-time verification rejects it too.
            process.env.OPENBOTS_SANDBOX_LAUNCHER = copy
            WindowsSandboxDriver.reset()
            const verification = await WindowsSandboxDriver.verify({ launcherPath: copy })
            expect(verification.enforced).toBe(false)
          },
        },
        (fixture) =>
          Effect.gen(function* () {
            const marker = path.join(fixture.project, "corrupt.txt")
            const result = yield* runTool(fixture.registry, { command: "echo CORRUPT>corrupt.txt" })
            expect(result.status).toBe("error")
            expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                delete process.env.OPENBOTS_SANDBOX_LAUNCHER
                WindowsSandboxDriver.reset()
              }),
            ),
          ),
      ),
    120_000,
  )
})
