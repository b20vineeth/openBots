import type { FileSystem } from "@openbots/core/filesystem"
import { Bus } from "@openbots/core/bus"
import { Image } from "@openbots/core/image"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import type { LocationServices } from "@openbots/core/location-services"
import { Plugin } from "@openbots/core/plugin"
import { PluginHooks } from "@openbots/core/plugin/hooks"
import { Skill } from "@openbots/core/skill"
import type { Location } from "@openbots/schema/location"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Effect, Layer, LayerMap } from "effect"

// Plain-prompt unit fixtures use virtual directories.
export const promptLocationNode = makeGlobalNode({
  service: LocationServiceMap.Service,
  layer: Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      return yield* LayerMap.make(
        (_ref: Location.Ref) =>
          LayerNode.compile(LayerNode.group([PluginHooks.node, Image.node, Skill.node, Plugin.node]), {
            replacements: [
              Bus.node.replace(Layer.succeed(Bus.Service, bus)),
              Plugin.node.replace(Layer.mock(Plugin.Service, { awaitActivation: Effect.void })),
            ],
          }) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
      )
    }),
  ),
  deps: [Bus.node],
})
