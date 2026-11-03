import path from "path"
import { describe, expect } from "bun:test"
import { parse } from "jsonc-parser"
import { Effect, Layer } from "effect"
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

const globalDocument = (root: string) => path.join(root, "global", "openbots.json")
const projectDocument = (root: string) => path.join(root, "project", "openbots.jsonc")

const servers = (document: unknown) =>
  (document as { mcp: { servers: Record<string, Record<string, unknown>> } }).mcp.servers

const files = (document: unknown) => servers(document).files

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

describe("MCP configuration writes", () => {
  it.live("writes a global server without touching the project document", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const project = `{
  // Project servers stay here.
  "mcp": { "servers": { "local": { "type": "local", "command": ["uvx"] } } }
}
`
          yield* Effect.promise(async () => {
            await Bun.write(globalDocument(tmp.path), JSON.stringify({ shell: "bash", unrelated: { keep: true } }))
            await Bun.write(projectDocument(tmp.path), project)
          })

          const config = yield* Config.Service
          yield* config.updateMcp!({
            scope: "global",
            servers: { files: { type: "local", command: ["npx", "-y", "server-filesystem"] } },
          })

          const global = parse(yield* Effect.promise(() => Bun.file(globalDocument(tmp.path)).text()))
          expect(global.shell).toBe("bash")
          expect(global.unrelated).toEqual({ keep: true })
          expect(files(global)).toEqual({ type: "local", command: ["npx", "-y", "server-filesystem"] })
          // The project document is a different scope and keeps its content, including its comment.
          expect(yield* Effect.promise(() => Bun.file(projectDocument(tmp.path)).text())).toBe(project)
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("writes a project server into the project document only", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const global = { shell: "bash", mcp: { servers: { shared: { type: "local", command: ["keep"] } } } }
          yield* Effect.promise(async () => {
            await Bun.write(globalDocument(tmp.path), JSON.stringify(global))
            await Bun.write(projectDocument(tmp.path), `{ "model": "test/model" }`)
          })

          const config = yield* Config.Service
          yield* config.updateMcp!({
            scope: "project",
            servers: { remote: { type: "remote", url: "https://example.com/mcp", headers: { "X-Key": "value" } } },
          })

          const project = parse(yield* Effect.promise(() => Bun.file(projectDocument(tmp.path)).text()))
          expect(project.model).toBe("test/model")
          expect(servers(project)).toEqual({
            remote: { type: "remote", url: "https://example.com/mcp", headers: { "X-Key": "value" } },
          })
          expect(
            parse(yield* Effect.promise(() => Bun.file(globalDocument(tmp.path)).text())),
          ).toEqual(global)
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("removes one server and leaves its neighbours in place", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(async () => {
            await Bun.write(globalDocument(tmp.path), "{}")
            await Bun.write(
              projectDocument(tmp.path),
              JSON.stringify({
                mcp: {
                  servers: {
                    files: { type: "local", command: ["npx"] },
                    keep: { type: "local", command: ["keep"] },
                  },
                },
              }),
            )
          })

          const config = yield* Config.Service
          yield* config.updateMcp!({ scope: "project", servers: { files: null } })

          const project = parse(yield* Effect.promise(() => Bun.file(projectDocument(tmp.path)).text()))
          expect(servers(project)).toEqual({ keep: { type: "local", command: ["keep"] } })
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("creates the project document when the project has none", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => Bun.write(globalDocument(tmp.path), "{}"))

          const config = yield* Config.Service
          yield* config.updateMcp!({ scope: "project", servers: { files: { type: "local", command: ["npx"] } } })

          const project = parse(yield* Effect.promise(() => Bun.file(projectDocument(tmp.path)).text()))
          expect(files(project)).toEqual({ type: "local", command: ["npx"] })
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )
})
