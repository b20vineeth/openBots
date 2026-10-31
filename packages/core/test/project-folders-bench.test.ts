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
import { SearchTargets } from "@openbots/core/tool/search-targets"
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
const DIRS = [24, 12, 6, 3]
const FILES = 20
const SAMPLES = 30
const CONCURRENCY = [1, 2, 4] as const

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
              roots.flatMap((dir, rootIndex) =>
                Array.from({ length: DIRS[rootIndex] }, async (_, d) => {
                  const sub = path.join(dir, `dir${d}`)
                  await fs.mkdir(sub, { recursive: true })
                  await Promise.all(
                    Array.from({ length: FILES }, (_, f) =>
                      Bun.write(
                        path.join(sub, `file${f}.ts`),
                        `export const value${f} = ${f}\n`.repeat(20) +
                          (rootIndex === 0 && f === 0 && d === 0 ? "const commonNeedle = 1\n".repeat(101) : "") +
                          (rootIndex === ROOTS - 1 && f === 7 && d === 2 ? "const rareNeedle = 1\n" : ""),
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
            ["grep common (truncates)", "grep", { pattern: "commonNeedle", scope: "project" }],
            ["grep absent (full coverage)", "grep", { pattern: "notPresentAnywhere", scope: "project" }],
            ["glob full traversal", "glob", { pattern: "**/*.ts", scope: "project", limit: 10_000 }],
          ] as const
          for (const [label, name, input] of workloads) {
            const samples = new Map(CONCURRENCY.map((concurrency) => [concurrency, [] as number[]]))
            const outputs = new Map<number, string>()
            for (let round = -2; round < SAMPLES; round++) {
              const order = CONCURRENCY.map((_, index) => CONCURRENCY[(index + Math.max(round, 0)) % CONCURRENCY.length])
              for (const concurrency of order) {
                const start = performance.now()
                const result = yield* executeTool(registry, {
                  sessionID,
                  ...toolIdentity,
                  call: { type: "tool-call" as const, id: `call-${label}-${round}-${concurrency}`, name, input },
                }).pipe(SearchTargets.withConcurrency(concurrency))
                const elapsed = performance.now() - start
                expect(result.status).toBe("completed")
                const output = JSON.stringify({
                  output: result.output.map(JSON.stringify).toSorted(),
                  metadata: result.metadata,
                })
                const expected = outputs.get(concurrency)
                if (expected === undefined) outputs.set(concurrency, output)
                else expect(output).toBe(expected)
                if (round >= 0) samples.get(concurrency)!.push(elapsed)
              }
            }
            expect(new Set(outputs.values()).size).toBe(1)
            for (const concurrency of CONCURRENCY) {
              const sorted = samples.get(concurrency)!.toSorted((a, b) => a - b)
              console.log(
                `${label}: roots=${concurrency} n=${sorted.length} p50=${percentile(sorted, 0.5).toFixed(1)}ms p95=${percentile(sorted, 0.95).toFixed(1)}ms`,
              )
            }
          }

          for (const concurrency of CONCURRENCY) {
            const samples: number[] = []
            for (let round = -2; round < SAMPLES; round++) {
              const start = performance.now()
              const results = yield* Effect.all(
                Array.from({ length: 3 }, (_, index) =>
                  executeTool(registry, {
                    sessionID,
                    ...toolIdentity,
                    call: {
                      type: "tool-call" as const,
                      id: `concurrent-${round}-${concurrency}-${index}`,
                      name: "grep",
                      input: { pattern: index === 0 ? "rareNeedle" : "notPresentAnywhere", scope: "project" },
                    },
                  }),
                ),
                { concurrency: "unbounded" },
              ).pipe(SearchTargets.withConcurrency(concurrency))
              expect(results.every((result) => result.status === "completed")).toBe(true)
              if (round >= 0) samples.push(performance.now() - start)
            }
            const sorted = samples.toSorted((a, b) => a - b)
            console.log(
              `three concurrent grep calls: roots=${concurrency} n=${sorted.length} p50=${percentile(sorted, 0.5).toFixed(1)}ms p95=${percentile(sorted, 0.95).toFixed(1)}ms`,
            )
          }
        }).pipe(Effect.provide(graph(roots[0])))
      }),
    300_000,
  )
})
