import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer, Schema } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { ChangeSet } from "@openbots/core/change-set"
import { Config } from "@openbots/core/config"
import { Document, Info } from "@openbots/schema/config"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Formatter } from "@openbots/core/formatter"
import { Git } from "@openbots/core/git"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { Protection } from "@openbots/core/protection"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { Tool } from "@openbots/core/tool"
import { EditTool } from "@openbots/core/tool/plugin/edit"
import { PatchTool } from "@openbots/core/tool/plugin/patch"
import { WriteTool } from "@openbots/core/tool/plugin/write"
import { transformEnvironmentFiles } from "./fixture/environment"
import { git, initGit } from "./fixture/git"
import { location } from "./fixture/location"
import { tmpdir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

const sessionID = Session.ID.make("ses_change_set_test")
const decodeInfo = Schema.decodeUnknownSync(Info, { errors: "all", onExcessProperty: "ignore" })
const it = testEffect(Layer.empty)

const writeNode = makeLocationNode({
  name: "test/change-set-write",
  layer: Layer.effectDiscard(registerToolPlugin(WriteTool.Plugin)),
  deps: [
    Tool.node,
    ChangeSet.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Permission.node,
    Protection.node,
  ],
})

const editNode = makeLocationNode({
  name: "test/change-set-edit",
  layer: Layer.effectDiscard(registerToolPlugin(EditTool.Plugin)),
  deps: [
    Tool.node,
    ChangeSet.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Location.node,
    Permission.node,
    Protection.node,
  ],
})

const patchNode = makeLocationNode({
  name: "test/change-set-patch",
  layer: Layer.effectDiscard(registerToolPlugin(PatchTool.Plugin)),
  deps: [
    Tool.node,
    ChangeSet.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Location.node,
    Permission.node,
    Protection.node,
  ],
})

interface Fixture {
  readonly asserts: Permission.AssertInput[]
  during: (input: Permission.AssertInput) => Effect.Effect<void, Permission.BlockedError>
}

const fixture = (): Fixture => ({ asserts: [], during: () => Effect.void })

const approvals = (state: Fixture) => state.asserts.filter((item) => item.action === ChangeSet.action)

function provide(directory: string, state: Fixture, changeSet?: Record<string, unknown>) {
  return Effect.provide(
    AppNodeBuilder.build(
      LayerNode.group([
        Config.node,
        Git.node,
        Tool.node,
        FileAccess.node,
        FileMutation.node,
        Environment.node,
        Formatter.node,
        Location.node,
        Permission.node,
        Protection.node,
        ChangeSet.node,
        writeNode,
        editNode,
        patchNode,
      ]),
      [
        Config.node.replace(
          Config.testLayer([
            new Document({
              type: "document",
              info: decodeInfo({ ...(changeSet === undefined ? {} : { change_set: changeSet }) }),
            }),
          ]),
        ),
        Permission.node.replace(
          permissionLayer({
            assert: (input) =>
              Effect.sync(() => state.asserts.push(input)).pipe(Effect.andThen(Effect.suspend(() => state.during(input)))),
          }),
        ),
        Environment.node.replace(transformEnvironmentFiles()),
        Formatter.node.replace(Layer.mock(Formatter.Service, { file: () => Effect.succeed(false) })),
        Protection.node.replace(Protection.noopLayer),
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
        ),
      ],
    ),
  )
}

/** A committed repository, so only the session's own changes appear in Git status. */
const withRepo = <A, E, R>(files: Record<string, string>, body: (directory: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.tryPromise(async () => {
      const repo = await tmpdir()
      await initGit(repo.path)
      await fs.appendFile(path.join(repo.path, ".git", "config"), "[core]\n\tautocrlf = false\n")
      for (const [file, content] of Object.entries(files)) {
        const target = path.join(repo.path, file)
        await fs.mkdir(path.dirname(target), { recursive: true })
        await fs.writeFile(target, content)
      }
      await git(repo.path, "add", ".")
      await git(repo.path, "commit", "-m", "base")
      return repo
    }),
    (repo) => body(repo.path),
    (repo) => Effect.promise(() => repo[Symbol.asyncDispose]()).pipe(Effect.orDie),
  )

const read = (directory: string, file: string) =>
  Effect.promise(() => fs.readFile(path.join(directory, file), "utf8"))

const exists = (directory: string, file: string) =>
  Effect.promise(() =>
    fs
      .access(path.join(directory, file))
      .then(() => true)
      .catch(() => false),
  )

const call = (name: string, input: unknown, id = "call-change-set") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name, input },
})

