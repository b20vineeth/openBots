import path from "path"
import { describe, expect } from "bun:test"
import { parse } from "jsonc-parser"
import { Effect, Exit, Layer, Schema } from "effect"
import { Bus } from "@openbots/core/bus"
import { Config } from "@openbots/core/config"
import { Credential } from "@openbots/core/credential"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Location } from "@openbots/core/location"
import { Reference } from "@openbots/core/reference"
import { AbsolutePath } from "@openbots/core/schema"
import { Global } from "@openbots/util/global"
import { WellKnown } from "@openbots/core/wellknown"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { ConfigAgent } from "@openbots/schema/config/agent"
import { testEffect } from "../lib/effect"
import { emptyCredentialNode, emptyWellknownNode } from "../fixture/config-nodes"
import { location } from "../fixture/location"
import { tmpdir } from "../fixture/tmpdir"

const it = testEffect(Layer.empty)
const agent = Schema.decodeUnknownSync(ConfigAgent.Info)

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

const read = (filepath: string) => Effect.promise(() => Bun.file(filepath).text())

describe("agent configuration writes", () => {
  it.live("creates an agent while preserving the document's other content and comments", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const config = yield* Config.Service
          const document = yield* config.agents!("global")
          yield* Effect.promise(() =>
            Bun.write(document.path, `{\n  // Keep this comment.\n  "shell": "bash",\n  "agents": { "existing": { "mode": "primary" } }\n}\n`),
          )

          const current = yield* config.agents!("global")
          const result = yield* config.updateAgent!({
            scope: "global",
            id: "release-reviewer",
            agent: agent({ mode: "subagent", description: "Reviews release notes.", steps: 12 }),
          })

          expect(result.revision).toBe((yield* config.agents!("global")).revision)
          const text = yield* read(document.path)
          expect(text).toContain("// Keep this comment.")
          const parsed = parse(text)
          expect(parsed.shell).toBe("bash")
          expect(parsed.agents.existing).toEqual({ mode: "primary" })
          expect(parsed.agents["release-reviewer"]).toEqual({
            mode: "subagent",
            description: "Reviews release notes.",
            steps: 12,
          })

          const stored = yield* config.agents!("global")
          expect(stored.agents["release-reviewer"]?.description).toBe("Reviews release notes.")
          expect(stored.revision).not.toBe(current.revision)
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("rejects a stale revision without touching the document", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const config = yield* Config.Service
          const document = yield* config.agents!("global")
          yield* Effect.promise(() => Bun.write(document.path, `{ "agents": { "a": { "mode": "primary" } } }\n`))
          const before = yield* read(document.path)

          const exit = yield* config
            .updateAgent!({ scope: "global", id: "a", agent: agent({ mode: "subagent" }), revision: "stale" })
            .pipe(Effect.exit)

          expect(Exit.isFailure(exit)).toBe(true)
          expect(yield* read(document.path)).toBe(before)
          expect(yield* config.agents!("global").pipe(Effect.map((item) => item.agents.a?.mode))).toBe("primary")
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("rejects creating an id that already exists", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const config = yield* Config.Service
          const document = yield* config.agents!("global")
          yield* Effect.promise(() => Bun.write(document.path, `{ "agents": { "taken": { "mode": "primary" } } }\n`))

          const exit = yield* config
            .updateAgent!({ scope: "global", id: "taken", agent: agent({ mode: "primary" }) })
            .pipe(Effect.exit)

          expect(Exit.isFailure(exit)).toBe(true)
          expect(parse(yield* read(document.path)).agents).toEqual({ taken: { mode: "primary" } })
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("updates and removes an entry with the current revision", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const config = yield* Config.Service
          const document = yield* config.agents!("global")
          yield* Effect.promise(() => Bun.write(document.path, `{ "agents": {} }\n`))
          yield* config.updateAgent!({
            scope: "global",
            id: "custom",
            agent: agent({ mode: "primary", description: "First" }),
          })

          const created = yield* config.agents!("global")
          yield* config.updateAgent!({
            scope: "global",
            id: "custom",
            agent: agent({ mode: "subagent", description: "Second" }),
            revision: created.revision,
          })

          const updated = yield* config.agents!("global")
          expect(updated.agents.custom?.description).toBe("Second")
          expect(updated.agents.custom?.mode).toBe("subagent")

          yield* config.updateAgent!({ scope: "global", id: "custom", agent: null, revision: updated.revision })
          expect(yield* config.agents!("global").pipe(Effect.map((item) => item.agents.custom))).toBeUndefined()
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )

  it.live("keeps global and project documents separate", () =>
    Effect.acquireDisposable(Effect.promise(() => tmpdir())).pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const config = yield* Config.Service
          const global = yield* config.agents!("global")
          const project = yield* config.agents!("project")
          yield* Effect.promise(() => Bun.write(global.path, `{ "agents": {} }\n`))

          yield* config.updateAgent!({ scope: "project", id: "local-only", agent: agent({ mode: "primary" }) })

          expect(parse(yield* read(global.path)).agents).toEqual({})
          expect((yield* config.agents!("project")).agents["local-only"]?.mode).toBe("primary")
          expect(project.path).not.toBe(global.path)
        }).pipe(Effect.provide(configLayer(tmp.path)), Effect.scoped),
      ),
    ),
  )
})
