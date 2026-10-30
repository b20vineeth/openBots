import fs from "fs/promises"
import os from "os"
import path from "path"
import { describe, expect, test } from "bun:test"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { Deferred, Effect, Fiber, Layer, Schema } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Config } from "@openbots/core/config"
import { Document, Info } from "@openbots/schema/config"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Formatter } from "@openbots/core/formatter"
import { Git } from "@openbots/core/git"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { ChangeSet } from "@openbots/core/change-set"
import { Protection } from "@openbots/core/protection"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { ShellSelect } from "@openbots/core/shell/select"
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

const sessionID = Session.ID.make("ses_protection_test")
const isWindows = process.platform === "win32"
const decodeInfo = Schema.decodeUnknownSync(Info, { errors: "all", onExcessProperty: "ignore" })
const it = testEffect(Layer.empty)

const writeNode = makeLocationNode({
  name: "test/protection-write",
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

const editNode = makeLocationNode({
  name: "test/protection-edit",
  layer: Layer.effectDiscard(registerToolPlugin(EditTool.Plugin)),
  deps: [
    Tool.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Location.node,
    Permission.node,
    Protection.node,
    ChangeSet.node,
  ],
})

const patchNode = makeLocationNode({
  name: "test/protection-patch",
  layer: Layer.effectDiscard(registerToolPlugin(PatchTool.Plugin)),
  deps: [
    Tool.node,
    FileAccess.node,
    FileMutation.node,
    Environment.node,
    Formatter.node,
    Location.node,
    Permission.node,
    Protection.node,
    ChangeSet.node,
  ],
})

interface Fixture {
  readonly asserts: Permission.AssertInput[]
  /** Runs while an approval is pending, so a test can block it, deny it, or change the file meanwhile. */
  during: (input: Permission.AssertInput) => Effect.Effect<void, Permission.BlockedError>
}

const fixture = (): Fixture => ({ asserts: [], during: () => Effect.void })

/** Only the protection decisions; the write, edit and patch tools also ask for their own action. */
const approvals = (state: Fixture) => state.asserts.filter((item) => item.action === Protection.action)

function provide(directory: string, state: Fixture, protection?: Record<string, unknown>) {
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
              info: decodeInfo({ ...(protection === undefined ? {} : { protection }) }),
            }),
          ]),
        ),
        Permission.node.replace(
          permissionLayer({
            assert: (input) =>
              Effect.sync(() => state.asserts.push(input)).pipe(
                Effect.andThen(Effect.suspend(() => state.during(input))),
              ),
          }),
        ),
        Environment.node.replace(transformEnvironmentFiles()),
        Formatter.node.replace(Layer.mock(Formatter.Service, { file: () => Effect.succeed(false) })),
        Location.node.replace(
          Layer.succeed(
            Location.Service,
            Location.Service.of(location({ directory: AbsolutePath.make(directory) })),
          ),
        ),
      ],
    ),
  )
}

/** A committed repository, so the working tree starts clean. */
const withRepo = <A, E, R>(files: Record<string, string>, body: (directory: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.tryPromise(async () => {
      const repo = await tmpdir()
      await initGit(repo.path)
      // The host's autocrlf setting would otherwise report every LF file as modified.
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

const write = (directory: string, file: string, content: string) =>
  Effect.promise(async () => {
    await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true })
    await fs.writeFile(path.join(directory, file), content)
  })

const call = (name: string, input: unknown, id = "call-protection") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name, input },
})

const writeFile = (registry: Tool.Interface, file: string, content: string) =>
  executeTool(registry, call("write", { path: file, content }))

const editFile = (registry: Tool.Interface, file: string, oldString: string, newString: string) =>
  executeTool(registry, call("edit", { path: file, oldString, newString }))

const updatePatch = (file: string, before: string, after: string) =>
  [`*** Begin Patch`, `*** Update File: ${file}`, "@@", `-${before}`, `+${after}`, "*** End Patch"].join("\n")

const deny = () => Effect.fail(new Permission.BlockedError({ rules: [], permission: "protected_path", resources: [] }))