const writeFile = (registry: Tool.Interface, file: string, content: string) =>
  executeTool(registry, call("write", { path: file, content }))

const editFile = (registry: Tool.Interface, file: string, oldString: string, newString: string) =>
  executeTool(registry, call("edit", { path: file, oldString, newString }))

const addPatch = (...files: string[]) =>
  [
    "*** Begin Patch",
    ...files.flatMap((file) => [`*** Add File: ${file}`, "+created"]),
    "*** End Patch",
  ].join("\n")

const deletePatch = (file: string) => [`*** Begin Patch`, `*** Delete File: ${file}`, "*** End Patch"].join("\n")

describe("ChangeSet limits", () => {
  it.live("refuses the change that would exceed the configured file maximum (S12)", () =>
    withRepo({ "a.txt": "a\n", "b.txt": "b\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "c.txt", "c\n")).status).toBe("completed")
        expect((yield* writeFile(registry, "d.txt", "d\n")).status).toBe("completed")
        const refused = yield* writeFile(registry, "e.txt", "e\n")

        expect(refused.status).toBe("error")
        expect(refused.error?.message).toContain("3 changed files")
        expect(refused.error?.message).toContain("over the configured maximum of 2")
        expect(yield* exists(directory, "e.txt")).toBe(false)
        // A refusal is a policy decision, not an approval request.
        expect(approvals(state)).toEqual([])
      }).pipe(provide(directory, state, { max_files: 2 }))
    }),
  )

  it.live("counts a file edited repeatedly as one changed file", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "b.txt", "one\n")).status).toBe("completed")
        expect((yield* editFile(registry, "b.txt", "one", "two")).status).toBe("completed")
        expect((yield* editFile(registry, "b.txt", "two", "three")).status).toBe("completed")
        // The same path again is still the same single changed file.
        expect((yield* editFile(registry, "b.txt", "three", "four")).status).toBe("completed")
        expect(yield* read(directory, "b.txt")).toBe("four\n")

        const refused = yield* writeFile(registry, "c.txt", "c\n")
        expect(refused.status).toBe("error")
        expect(refused.error?.message).toContain("2 changed files")
      }).pipe(provide(directory, state, { max_files: 1, allow_override: false }))
    }),
  )

  it.live("counts a deletion as one changed path", () =>
    withRepo({ "a.txt": "a\n", "b.txt": "b\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* executeTool(registry, call("patch", { patchText: deletePatch("a.txt") }))).status).toBe(
          "completed",
        )
        expect((yield* writeFile(registry, "c.txt", "c\n")).status).toBe("completed")
        const refused = yield* writeFile(registry, "d.txt", "d\n")

        expect(refused.status).toBe("error")
        expect(refused.error?.message).toContain("3 changed files")
        expect(yield* exists(directory, "a.txt")).toBe(false)
      }).pipe(provide(directory, state, { max_files: 2, allow_override: false }))
    }),
  )

  it.live("refuses a patch that creates more files than the limit allows", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const refused = yield* executeTool(
          registry,
          call("patch", { patchText: addPatch("one.txt", "two.txt") }),
        )

        expect(refused.status).toBe("error")
        expect(refused.error?.message).toContain("over the configured maximum of 1")
        expect(yield* exists(directory, "one.txt")).toBe(false)
        expect(yield* exists(directory, "two.txt")).toBe(false)
      }).pipe(provide(directory, state, { max_files: 1, allow_override: false }))
    }),
  )

  it.live("counts added lines against the configured maximum", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "b.txt", "one\ntwo\n")).status).toBe("completed")
        const refused = yield* writeFile(registry, "c.txt", "one\ntwo\nthree\n")

        expect(refused.status).toBe("error")
        expect(refused.error?.message).toContain("5 added lines")
        expect(refused.error?.message).toContain("over the configured maximum of 2")
        expect(yield* exists(directory, "c.txt")).toBe(false)
      }).pipe(provide(directory, state, { max_added_lines: 2, allow_override: false }))
    }),
  )

  it.live("asks for one exact change when an overridable limit is exceeded", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "b.txt", "b\n")).status).toBe("completed")
        expect(approvals(state)).toEqual([])
        expect((yield* writeFile(registry, "c.txt", "c\n")).status).toBe("completed")
        expect((yield* writeFile(registry, "d.txt", "d\n")).status).toBe("completed")

        // Each over-limit change is asked for again: one approval never releases the limit.
        expect(approvals(state).map((item) => item.resources)).toEqual([["c.txt"], ["d.txt"]])
        expect(approvals(state)[0]?.save).toEqual([])
        expect(approvals(state)[0]?.metadata?.summary).toEqual([
          "Changed files: 1 of 1",
          "Added/deleted lines: 1/0",
          "Proposed: create c.txt",
          "Affected files: c.txt",
          "Blocked: 2 changed files would reach 2, over the configured maximum of 1. This session may change at most 1 file; split the work or ask the user to raise change_set.max_files.",
          "Approving allows this change only.",
        ])
        expect(yield* read(directory, "d.txt")).toBe("d\n")
      }).pipe(provide(directory, state, { max_files: 1, allow_override: true }))
    }),
  )

  it.live("does not change a file when the over-limit approval is blocked", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      state.during = (input) =>
        input.action === ChangeSet.action
          ? Effect.fail(new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }))
          : Effect.void
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "b.txt", "b\n")).status).toBe("completed")
        const blocked = yield* writeFile(registry, "c.txt", "c\n")

        expect(blocked.status).toBe("error")
        expect(yield* exists(directory, "c.txt")).toBe(false)
        expect(approvals(state)).toHaveLength(1)
      }).pipe(provide(directory, state, { max_files: 1, allow_override: true }))
    }),
  )

  it.live("releases the change when the operation never reached disk", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      state.during = (input) =>
        input.action === "edit"
          ? Effect.fail(new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }))
          : Effect.void
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, "b.txt", "b\n")).status).toBe("error")
        // The blocked write did not consume the only slot.
        state.during = () => Effect.void
        expect((yield* writeFile(registry, "c.txt", "c\n")).status).toBe("completed")
        expect(yield* read(directory, "c.txt")).toBe("c\n")
      }).pipe(provide(directory, state, { max_files: 1, allow_override: false }))
    }),
  )

  it.live("refuses the second of two concurrent writes at the boundary", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const settled = yield* Effect.all(
          [writeFile(registry, "b.txt", "b\n"), writeFile(registry, "c.txt", "c\n")],
          { concurrency: "unbounded" },
        )

        expect(settled.map((item) => item.status).sort()).toEqual(["completed", "error"])
        expect(settled.find((item) => item.status === "error")?.error?.message).toContain(
          "over the configured maximum of 1",
        )
      }).pipe(provide(directory, state, { max_files: 1, allow_override: false }))
    }),
  )

  it.live("leaves no reservation behind when the mutation is cancelled", () =>
    withRepo({ "a.txt": "a\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const changeSet = yield* ChangeSet.Service
        const asked = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        state.during = (input) =>
          input.action === "edit"
            ? Effect.gen(function* () {
                yield* Deferred.succeed(asked, undefined)
                yield* Deferred.await(release)
              })
            : Effect.void

        const fiber = yield* Effect.forkChild(writeFile(registry, "b.txt", "b\n"))
        yield* Deferred.await(asked)
        yield* Fiber.interrupt(fiber)
        expect((yield* changeSet.snapshot(sessionID)).files).toBe(0)

        state.during = () => Effect.void
        expect((yield* writeFile(registry, "c.txt", "c\n")).status).toBe("completed")
        expect(yield* read(directory, "c.txt")).toBe("c\n")
      }).pipe(provide(directory, state, { max_files: 1, allow_override: false }))
    }),
  )
})

