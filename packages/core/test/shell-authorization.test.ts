import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer, Stream } from "effect"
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
import { Shell } from "@openbots/core/shell"
import { ShellSelect } from "@openbots/core/shell/select"
import { ShellParse } from "@openbots/core/shell/parse"
import { ShellTool } from "@openbots/core/tool/plugin/shell"
import { Tool } from "@openbots/core/tool"
import { testEffect } from "./lib/effect"
import { recordingEnvironmentLayer } from "./fixture/environment"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { tmpdir } from "./fixture/tmpdir"
import { toolIdentity, executeTool, registerToolPlugin } from "./lib/tool"

const sessionID = Session.ID.make("ses_shell_auth_test")
const sessionModel = Model.Ref.make({ id: Model.ID.make("test"), providerID: Provider.ID.make("test") })

const executionNode = makeGlobalNode({
  service: SessionExecution.Service,
  layer: Layer.effect(
    SessionExecution.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const store = yield* SessionStore.Service
      const complete = Effect.fn("ShellAuthTest.complete")(function* (id: Session.ID) {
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
        yield* bus.publish(SessionEvent.Text.Started, { sessionID: id, assistantMessageID, ordinal: 0 })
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
  name: "test/shell-auth-plugins",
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

/**
 * Records every command that reaches the real spawner. `Shell.Service.create` runs the permission
 * check inside its `before` hook, so the process seam is the only place that proves nothing started.
 */
const spawns: Parameters<typeof recordingEnvironmentLayer>[0] = []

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
])
const replacements = [
  SessionExecution.node.replace(executionNode),
  Global.node.replace(tempGlobalLayer),
  PluginSupervisor.node.replace(shellPluginSupervisor),
  Environment.node.replace(recordingEnvironmentLayer(spawns)),
  offlineModels,
] satisfies LayerNode.Replacements

const it = testEffect(AppNodeBuilder.build(LayerNode.group([nodes, PermissionSaved.node]), replacements))
const scanner = testEffect(Layer.empty)

const call = (input: typeof ShellTool.Input.Type, id = "call-shell") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name: "shell", input },
})

const withWorkspace = <A, E, R>(
  body: (context: { registry: Tool.Interface; active: string; outside: string; marker: string }) => Effect.Effect<A, E, R>,
) =>
  Effect.acquireUseRelease(
    Effect.promise(() => tmpdir()),
    (tmp) =>
      Effect.gen(function* () {
        const fixture = {
          active: path.join(tmp.path, "active"),
          outside: path.join(tmp.path, "outside"),
          marker: path.join(tmp.path, "active", "marker"),
        }
        yield* Effect.promise(() => Promise.all([fs.mkdir(fixture.active), fs.mkdir(fixture.outside)]))
        const sessions = yield* Session.Service
        const ref = Location.Ref.make({ directory: AbsolutePath.make(fixture.active) })
        yield* sessions.create({ id: sessionID, title: "shell authorization", location: ref, model: sessionModel })
        const locations = yield* LocationServiceMap.Service
        return yield* Effect.gen(function* () {
          const plugins = yield* Plugin.Service
          yield* plugins.awaitActivation
          const registry = yield* Tool.Service
          return yield* body({ ...fixture, registry })
        }).pipe(
          Effect.provide(locations.get(ref)),
          Effect.ensuring(
            Effect.gen(function* () {
              yield* Effect.sync(() => {
                spawns.length = 0
              })
              yield* locations.invalidate(ref)
            }),
          ),
        )
      }),
    (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]().then(() => undefined)),
  )

const setRules = (rules: Permission.Ruleset) =>
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(toolIdentity.agent, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })

describe("shell authorization", () => {
  it.live("a denied command never reaches the shell service", () =>
    withWorkspace(({ registry, marker }) =>
      Effect.gen(function* () {
        yield* setRules([{ action: "shell", resource: "*", effect: "deny" }])
        const settled = yield* executeTool(registry, call({ command: `printf reached > '${marker}'` }))
        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("Permission denied: shell")
        expect(spawns).toEqual([])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }),
    ),
  )

  it.live("a command awaiting approval does not spawn until it is answered", () =>
    withWorkspace(({ registry, marker }) =>
      Effect.gen(function* () {
        yield* setRules([])
        const permission = yield* Permission.Service
        const bus = yield* Bus.Service
        const asked = yield* Deferred.make<Permission.Request>()
        yield* bus
          .subscribe(Permission.Event.Asked)
          .pipe(
            Stream.runForEach((event) =>
              event.data.action === "shell" ? Deferred.succeed(asked, event.data).pipe(Effect.asVoid) : Effect.void,
            ),
            Effect.forkChild,
          )
        const fiber = yield* executeTool(registry, call({ command: `printf reached > '${marker}'` })).pipe(Effect.forkChild)
        const request = yield* Deferred.await(asked)
        // Nothing has spawned while the request is pending, and no marker exists yet.
        expect(spawns).toEqual([])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
        yield* permission.reply({ requestID: request.id, reply: "reject" })
        expect((yield* Fiber.await(fiber))._tag).toBe("Failure")
        expect(spawns).toEqual([])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }),
    ),
  )

  it.live("a denied external working directory never reaches the shell service", () =>
    withWorkspace(({ registry, outside, marker }) =>
      Effect.gen(function* () {
        yield* setRules([
          { action: "shell", resource: "*", effect: "allow" },
          { action: "external_directory", resource: "*", effect: "deny" },
        ])
        const settled = yield* executeTool(
          registry,
          call({ command: `printf reached > '${marker}'`, workdir: outside }),
        )
        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("Permission denied: external_directory")
        expect(spawns).toEqual([])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }),
    ),
  )

  it.live("a rejected external working directory never reaches the shell service", () =>
    withWorkspace(({ registry, outside, marker }) =>
      Effect.gen(function* () {
        yield* setRules([{ action: "shell", resource: "*", effect: "allow" }])
        const permission = yield* Permission.Service
        const bus = yield* Bus.Service
        const asked = yield* Deferred.make<Permission.Request>()
        yield* bus
          .subscribe(Permission.Event.Asked)
          .pipe(
            Stream.runForEach((event) =>
              event.data.action === "external_directory"
                ? Deferred.succeed(asked, event.data).pipe(Effect.asVoid)
                : Effect.void,
            ),
            Effect.forkChild,
          )
        const fiber = yield* executeTool(
          registry,
          call({ command: `printf reached > '${marker}'`, workdir: outside }),
        ).pipe(Effect.forkChild)
        const request = yield* Deferred.await(asked)
        expect(request.resources).toEqual([path.join(outside, "*").replaceAll("\\", "/")])
        expect(spawns).toEqual([])
        yield* permission.reply({ requestID: request.id, reply: "reject" })
        expect((yield* Fiber.await(fiber))._tag).toBe("Failure")
        expect(spawns).toEqual([])
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }),
    ),
  )

  it.live("a missing working directory fails before any process starts", () =>
    withWorkspace(({ registry, active }) =>
      Effect.gen(function* () {
        yield* setRules([
          { action: "shell", resource: "*", effect: "allow" },
          { action: "external_directory", resource: "*", effect: "allow" },
        ])
        const missing = path.join(active, "missing")
        const settled = yield* executeTool(registry, call({ command: "printf hi", workdir: missing }))
        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain(`Working directory does not exist: ${missing}`)
        expect(spawns).toEqual([])
      }),
    ),
  )
})

describe("command resource granularity", () => {
  // R-3: the whole redirected statement is the resource, so a launcher cannot smuggle a
  // payload past an approval that was granted for a different command.
  for (const portable of [false, true]) {
    const label = portable ? "native" : "legacy"
    scanner.effect(`${label}: a launcher payload is part of the approved resource`, () =>
      Effect.gen(function* () {
        const cwd = AbsolutePath.make(process.cwd())
        const safe = yield* ShellParse.scan(`sh -c 'printf hi > marker'`, "sh", cwd, { portable })
        const unsafe = yield* ShellParse.scan(`sh -c 'printf gone > marker'`, "sh", cwd, { portable })
        expect(safe.commands).toEqual([{ resource: `sh -c 'printf hi > marker'`, save: "sh *" }])
        expect(unsafe.commands[0]?.resource).not.toBe(safe.commands[0]?.resource)
        // An exact approval for the harmless payload does not authorise the other one.
        const rules: Permission.Ruleset = [
          { action: "shell", resource: `sh -c 'printf hi > marker'`, effect: "allow" },
        ]
        expect(Permission.evaluate("shell", safe.commands[0]!.resource, rules).effect).toBe("allow")
        expect(Permission.evaluate("shell", unsafe.commands[0]!.resource, rules).effect).toBe("ask")
      }),
    )
  }

  it.effect("records that an always approval is the launcher wildcard, not the payload", () =>
    Effect.gen(function* () {
      const cwd = AbsolutePath.make(process.cwd())
      const parsed = yield* ShellParse.scan(`sh -c 'printf anything > anywhere'`, "sh", cwd, { portable: true })
      expect(parsed.commands[0]).toEqual({ resource: `sh -c 'printf anything > anywhere'`, save: "sh *" })
      // Choosing `always` on this prompt saves `sh *`, which then covers any sh payload. Recorded as
      // the approved granularity (plan §6 R-3), not a defect; `once` remains the narrow choice.
      const saved: Permission.Ruleset = [{ action: "shell", resource: "sh *", effect: "allow" }]
      expect(Permission.evaluate("shell", `sh -c 'printf later > elsewhere'`, saved).effect).toBe("allow")
    }),
  )
})