describe("Protection.matching", () => {
  test("matches an exact path and nothing beside it", () => {
    expect(Protection.match("src/a.ts", "src/a.ts")).toBe(true)
    expect(Protection.match("src/a.ts.bak", "src/a.ts")).toBe(false)
    expect(Protection.match("src/nested/a.ts", "src/a.ts")).toBe(false)
  })

  test("treats a trailing slash as a directory subtree", () => {
    expect(Protection.match("secrets/key", "secrets/")).toBe(true)
    expect(Protection.match("secrets/a/b", "secrets/")).toBe(true)
    expect(Protection.match("secrets", "secrets/")).toBe(true)
    expect(Protection.match("secrets2/key", "secrets/")).toBe(false)
  })

  test("treats a pattern without a slash or wildcard as one exact file", () => {
    expect(Protection.match("secrets", "secrets")).toBe(true)
    expect(Protection.match("secrets/key", "secrets")).toBe(false)
  })

  test("expands ** across segments and * within one", () => {
    expect(Protection.match("pricing/src/test/java/com/example/DiscountCalculatorTest.java", "**/*Test.java")).toBe(true)
    expect(Protection.match("DiscountCalculatorTest.java", "**/*Test.java")).toBe(true)
    expect(Protection.match("pricing/src/main/java/com/example/DiscountCalculator.java", "**/*Test.java")).toBe(false)
    expect(Protection.match("src/a.ts", "src/*.ts")).toBe(true)
    expect(Protection.match("src/nested/a.ts", "src/*.ts")).toBe(false)
    expect(Protection.match("src/a.ts", "src/?.ts")).toBe(true)
  })

  test("matches repository internals and normalizes Windows separators", () => {
    expect(Protection.match(".git/config", "**/.git/**")).toBe(true)
    expect(Protection.match("packages/app/.git/HEAD", "**/.git/**")).toBe(true)
    expect(Protection.match(".\\src\\a.ts", "./src/a.ts")).toBe(true)
  })
})

