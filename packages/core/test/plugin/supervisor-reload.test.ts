import { describe, expect, setDefaultTimeout } from "bun:test"
import path from "path"
import { Duration, Effect, Layer, LayerMap } from "effect"
import { define } from "@openbots/plugin/effect/plugin"
import { Event } from "@openbots/schema/config"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { Npm } from "@openbots/util/npm"
import { Bus } from "@openbots/core/bus"
import { Command } from "@openbots/core/command"
import { Database } from "@openbots/core/database/database"
import { ExtensionApproval as Approvals } from "@openbots/core/extension-repository/approval"
import { SandboxDriver } from "@openbots/core/sandbox/driver"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { ManagedPolicy } from "@openbots/core/managed-policy"
import { Instance } from "@openbots/core/instance"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Location } from "@openbots/core/location"
import { Plugin } from "@openbots/core/plugin"
import { SdkPlugins } from "@openbots/core/plugin/sdk"
import { AbsolutePath } from "@openbots/core/schema"
import { tempGlobalLayer } from "../fixture/global"
import { approveAll } from "../fixture/extension-approval"
import { streaming } from "../fixture/sandbox-driver"
import { offlineModels } from "../fixture/models"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"

/**
 * Reload behaviour for external plugin sources, after MP-WP05A closed the in-process route.
 *
 * A driver that reports `streaming` says it can host a long-running process; it does not make this
 * process allowed to host one. `PluginSupervisor` therefore never calls `PluginModule.load` for an
 * external target, so every reload trigger re-evaluates the same refusal and no module-scope code
 * runs. What this file pins is that the refusal is stable across the watcher, configuration and bus
 * triggers, and that trusted plugins keep working through them.
 *
 * Worker-side reload semantics (helper edits, RPC method replacement, a failed revision retaining
 * the running generation) move into the isolated worker in MP-WP05B and are not observable until
 * that worker exists.
 */

setDefaultTimeout(30_000)

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: (name) => Effect.succeed({ directory: "", name }),
    resolve: (name) => Effect.succeed({ directory: "", name }),
    manifest: () => Effect.succeed({}),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory: "", name }),
    which: () => Effect.undefined,
  }),
)

const instances = Layer.effect(
  LocationServiceMap.Service,
  Effect.gen(function* () {
    const watcher = yield* Watcher.Test
    const managed = yield* ManagedPolicy.Service
    const map = yield* LayerMap.make((ref: Location.Ref) => Instance.layer(ref, { replacements: bindings }), {
      idleTimeToLive: Duration.infinity,
    })
    const bindings: LayerNode.Replacements = [
      Global.node.replace(tempGlobalLayer),
      Approvals.node.replace(approveAll),
      SandboxDriver.node.replace(streaming),
      ManagedPolicy.node.replace(Layer.succeed(ManagedPolicy.Service, managed)),
      offlineModels,
      Npm.node.replace(npmLayer),
      Watcher.node.replace(Layer.succeed(Watcher.Service, watcher)),
      LocationServiceMap.node.replace(Layer.succeed(LocationServiceMap.Service, map)),
      Instance.node.replace(
        Layer.succeed(Instance.Service, {
          provide: (session) => Effect.provide(map.get(session.location)),
        }),
      ),
    ]
    return map
  }),
).pipe(Layer.provide(Watcher.testLayer), Layer.provide(ManagedPolicy.layer))

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([ManagedPolicy.node, Database.node, Bus.node, SdkPlugins.node, LocationServiceMap.node]),
    [
      Global.node.replace(tempGlobalLayer),
      offlineModels,
      LocationServiceMap.node.replace(instances),
      Approvals.node.replace(approveAll),
      SandboxDriver.node.replace(streaming),
    ],
  ).pipe(Layer.provideMerge(Watcher.testLayer)),
)

const greeter = (command: string) => `export default {
  id: "greeter",
  async setup(ctx) {
    await ctx.command.transform((editor) => editor.add({ name: "${command}", execute: async () => {} }))
  },
}`