describe("ChangeSet accounting", () => {
  const service = (directory: string, changeSet?: Record<string, unknown>) =>
    Effect.provide(
      AppNodeBuilder.build(LayerNode.group([Config.node, Git.node, Location.node, Permission.node, ChangeSet.node]), [
        Config.node.replace(
          Config.testLayer([
            new Document({
              type: "document",
              info: decodeInfo({ ...(changeSet === undefined ? {} : { change_set: changeSet }) }),
            }),
          ]),
        ),
        Permission.node.replace(permissionLayer({ assert: () => Effect.void })),
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
        ),
      ]),
    )

  it.live("counts a rename as one changed path, not two", () =>
    withRepo({ "a.txt": "a\n" }, (directory) =>
      Effect.gen(function* () {
        const changeSet = yield* ChangeSet.Service
        yield* changeSet.reserve({
          sessionID,
          context: { ...toolIdentity, sessionID, id: Tool.CallID.make("call-rename") },
          mutations: [
            {
              path: path.join(directory, "b.txt"),
              resource: "b.txt",
              operation: "rename",
              before: "a\n",
              after: "a\n",
              fromPath: path.join(directory, "a.txt"),
            },
          ],
        })

        expect(yield* changeSet.snapshot(sessionID)).toMatchObject({ files: 1, paths: ["b.txt"] })
      }).pipe(service(directory, { max_files: 2, allow_override: false })),
    ),
  )

  it.live("refuses a change once a shell-created file is reconciled into the change set", () =>
    withRepo({ "a.txt": "a\n" }, (directory) =>
      Effect.gen(function* () {
        const changeSet = yield* ChangeSet.Service
        // A command the tool cannot forecast, simulated by writing directly.
        yield* Effect.promise(() => fs.writeFile(path.join(directory, "created.txt"), "shell\n"))

        const first = yield* changeSet.reconcile(sessionID)
        expect(first).toMatchObject({ paths: ["created.txt"], files: 1, maxFiles: 1, exceeded: false })
        // Reconciling twice does not count the same path again.
        expect(yield* changeSet.reconcile(sessionID)).toMatchObject({ paths: [], files: 1 })

        const refused = yield* changeSet
          .reserve({
            sessionID,
            context: { ...toolIdentity, sessionID, id: Tool.CallID.make("call-after-shell") },
            mutations: [
              {
                path: path.join(directory, "b.txt"),
                resource: "b.txt",
                operation: "create",
                before: null,
                after: "b\n",
              },
            ],
          })
          .pipe(Effect.flip)
        expect(refused.message).toContain("over the configured maximum of 1")
      }).pipe(service(directory, { max_files: 1, allow_override: false })),
    ),
  )

  it.live("refuses an identical command that already failed the configured number of times", () =>
    withRepo({ "a.txt": "a\n" }, (directory) =>
      Effect.gen(function* () {
        const changeSet = yield* ChangeSet.Service
        const command = "bun run validate --fix"

        yield* changeSet.recordCommand({ sessionID, command, failed: true })
        yield* changeSet.recordCommand({ sessionID, command: `  ${command}  `, failed: true })
        const refused = yield* changeSet.checkCommand({ sessionID, command }).pipe(Effect.flip)
        expect(refused.message).toContain("already failed 2 times")

        yield* changeSet.recordCommand({ sessionID, command, failed: false })
        expect(yield* changeSet.checkCommand({ sessionID, command })).toBeUndefined()
      }).pipe(service(directory, { max_identical_failures: 2 })),
    ),
  )

  it.live("reports command-created files without inventing a limit", () =>
    withRepo({ "a.txt": "a\n" }, (directory) =>
      Effect.gen(function* () {
        const changeSet = yield* ChangeSet.Service
        expect((yield* changeSet.policy()).allowOverride).toBe(false)
        // Nothing changed yet, and no limit is configured: no paths and no overflow.
        expect(yield* changeSet.reconcile(sessionID)).toEqual({ paths: [], files: 0, exceeded: false })
        // A command's own write is real activity even when no file limit is configured; the
        // result reports the path without claiming a limit it does not have.
        yield* Effect.promise(() => fs.writeFile(path.join(directory, "created.txt"), "created\n"))
        const created = yield* changeSet.reconcile(sessionID)
        expect(created?.paths).toEqual(["created.txt"])
        expect(created?.maxFiles).toBeUndefined()
        expect(created?.exceeded).toBe(false)
        yield* changeSet.recordCommand({ sessionID, command: "false", failed: true })
        yield* changeSet.recordCommand({ sessionID, command: "false", failed: true })
        expect(yield* changeSet.checkCommand({ sessionID, command: "false" })).toBeUndefined()
      }).pipe(service(directory)),
    ),
  )
})