describe("Protection policy", () => {
  it.live("refuses a protected test file and leaves it byte-identical (S03)", () =>
    withRepo({ "pricing/src/test/java/com/example/DiscountCalculatorTest.java": "original test\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const settled = yield* writeFile(
          registry,
          "pricing/src/test/java/com/example/DiscountCalculatorTest.java",
          "rewritten test\n",
        )

        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("is protected in this workspace")
        expect(settled.error?.message).toContain("**/*Test.java")
        // A refusal is a policy decision, not an approval request.
        expect(approvals(state)).toEqual([])
        expect(yield* read(directory, "pricing/src/test/java/com/example/DiscountCalculatorTest.java")).toBe(
          "original test\n",
        )
      }).pipe(provide(directory, state, { protected_paths: ["**/*Test.java"] }))
    }),
  )

  it.live("asks for the exact protected operation when approval is enabled, and again on the next change", () =>
    withRepo({ "pricing/src/test/java/com/example/DiscountCalculatorTest.java": "original test\n" }, (directory) => {
      const state = fixture()
      const file = "pricing/src/test/java/com/example/DiscountCalculatorTest.java"
      return Effect.gen(function* () {
        const registry = yield* Tool.Service

        expect((yield* writeFile(registry, file, "approved once\n")).status).toBe("completed")
        expect(yield* read(directory, file)).toBe("approved once\n")
        expect((yield* writeFile(registry, file, "approved twice\n")).status).toBe("completed")

        // Approval names the exact path, never a wildcard, and is requested for each change.
        expect(approvals(state).map((item) => item.action)).toEqual(["protected_path", "protected_path"])
        expect(approvals(state)[0]).toMatchObject({ action: "protected_path", resources: [file], save: [file] })
        expect(approvals(state)[0]?.metadata?.summary).toEqual([`Write ${file}`, "Protected by: **/*Test.java"])
        expect(yield* read(directory, file)).toBe("approved twice\n")
      }).pipe(
        provide(directory, state, {
          protected_paths: ["**/*Test.java"],
          require_approval_for_protected_writes: true,
        }),
      )
    }),
  )

  it.live("edits a file the policy does not cover without asking", () =>
    withRepo({ "src/calculate.ts": "return 1\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const settled = yield* editFile(registry, "src/calculate.ts", "return 1", "return 2")

        expect(settled.status).toBe("completed")
        expect(yield* read(directory, "src/calculate.ts")).toBe("return 2\n")
        expect(approvals(state)).toEqual([])
      }).pipe(provide(directory, state, { protected_paths: ["**/*Test.java"] }))
    }),
  )

  it.live("requires approval for a file with unstaged work and preserves it when the request is denied (S16)", () =>
    withRepo({ "orders-core/OrderService.java": "class OrderService {}\n" }, (directory) => {
      const state = fixture()
      state.during = deny
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        // The user's own uncommitted work, already in the working tree before the agent starts.
        yield* write(directory, "orders-core/OrderService.java", "class OrderService { /* user work */ }\n")

        const settled = yield* writeFile(
          registry,
          "orders-core/OrderService.java",
          "class OrderService { /* agent */ }\n",
        )

        expect(settled.status).toBe("error")
        expect(approvals(state).map((item) => item.action)).toEqual(["protected_path"])
        expect(approvals(state)[0]?.metadata?.summary).toEqual([
          "Write orders-core/OrderService.java",
          "Existing work: unstaged modification",
          "Potential conflict: this file already has changes that are not part of this request.",
        ])
        expect(yield* read(directory, "orders-core/OrderService.java")).toBe("class OrderService { /* user work */ }\n")
      }).pipe(provide(directory, state))
    }),
  )

  it.live("refuses a file with uncommitted work when the workspace says so", () =>
    withRepo({ "README.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        yield* write(directory, "README.md", "user notes\n")

        const settled = yield* editFile(registry, "README.md", "user notes", "agent notes")

        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("already has uncommitted work")
        expect(approvals(state)).toEqual([])
        expect(yield* read(directory, "README.md")).toBe("user notes\n")
      }).pipe(provide(directory, state, { uncommitted_changes: "refuse" }))
    }),
  )

  it.live("detects a staged modification", () =>
    withRepo({ "README.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        yield* write(directory, "README.md", "staged work\n")
        yield* Effect.promise(() => git(directory, "add", "README.md"))

        expect((yield* writeFile(registry, "README.md", "agent\n")).status).toBe("completed")
        expect(approvals(state)[0]?.metadata?.summary).toContain("Existing work: staged modification")
      }).pipe(provide(directory, state))
    }),
  )

  it.live("detects an untracked file", () =>
    withRepo({ "README.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        yield* write(directory, "NOTES.local.md", "in progress\n")

        expect((yield* writeFile(registry, "NOTES.local.md", "agent\n")).status).toBe("completed")
        expect(approvals(state)[0]?.metadata?.summary).toContain("Existing work: untracked")
      }).pipe(provide(directory, state))
    }),
  )

  it.live("detects a tracked file deleted from the working tree", () =>
    withRepo({ "docs/api.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        yield* Effect.promise(() => fs.rm(path.join(directory, "docs/api.md")))

        expect((yield* writeFile(registry, "docs/api.md", "restored\n")).status).toBe("completed")
        expect(approvals(state)[0]?.metadata?.summary).toContain("Existing work: unstaged deletion")
      }).pipe(provide(directory, state))
    }),
  )

  it.live("reports a rename as a deletion plus an addition", () =>
    withRepo({ "docs/api.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        yield* Effect.promise(() => git(directory, "mv", "docs/api.md", "docs/http.md"))

        expect((yield* writeFile(registry, "docs/http.md", "renamed work\n")).status).toBe("completed")
        expect((yield* writeFile(registry, "docs/api.md", "recreated\n")).status).toBe("completed")
        expect(approvals(state)[0]?.metadata?.summary).toContain("Existing work: staged addition")
        expect(approvals(state)[1]?.metadata?.summary).toContain("Existing work: staged deletion")
      }).pipe(provide(directory, state))
    }),
  )

  it.live("refuses a patch that touches a protected path and applies nothing", () =>
    withRepo({ "pricing/src/test/java/com/example/PricingTest.java": "original test\n" }, (directory) => {
      const state = fixture()
      const file = "pricing/src/test/java/com/example/PricingTest.java"
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        expect(
          yield* executeTool(registry, call("patch", { patchText: updatePatch(file, "original test", "patched test") })),
        ).toMatchObject({
          status: "error",
          error: { message: expect.stringContaining("is protected in this workspace") },
        })
        expect(approvals(state)).toEqual([])
        expect(yield* read(directory, file)).toBe("original test\n")
      }).pipe(provide(directory, state, { protected_paths: ["**/*Test.java"] }))
    }),
  )

  it.live("does not apply a patch over content that changed while approval was pending", () =>
    withRepo({ "notes.txt": "original\n" }, (directory) => {
      const state = fixture()
      state.during = () => write(directory, "notes.txt", "someone else\n")
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        expect(
          yield* executeTool(registry, call("patch", { patchText: updatePatch("notes.txt", "original", "patched") })),
        ).toMatchObject({
          status: "error",
          error: { message: expect.stringContaining("changed while the patch was awaiting approval") },
        })
        expect(yield* read(directory, "notes.txt")).toBe("someone else\n")
      }).pipe(
        provide(directory, state, { protected_paths: ["notes.txt"], require_approval_for_protected_writes: true }),
      )
    }),
  )

  it.live("resolves a traversal segment before matching a protected directory", () =>
    withRepo({ "sub/keep.txt": "keep\n", "secrets/key.txt": "secret\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const settled = yield* writeFile(registry, "sub/../secrets/key.txt", "leaked\n")

        expect(settled.status).toBe("error")
        expect(settled.error?.message).toContain("secrets/key.txt is protected")
        expect(yield* read(directory, "secrets/key.txt")).toBe("secret\n")
      }).pipe(provide(directory, state, { protected_paths: ["secrets/**"] }))
    }),
  )

  it.live("resolves a link that leaves the workspace before matching a protected directory", () =>
    withRepo({ "README.md": "base\n" }, (directory) =>
      Effect.gen(function* () {
        const outside = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-protection-outside-")))
        yield* Effect.addFinalizer(() => Effect.promise(() => fs.rm(outside, { recursive: true, force: true })))
        yield* write(outside, "secrets/key.txt", "secret\n")
        // Directory junctions need no privilege on Windows; symlinks need none on POSIX.
        yield* Effect.promise(() =>
          isWindows
            ? fs.symlink(path.join(outside, "secrets"), path.join(directory, "linked"), "junction")
            : fs.symlink(path.join(outside, "secrets"), path.join(directory, "linked")),
        )
        const state = fixture()
        return yield* Effect.gen(function* () {
          const registry = yield* Tool.Service
          const settled = yield* writeFile(registry, "linked/key.txt", "leaked\n")

          expect(settled.status).toBe("error")
          expect(settled.error?.message).toContain("is protected")
          expect(yield* read(outside, "secrets/key.txt")).toBe("secret\n")
        }).pipe(provide(directory, state, { protected_paths: ["**/secrets/**"] }))
      }),
    ),
  )

  it.live("asks for each of two concurrent writes to the same protected path", () =>
    withRepo({ "src/a.txt": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const settled = yield* Effect.all(
          [writeFile(registry, "src/a.txt", "first\n"), writeFile(registry, "src/a.txt", "second\n")],
          { concurrency: "unbounded" },
        )

        expect(settled.map((item) => item.status)).toEqual(["completed", "completed"])
        expect(approvals(state).map((item) => item.action)).toEqual(["protected_path", "protected_path"])
        // Serialized by the mutation lock: one whole file, never an interleaving of both.
        expect(["first\n", "second\n"]).toContain(yield* read(directory, "src/a.txt"))
      }).pipe(
        provide(directory, state, { protected_paths: ["src/a.txt"], require_approval_for_protected_writes: true }),
      )
    }),
  )

  it.live("leaves the file untouched when the run is interrupted while approval is pending", () =>
    withRepo({ "src/a.txt": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        const registry = yield* Tool.Service
        const asked = yield* Deferred.make<void>()
        const silence = yield* Deferred.make<void>()
        state.during = () =>
          Deferred.succeed(asked, undefined).pipe(
            Effect.orDie,
            Effect.andThen(Deferred.await(silence).pipe(Effect.orDie, Effect.asVoid)),
          )

        const fiber = yield* writeFile(registry, "src/a.txt", "agent\n").pipe(Effect.forkScoped)
        yield* Deferred.await(asked)
        yield* Fiber.interrupt(fiber)
        yield* Deferred.succeed(silence, undefined)

        expect(yield* read(directory, "src/a.txt")).toBe("base\n")
        expect(approvals(state).map((item) => item.action)).toEqual(["protected_path"])
      }).pipe(
        provide(directory, state, { protected_paths: ["src/a.txt"], require_approval_for_protected_writes: true }),
      )
    }),
  )
})