/**
 * The refusal an external target reports. Selected by source kind, because an SDK plugin is also
 * non-builtin and stays active: the point of these cases is that only external code is refused.
 */
const refusal = (inventory: readonly Plugin.Info[]) =>
  inventory.find(
    (entry) =>
      (entry.source.type === "local" || entry.source.type === "package") && entry.state.status === "failed",
  )

describe("PluginSupervisor reload", () => {
  it.live("re-reports the refusal for a discovered plugin without importing it", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const file = path.join(directory.path, ".openbots/plugins/greeter.ts")
      const marker = path.join(directory.path, "ran.txt")
      yield* Effect.promise(() =>
        Bun.write(file, `await Bun.write(${JSON.stringify(marker)}, "ran"); ${greeter("greet-v1")}`),
      )
      const bus = yield* Bus.Service
      const watcher = yield* Watcher.Test
      const locations = yield* LocationServiceMap.Service
      yield* Effect.gen(function* () {
        const plugins = yield* Plugin.Service
        yield* plugins.awaitActivation
        const first = refusal(yield* plugins.list())
        expect(first?.state.status).toBe("failed")

        // Every trigger re-evaluates; none of them may turn the refusal into an import.
        yield* bus.publish(Event.Updated, {})
        yield* watcher.emit({ path: file, type: "update" })
        yield* plugins.awaitActivation

        expect(refusal(yield* plugins.list())?.state.status).toBe("failed")
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }).pipe(
        Effect.scoped,
        Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory.path) }))),
      )
    }),
  )

  it.live("reports a configured package as refused without resolving or importing it", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const root = path.join(directory.path, "external/greeter")
      const marker = path.join(directory.path, "ran.txt")
      yield* Effect.promise(async () => {
        await Bun.write(
          path.join(root, "index.ts"),
          `await Bun.write(${JSON.stringify(marker)}, "ran"); ${greeter("greet-pkg")}`,
        )
        await Bun.write(path.join(directory.path, ".openbots/openbots.json"), JSON.stringify({ plugins: [root] }))
      })
      const bus = yield* Bus.Service
      const locations = yield* LocationServiceMap.Service
      yield* Effect.gen(function* () {
        const plugins = yield* Plugin.Service
        const commands = yield* Command.Service
        yield* plugins.awaitActivation
        expect(refusal(yield* plugins.list())?.state.status).toBe("failed")
        yield* bus.publish(Event.Updated, {})
        yield* plugins.awaitActivation
        expect(yield* commands.get("greet-pkg")).toBeUndefined()
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }).pipe(
        Effect.scoped,
        Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory.path) }))),
      )
    }),
  )

  it.live("keeps trusted plugins active while an external target is refused", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const marker = path.join(directory.path, "ran.txt")
      yield* Effect.promise(() =>
        Bun.write(
          path.join(directory.path, ".openbots/plugins/greeter.ts"),
          `await Bun.write(${JSON.stringify(marker)}, "ran"); ${greeter("greet-external")}`,
        ),
      )
      const sdk = yield* SdkPlugins.Service
      yield* sdk.register(
        define({
          id: "trusted",
          effect: () => Effect.void,
        }),
      )
      const bus = yield* Bus.Service
      const locations = yield* LocationServiceMap.Service
      yield* Effect.gen(function* () {
        const plugins = yield* Plugin.Service
        yield* plugins.awaitActivation
        yield* bus.publish(Event.Updated, {})
        yield* plugins.awaitActivation

        const inventory = yield* plugins.list()
        expect(inventory).toContainEqual(expect.objectContaining({ id: "trusted", state: { status: "active" } }))
        expect(refusal(inventory)?.state.status).toBe("failed")
        // Built-ins still supply their own commands, so the refusal is scoped to external code.
        expect(inventory.some((entry) => entry.id?.startsWith("tool.") && entry.state.status === "active")).toBe(true)
        expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(false)
      }).pipe(
        Effect.scoped,
        Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory.path) }))),
      )
    }),
  )
})
