import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import { Duration, Effect, Layer, LayerMap } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { BuiltinAgent } from "@openbots/core/builtin-agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { Instance } from "@openbots/core/instance"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Permission } from "@openbots/core/permission"
import { Plugin } from "@openbots/core/plugin"
import { AbsolutePath } from "@openbots/core/schema"
import { Tool } from "@openbots/core/tool"
import { Global } from "@openbots/util/global"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"

/**
 * A specialist's `tools` list is guidance the model follows, so a name that no plugin registers
 * sends it after a tool it can never call. These tests boot the real instance graph, let every
 * tool plugin activate, and compare the catalog against what the registry actually holds. The
 * catalog is product data that changes without a compiler error, so the registry is the only
 * source of truth worth asserting against.
 */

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
      Permission.node.replace(permissionLayer({ assert: () => Effect.void })),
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

/** Runs a body inside a location's real instance after every plugin has finished activating. */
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

it.effect("every built-in agent recommends only tools the production registry registers", () =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-agent-tools-")))
    const result = yield* at(root, () =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const registered = new Set((yield* registry.list()).map((tool) => tool.id))
        const missing = BuiltinAgent.definitions.flatMap((definition) =>
          definition.tools
            .filter((name) => !registered.has(name))
            .map((name) => `${definition.id} recommends unregistered tool "${name}"`),
        )
        return { registered, missing }
      }),
    ).pipe(Effect.ensuring(Effect.promise(() => fs.rm(root, { recursive: true, force: true }))))

    // A message per missing reference keeps the failure actionable instead of a bare name diff.
    expect(result.missing).toEqual([])
    // Guards against a vacuous pass: the registry must have activated its tools for the check above.
    expect(result.registered.size).toBeGreaterThan(10)
  }),
)

describe("built-in agent declarations", () => {
  test("delegates only to declared specialists", () => {
    for (const definition of BuiltinAgent.definitions)
      for (const target of definition.delegation.allow)
        expect({ agent: definition.id, target, known: BuiltinAgent.ids.includes(target) }).toEqual({
          agent: definition.id,
          target,
          known: true,
        })
  })

  test("recommends no duplicate tool twice", () => {
    for (const definition of BuiltinAgent.definitions)
      expect({ agent: definition.id, unique: new Set(definition.tools).size === definition.tools.length }).toEqual({
        agent: definition.id,
        unique: true,
      })
  })
})