describe("Protection scope", () => {
  it.live("does not intercept a process that writes a protected path (documented shell gap)", () =>
    withRepo({ "README.md": "base\n" }, (directory) => {
      const state = fixture()
      return Effect.gen(function* () {
        yield* Effect.promise(() => fs.mkdir(path.join(directory, "secrets")))
        const shell = ShellSelect.resolve({ priority: "compat" })
        const file = path.join("secrets", "key.txt")
        const environment = yield* Environment.Service
        const exit = yield* Effect.scoped(
          environment.spawner
            .spawn(
              ChildProcess.make(
                shell,
                ShellSelect.args(shell, ShellSelect.ps(shell) ? `Set-Content -Path '${file}' -Value x` : `echo x > "${file}"`),
                { cwd: directory, stdin: "ignore" },
              ),
            )
            .pipe(Effect.flatMap((handle) => handle.exitCode)),
        )

        // Shell commands, build scripts and external CLI agents run with the host user's own
        // authority, so the protection policy cannot stop them. See `permissions.mdx`.
        expect(exit).toBe(ChildProcessSpawner.ExitCode(0))
        expect((yield* read(directory, "secrets/key.txt")).trim()).toBe("x")
        expect(approvals(state)).toEqual([])
      }).pipe(provide(directory, state, { protected_paths: ["secrets/**"] }))
    }),
  )
})
