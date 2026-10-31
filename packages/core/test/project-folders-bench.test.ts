import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { ProjectRoots } from "@openbots/core/project-roots"
import { ProjectV2 } from "@openbots/core/project-v2"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { Ripgrep } from "@openbots/core/ripgrep"
import { SessionStore } from "@openbots/core/session/store"
import { SessionTable } from "@openbots/core/session/sql"
import { Tool } from "@openbots/core/tool"
import { GlobTool } from "@openbots/core/tool/plugin/glob"
import { GrepTool } from "@openbots/core/tool/plugin/grep"
import { AbsolutePath } from "@openbots/core/schema"
import { SessionID } from "@openbots/schema/session-id"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

/**
 * Opt-in benchmark of the full glob/grep tool path over a multi-folder project.
 * Run with `OPENBOTS_SEARCH_BENCH=1 bun test test/project-folders-bench.test.ts` from packages/core.
 */
const enabled = process.env.OPENBOTS_SEARCH_BENCH === "1"
const ROOTS = 4
const DIRS = 40
const FILES = 50
const SAMPLES = 15

const globToolNode = makeLocationNode({
  name: "test/bench-glob",
  layer: Layer.effectDiscard(registerToolPlugin(GlobTool.Plugin)),
  deps: [Tool.node, Environment.node, Ripgrep.node, Location.node, FileAccess.node, Permission.node, ProjectRoots.node],
})
const grepToolNode = makeLocationNode({
  name: "test/bench-grep",
  layer: Layer.effectDiscard(registerToolPlugin(GrepTool.Plugin)),
  deps: [Tool.node, Environment.node, Ripgrep.node, Location.node, FileAccess.node, Permission.node, ProjectRoots.node],
})

const graph = (directory: string) =>
  AppNodeBuilder.build(
    LayerNode.group([
      FileAccess.node,
      Database.node,
      ProjectV2.node,
      SessionStore.node,
      Bus.node,
      Tool.node,
      Environment.node,
      Ripgrep.node,
      Permission.node,
      ProjectRoots.node,
      globToolNode,
      grepToolNode,
    ]),
    [
      Location.node.replace(
        Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
      ),
      Permission.node.replace(permissionLayer({ assert: () => Effect.void })),
    ],
  )

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]

describe.skipIf(!enabled)("multi-folder search benchmark", () => {
  it.live(
    "measures glob and grep over project scope",
    () =>
      withTempDir(({ path: root }) => {
        const roots = Array.from({ length: ROOTS }, (_, index) => AbsolutePath.make(path.join(root, `root ${index} ü`)))
        return Effect.gen(function* () {
          yield* Effect.promise(() =>
            Promise.all(
              roots.flatMap((dir) =>
                Array.from({ length: DIRS }, async (_, d) => {
                  const sub = path.join(dir, `dir${d}`)
                  await fs.mkdir(sub, { recursive: true })
                  await Promise.all(
                    Array.from({ length: FILES }, (_, f) =>
                      Bun.write(
                        path.join(sub, `file${f}.ts`),
                        `export const value${f} = ${f}\n`.repeat(40) + (f === 7 && d === 3 ? "const rareNeedle = 1\n" : ""),
                      ),
                    ),
                  )
                }),
              ),
            ),
          )
          const projects = yield* ProjectV2.Service
          const db = (yield* Database.Service).db
          const project = yield* projects.create({ name: "Bench", roots, defaultRoot: roots[0] })
          yield* db
            .insert(ProjectTable)
            .values({ id: Project.ID.make("project_bench"), worktree: roots[0], sandboxes: [] })
            .onConflictDoNothing()
            .run()
            .pipe(Effect.orDie)
          const sessionID = SessionID.create()
          yield* db
            .insert(SessionTable)
            .values({
              id: sessionID,
              project_id: Project.ID.make("project_bench"),
              project_v2_id: project.id,
              directory: roots[0],
              slug: `slug-${sessionID}`,
              version: "test",
            })
            .run()
            .pipe(Effect.orDie)
          const registry = yield* Tool.Service
          const workloads = [
            ["grep rare (full coverage)", "grep", { pattern: "rareNeedle", scope: "project" }],
            ["grep common (truncates)", "grep", { pattern: "value1", scope: "project" }],
            ["glob rare (full coverage)", "glob", { pattern: "**/file7.ts", scope: "project" }],
          ] as const
          for (const [label, name, input] of workloads) {
            const samples: number[] = []
            for (let index = 0; index < SAMPLES + 2; index++) {
              const start = performance.now()
              const result = yield* executeTool(registry, {
                sessionID,
                ...toolIdentity,
                call: { type: "tool-call" as const, id: `call-${index}`, name, input },
              })
              const elapsed = performance.now() - start
              expect(result.status).toBe("completed")
              if (index >= 2) samples.push(elapsed)
            }
            const sorted = samples.toSorted((a, b) => a - b)
            console.log(
              `${label}: n=${SAMPLES} p50=${percentile(sorted, 0.5).toFixed(1)}ms p95=${percentile(sorted, 0.95).toFixed(1)}ms`,
            )
          }
        }).pipe(Effect.provide(graph(roots[0])))
      }),
    120_000,
  )
})
