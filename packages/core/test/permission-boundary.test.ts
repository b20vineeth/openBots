import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { Agent } from "@openbots/core/agent"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Formatter } from "@openbots/core/formatter"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { ChangeSet } from "@openbots/core/change-set"
import { Protection } from "@openbots/core/protection"
import { PermissionSaved } from "@openbots/core/permission/saved"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { Tool } from "@openbots/core/tool"
import { WriteTool } from "@openbots/core/tool/plugin/write"
import { transformEnvironmentFiles } from "./fixture/environment"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { testEffect } from "./lib/effect"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

const sessionID = Session.ID.make("ses_boundary")
const agentID = Agent.ID.make("build")

const writeToolNode = makeLocationNode({
  name: "test/wp17-write-tool-plugin",
  layer: Layer.effectDiscard(registerToolPlugin(WriteTool.Plugin)),
  deps: [
    Tool.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Permission.node,
    Protection.node,
    ChangeSet.node,
  ],
})

/**
 * Boots the real Permission evaluator in front of the real write tool over a temporary
 * directory, so a denied rule must stop the tool before `Environment.Files.write` runs.
 */
function withBoundary<A, E, R>(
  body: (context: { registry: Tool.Interface; writes: string[]; directory: string }) => Effect.Effect<A, E, R>,
  options: { bypassPermission?: boolean } = {},
) {
  const writes: string[] = []
  return withTempDir((tmp) =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      const locationService = yield* Location.Service
      return yield* body({ registry, writes, directory: locationService.directory })
    }).pipe(
      Effect.provide(
        AppNodeBuilder.build(
          LayerNode.group([
            Location.node,
            Database.node,
            Bus.node,
            SessionStore.node,
            PermissionSaved.node,
            Agent.node,
            Permission.node,
            Protection.node,
            ChangeSet.node,
            Tool.node,
            FileAccess.node,
            FileMutation.node,
            writeToolNode,
          ]),
          [
            Location.node.replace(
              Layer.succeed(
                Location.Service,
                Location.Service.of(location({ directory: AbsolutePath.make(tmp.path) })),
              ),
            ),
            Environment.node.replace(
              transformEnvironmentFiles((files) => ({
                write: (target, content) =>
                  Effect.sync(() => {
                    writes.push(target)
                  }).pipe(Effect.andThen(files.write(target, content))),
              })),
            ),
            Formatter.node.replace(Layer.mock(Formatter.Service, { file: () => Effect.succeed(false) })),
            Protection.node.replace(Protection.noopLayer),
            ChangeSet.node.replace(ChangeSet.noopLayer),
            ...(options.bypassPermission
              ? [Permission.node.replace(Layer.mock(Permission.Service, { close: Effect.void, assert: () => Effect.void }))]
              : []),
          ],
        ),
      ),
    ),
  )
}

function seed(rules: Permission.Ruleset) {
  return Effect.gen(function* () {
    const locationService = yield* Location.Service
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: locationService.directory, sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.global,
        slug: "boundary",
        directory: locationService.directory,
        title: "boundary",
        version: "test",
        agent: agentID,
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(agentID, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

const call = (input: typeof WriteTool.Input.Type, id = "call-write") => ({
  sessionID,
  ...toolIdentity,
  agent: agentID,
  call: { type: "tool-call" as const, id, name: "write", input },
})

const it = testEffect(Layer.empty)

describe("write tool permission boundary", () => {
  it.live("denied edit leaves the filesystem untouched", () =>
    withBoundary(({ registry, writes, directory }) =>
      Effect.gen(function* () {
        yield* seed([{ action: "edit", resource: "*", effect: "deny" }])
        const settled = yield* executeTool(registry, call({ path: "src/denied.txt", content: "denied" }))
        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("Permission denied: edit")
        expect(writes).toEqual([])
        expect(yield* Effect.promise(() => fs.readdir(path.join(directory, "src")).catch(() => []))).toEqual([])
      }),
    ),
  )

  // Guard-sensitivity probe: with the evaluator bypassed the same denied call writes, so the
  // denial in the case above comes from the permission boundary rather than from the tool.
  it.live("writes when the permission guard is bypassed", () =>
    withBoundary(
      ({ registry, writes, directory }) =>
        Effect.gen(function* () {
          yield* seed([{ action: "edit", resource: "*", effect: "deny" }])
          const settled = yield* executeTool(registry, call({ path: "src/bypassed.txt", content: "bypassed" }))
          expect(settled.status).toBe("completed")
          expect(writes).toEqual([path.join(directory, "src", "bypassed.txt")])
        }),
      { bypassPermission: true },
    ),
  )

  it.live("allowed edit writes exactly one target", () =>
    withBoundary(({ registry, writes, directory }) =>
      Effect.gen(function* () {
        yield* seed([{ action: "edit", resource: "src/*", effect: "allow" }])
        const settled = yield* executeTool(registry, call({ path: "src/allowed.txt", content: "allowed" }))
        expect(settled.status).toBe("completed")
        expect(settled.output).toMatchObject({ operation: "write", resource: "src/allowed.txt", existed: false })
        expect(writes).toEqual([path.join(directory, "src", "allowed.txt")])
        expect(yield* Effect.promise(() => fs.readFile(path.join(directory, "src", "allowed.txt"), "utf8"))).toBe("allowed")
      }),
    ),
  )
})
