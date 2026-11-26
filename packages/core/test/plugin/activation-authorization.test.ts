import { describe, expect, setDefaultTimeout } from "bun:test"
import path from "path"
import { Duration, Effect, Layer, LayerMap } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { ExtensionApproval as Approvals } from "@openbots/core/extension-repository/approval"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { ManagedPolicy } from "@openbots/core/managed-policy"
import { Instance } from "@openbots/core/instance"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Location } from "@openbots/core/location"
import { Plugin } from "@openbots/core/plugin"
import { SdkPlugins } from "@openbots/core/plugin/sdk"
import { AbsolutePath } from "@openbots/core/schema"
import { tempGlobalLayer } from "../fixture/global"
import { offlineModels } from "../fixture/models"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"

/**
 * No external plugin runs without an authorization record.
 *
 * Discovery (`plugin/`, `plugins/`) and configuration are both ways to get code into the process
 * without going through the install dialog. Activation therefore asks the approval store which
 * sources were already authorized, and refuses everything else before the module is imported.
 */

setDefaultTimeout(30_000)

const marker = "openbotsUnauthorizedPluginRan"

// Module-scope side effect: it runs on import, so seeing it proves the gate was too late.
const plugin = `Object.assign(globalThis, { ${marker}: true })
export default {
  id: "greeter",
  async setup(ctx) {
    await ctx.command.transform((editor) => editor.add({ name: "greet", execute: async () => {} }))
  },
}`

const authorized = new Set<string>()
const approvals = Layer.mock(Approvals.Service, { approved: () => Effect.succeed(new Set(authorized)) })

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
      ManagedPolicy.node.replace(Layer.succeed(ManagedPolicy.Service, managed)),
      offlineModels,
      Watcher.node.replace(Layer.succeed(Watcher.Service, watcher)),
      Approvals.node.replace(approvals),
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
      Approvals.node.replace(approvals),
    ],
  ).pipe(Layer.provideMerge(Watcher.testLayer)),
)

/** Activates the location and returns the inventory the plugin screen would show. */
const inventory = (directory: string) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    return yield* Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      return yield* plugins.list()
    }).pipe(
      Effect.scoped,
      Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory) }))),
    )
  })

const blocked = (entries: readonly Plugin.Info[]) => entries.find((entry) => entry.source.type !== "builtin")

describe("plugin activation authorization", () => {
  it.live("refuses a discovered plugin that has no authorization record, before importing it", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      expect(globalThis).not.toHaveProperty(marker)
      yield* Effect.promise(() => Bun.write(path.join(directory.path, ".openbots/plugins/greeter.ts"), plugin))

      const entry = blocked(yield* inventory(directory.path))

      expect(entry).toMatchObject({
        source: { type: "local" },
        state: { status: "failed", error: expect.stringContaining("authorization record") },
      })
      // The refusal happens before the import, so no module-scope code ran.
      expect(globalThis).not.toHaveProperty(marker)
    }),
  )

  it.live("runs the same plugin once its source is authorized", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const file = path.join(directory.path, ".openbots/plugins/greeter.ts")
      yield* Effect.promise(() => Bun.write(file, plugin))
      authorized.add(`local:${file}`)

      const entries = yield* inventory(directory.path)

      expect(blocked(entries)?.state).toEqual({ status: "active" })
      expect(globalThis).toHaveProperty(marker)
      authorized.delete(`local:${file}`)
    }),
  )

  it.live("refuses a configured package that was never approved", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      yield* Effect.promise(() =>
        Bun.write(
          path.join(directory.path, ".openbots/openbots.json"),
          JSON.stringify({ plugins: ["openbots-plugin-unapproved"] }),
        ),
      )

      const entry = blocked(yield* inventory(directory.path))

      expect(entry).toMatchObject({
        source: { type: "package", target: "openbots-plugin-unapproved" },
        state: { status: "failed", error: expect.stringContaining("authorization record") },
      })
    }),
  )

  it.live("runs a configured package once its target is authorized", () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const root = path.join(directory.path, "external/greeter")
      yield* Effect.promise(async () => {
        await Bun.write(path.join(root, "index.ts"), plugin)
        await Bun.write(path.join(directory.path, ".openbots/openbots.json"), JSON.stringify({ plugins: [root] }))
      })
      authorized.add(`local:${root}`)

      const entries = yield* inventory(directory.path)

      expect(blocked(entries)?.state).toEqual({ status: "active" })
      authorized.delete(`local:${root}`)
    }),
  )
})
