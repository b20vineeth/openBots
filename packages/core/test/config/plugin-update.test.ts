import path from "path"
import { describe, expect } from "bun:test"
import { parse } from "jsonc-parser"
import { Effect, Exit, Layer } from "effect"
import { Bus } from "@openbots/core/bus"
import { Config } from "@openbots/core/config"
import { Credential } from "@openbots/core/credential"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Location } from "@openbots/core/location"
import { Reference } from "@openbots/core/reference"
import { AbsolutePath } from "@openbots/core/schema"
import { WellKnown } from "@openbots/core/wellknown"
import { Global } from "@openbots/util/global"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "../lib/effect"
import { emptyCredentialNode, emptyWellknownNode } from "../fixture/config-nodes"
import { location } from "../fixture/location"
import { tmpdir } from "../fixture/tmpdir"

const it = testEffect(Layer.empty)

// Config writes the last existing discovery name; a single `opencode.json` is that file.
const globalDocument = (root: string) => path.join(root, "global", "opencode.json")

function configLayer(root: string) {
  return AppNodeBuilder.build(
    LayerNode.group([Config.node, Bus.node, Reference.node, Global.node, Location.node]),
    [
      Location.node.replace(
        Layer.succeed(
          Location.Service,
          Location.Service.of(location({ directory: AbsolutePath.make(path.join(root, "project")) })),
        ),
      ),
      Global.node.replace(Global.layerWith({ config: path.join(root, "global"), home: path.join(root, "home") })),
      Credential.node.replace(emptyCredentialNode),
      WellKnown.node.replace(emptyWellknownNode),
    ],
  )
}

const pluginEntries = (document: unknown) => (document as { plugins?: unknown[] }).plugins

describe("plugin configuration writes", () => {
  it.live("adds, disables, enables, configures, and removes global plugins without losing other content", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() =>
            Bun.write(
              globalDocument(tmp.path),
              `{
  // Keep this comment.
  "shell": "bash",
  "plugins": ["alpha", { "package": "beta", "options": { "mode": "safe" } }]
}
`,
            ),
          )

          const config = yield* Config.Service
          const current = () => Effect.promise(() => Bun.file(globalDocument(tmp.path)).text())

          yield* config.updatePlugins!({ type: "disable", target: "beta" })
          let text = yield* current()
          expect(text).toContain("// Keep this comment.")
          expect(pluginEntries(parse(text))).toEqual([
            "alpha",
            { package: "beta", options: { mode: "safe" } },
            "-beta",
          ])

          // Disabling again is a no-op rather than a duplicate directive.
          expect(yield* config.updatePlugins!({ type: "disable", target: "beta" })).toEqual({ changed: false })
          expect(pluginEntries(parse(yield* current()))).toEqual([
            "alpha",
            { package: "beta", options: { mode: "safe" } },
            "-beta",
          ])

          yield* config.updatePlugins!({ type: "enable", target: "beta" })
          expect(pluginEntries(parse(yield* current()))).toEqual([
            "alpha",
            { package: "beta", options: { mode: "safe" } },
          ])

          yield* config.updatePlugins!({
            type: "add",
            target: "/plugins/local",
            options: { greeting: "hello" },
          })
          expect(pluginEntries(parse(yield* current()))).toEqual([
            "alpha",
            { package: "beta", options: { mode: "safe" } },
            { package: "/plugins/local", options: { greeting: "hello" } },
          ])

          yield* config.updatePlugins!({ type: "configure", target: "alpha", options: { retries: 2 } })
          expect(pluginEntries(parse(yield* current()))).toEqual([
            { package: "alpha", options: { retries: 2 } },
            { package: "beta", options: { mode: "safe" } },
            { package: "/plugins/local", options: { greeting: "hello" } },
          ])

          yield* config.updatePlugins!({ type: "remove", target: "alpha" })
          expect(pluginEntries(parse(yield* current()))).toEqual([
            { package: "beta", options: { mode: "safe" } },
            { package: "/plugins/local", options: { greeting: "hello" } },
          ])
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("rejects wildcard and removal-directive targets", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => Bun.write(globalDocument(tmp.path), "{}\n"))
          const config = yield* Config.Service

          for (const target of ["*", "acme.*", "-acme", " "]) {
            const exit = yield* config.updatePlugins!({ type: "remove", target }).pipe(Effect.exit)
            expect(Exit.isFailure(exit)).toBe(true)
          }
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )
})
