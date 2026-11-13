import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Location } from "@openbots/core/location"
import { FileAccess } from "@openbots/core/file-access"
import { Permission } from "@openbots/core/permission"
import { Tool } from "@openbots/core/tool"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { location } from "./fixture/location"
import { tmpdirScoped, withTempDir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { toolIdentity } from "./lib/tool"

interface Fixture {
  readonly assertions: Permission.AssertInput[]
  readonly denied: Set<Permission.AssertInput["action"]>
}

const fixture = (): Fixture => ({ assertions: [], denied: new Set() })

const permission = (state: Fixture) =>
  permissionLayer({
    assert: (input) =>
      Effect.sync(() => state.assertions.push(input)).pipe(
        Effect.andThen(
          state.denied.has(input.action)
            ? Effect.fail(
                new Permission.BlockedError({
                  rules: [],
                  permission: input.action,
                  resources: input.resources,
                }),
              )
            : Effect.void,
        ),
      ),
  })

function provide(directory: string, state: Fixture, projectDirectory = directory) {
  return Effect.provide(
    LayerNode.compile(FileAccess.node, {
      replacements: [
        Permission.node.replace(permission(state)),
        Location.node.replace(
          Layer.succeed(
            Location.Service,
            Location.Service.of(
              location(
                { directory: AbsolutePath.make(directory) },
                { projectDirectory: AbsolutePath.make(projectDirectory) },
              ),
            ),
          ),
        ),
      ],
    }),
  )
}

const context = {
  sessionID: Session.ID.make("ses_file_access_test"),
  agent: toolIdentity.agent,
  messageID: toolIdentity.messageID,
  id: Tool.CallID.make("call-file-access"),
}

const isWindows = process.platform === "win32"
const windowsTest = isWindows ? it.live : it.live.skip
const posixTest = isWindows ? it.live.skip : it.live

describe("FileAccess containment", () => {
  it.live("keeps an in-workspace read internal and asks for read only", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => fs.mkdir(path.join(directory, "src")))
        yield* Effect.promise(() => Bun.write(path.join(directory, "src", "a.txt"), "inside"))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.authorizeRead("src/a.txt", context)
          expect(target.resource).toBe("src/a.txt")
          expect(target.externalDirectory).toBeUndefined()
          expect(state.assertions).toEqual([
            {
              action: "read",
              resources: ["src/a.txt"],
              save: ["*"],
              sessionID: context.sessionID,
              agent: toolIdentity.agent,
              source: { type: "tool", messageID: toolIdentity.messageID, id: context.id },
            },
          ])
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("normalises traversal that stays inside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          expect(yield* access.resolve({ path: path.join("src", "..", "ok.txt") })).toMatchObject({
            absolute: path.join(directory, "ok.txt"),
            resource: "ok.txt",
          })
          expect((yield* access.resolve({ path: path.join("src", "..", "ok.txt") })).externalDirectory).toBeUndefined()
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("requires external approval for traversal that leaves the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({
            path: path.join("..", path.basename(outside.path), "secret.txt"),
          })
          expect(target.externalDirectory).toMatchObject({
            action: "external_directory",
            directory: path.resolve(outside.path),
            resource: path.join(path.resolve(outside.path), "*").replaceAll("\\", "/"),
          })
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("requires external approval for an absolute path outside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join(outside.path, "absolute.txt") })
          expect(target.externalDirectory?.directory).toBe(AbsolutePath.make(path.resolve(outside.path)))
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("does not treat a sibling directory sharing a prefix as internal", () =>
    withTempDir(({ path: root }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "ws")
        const evil = path.join(root, "ws-evil")
        yield* Effect.promise(() => Promise.all([fs.mkdir(directory), fs.mkdir(evil)]))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join(root, "ws-evil", "x.txt") })
          expect(target.externalDirectory).toBeDefined()
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("does not assert read when the external directory is denied", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        yield* Effect.promise(() => Bun.write(path.join(outside.path, "secret.txt"), "outside"))
        const state = fixture()
        state.denied.add("external_directory")
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const exit = yield* Effect.exit(
            access.authorizeRead(path.join("..", path.basename(outside.path), "secret.txt"), context),
          )
          expect(exit._tag).toBe("Failure")
          // The directory approval is the only thing that ran: no read approval was recorded.
          expect(state.assertions.map((item) => item.action)).toEqual(["external_directory"])
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("asserts the external directory before the read, and stops when read is denied", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        const state = fixture()
        state.denied.add("read")
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const exit = yield* Effect.exit(
            access.authorizeRead(path.join("..", path.basename(outside.path), "secret.txt"), context),
          )
          expect(exit._tag).toBe("Failure")
          expect(state.assertions.map((item) => item.action)).toEqual(["external_directory", "read"])
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("resolves a prospective in-workspace path without reading it", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          expect(yield* access.resolve({ path: "does-not-exist/yet.txt" })).toEqual({
            absolute: AbsolutePath.make(path.join(directory, "does-not-exist", "yet.txt")),
            canonical: AbsolutePath.make(path.join(directory, "does-not-exist", "yet.txt")),
            resource: "does-not-exist/yet.txt",
          })
          expect(state.assertions).toEqual([])
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("keeps spaces, unicode and mixed separators inside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => fs.mkdir(path.join(directory, "sub")))
        yield* Effect.promise(() => Bun.write(path.join(directory, "sub", "文件 with space.txt"), "content"))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.authorizeRead("sub/文件 with space.txt", context)
          expect(target.resource).toBe("sub/文件 with space.txt")
          expect(target.externalDirectory).toBeUndefined()
          // A backslash is a separator on Windows and a literal character elsewhere; either way the
          // resolved path stays inside this workspace.
          expect((yield* access.resolve({ path: "sub\\文件 with space.txt" })).externalDirectory).toBeUndefined()
        }).pipe(provide(directory, state))
      }),
    ),
  )

  // R-1: a link is classified by where it actually points, so it needs the same external_directory
  // approval as naming the outside path directly. The lexical identity is kept for reporting.
  posixTest("requires external approval for a symlinked file outside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        yield* Effect.promise(() => Bun.write(path.join(outside.path, "secret.txt"), "outside"))
        yield* Effect.promise(() => fs.symlink(path.join(outside.path, "secret.txt"), path.join(directory, "escape.txt")))
        const real = yield* Effect.promise(() => fs.realpath(outside.path))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.authorizeRead("escape.txt", context)
          expect(target.resource).toBe("escape.txt")
          expect(target.externalDirectory?.directory).toBe(AbsolutePath.make(real))
          expect(state.assertions.map((item) => item.action)).toEqual(["external_directory", "read"])
        }).pipe(provide(directory, state))
      }),
    ),
  )

  posixTest("requires external approval for a symlinked directory outside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        yield* Effect.promise(() => fs.symlink(outside.path, path.join(directory, "escape")))
        const real = yield* Effect.promise(() => fs.realpath(outside.path))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join("escape", "secret.txt") })
          // An external target keeps its absolute, slash-normalised identity.
          expect(target.resource).toBe(path.join(directory, "escape", "secret.txt").replaceAll(path.sep, "/"))
          expect(target.externalDirectory?.directory).toBe(AbsolutePath.make(real))
        }).pipe(provide(directory, state))
      }),
    ),
  )

  windowsTest("requires external approval for an NTFS junction outside the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        yield* Effect.promise(() => Bun.write(path.join(outside.path, "secret.txt"), "outside"))
        yield* Effect.promise(() => fs.symlink(outside.path, path.join(directory, "junction"), "junction"))
        const real = yield* Effect.promise(() => fs.realpath(outside.path))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join("junction", "secret.txt") })
          expect(target.resource).toBe(path.join(directory, "junction", "secret.txt").replaceAll(path.sep, "/"))
          expect(target.externalDirectory?.directory).toBe(AbsolutePath.make(real))
        }).pipe(provide(directory, state))
      }),
    ),
  )

  windowsTest("normalises drive-letter and UNC inputs before deciding containment", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const drive = path.resolve(directory)
          expect((yield* access.resolve({ path: drive, kind: "directory" })).externalDirectory).toBeUndefined()
          // An explicit kind skips the stat, so the UNC boundary is decided without touching the network.
          const unc = yield* access.resolve({ path: "\\\\server\\share\\file.txt", kind: "file" })
          expect(unc.externalDirectory?.resource).toBe("//server/share/*")
          // External resources are slash-normalised while the absolute target keeps the UNC form.
          expect(unc.resource).toBe("//server/share/file.txt")
          expect(unc.absolute.replaceAll("\\", "/")).toBe("//server/share/file.txt")
        }).pipe(provide(directory, state))
      }),
    ),
  )
})

describe("workspace isolation", () => {
  it.live("separates two workspace trees for the same absolute path", () =>
    withTempDir(({ path: root }) =>
      Effect.gen(function* () {
        const a = path.join(root, "a")
        const b = path.join(root, "b")
        yield* Effect.promise(() => Promise.all([fs.mkdir(a), fs.mkdir(b)]))
        yield* Effect.promise(() => Bun.write(path.join(a, "shared.txt"), "a-only"))

        const inA = fixture()
        const underA = yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join(a, "shared.txt") })
          return { target, assertions: inA.assertions }
        }).pipe(provide(a, inA))

        const inB = fixture()
        const underB = yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join(a, "shared.txt") })
          return { target, assertions: inB.assertions }
        }).pipe(provide(b, inB))

        expect(underA.target.resource).toBe("shared.txt")
        expect(underA.target.externalDirectory).toBeUndefined()
        expect(underB.target.externalDirectory).toBeDefined()
        expect(underB.target.externalDirectory?.directory).toBe(AbsolutePath.make(a))
      }),
    ),
  )

  it.live("scopes the external approval to the escaping directory, not the workspace", () =>
    withTempDir(({ path: directory }) =>
      Effect.gen(function* () {
        const outside = yield* tmpdirScoped()
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join("..", path.basename(outside.path), "x.txt") })
          const approved = target.externalDirectory!
          expect(approved.save).toBe(path.join(path.resolve(outside.path), "*").replaceAll("\\", "/"))
          // The workspace itself is never part of the external approval.
          expect(approved.resource.startsWith(path.resolve(directory).replaceAll("\\", "/"))).toBe(false)
        }).pipe(provide(directory, state))
      }),
    ),
  )

  // P0-1: the saved grant is the directory the prompt named. Walking up to a checkout above the
  // workspace used to persist that ancestor (a home directory above a temp path, for example).
  it.live("scopes a saved external grant to the approved directory, not the checkout above it", () =>
    withTempDir(({ path: root }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "ws")
        const escaped = yield* tmpdirScoped()
        const outside = escaped.path
        yield* Effect.promise(() => fs.mkdir(directory))
        // A checkout above the workspace is what previously widened the saved grant to `root`.
        yield* Effect.promise(() => fs.mkdir(path.join(root, ".git")))
        const state = fixture()
        yield* Effect.gen(function* () {
          const access = yield* FileAccess.Service
          const target = yield* access.resolve({ path: path.join(outside, "x.txt") })
          const approved = target.externalDirectory!

          expect(approved.save).toBe(path.join(path.resolve(outside), "*").replaceAll("\\", "/"))
          // Nothing above the approved directory is part of the grant.
          expect(approved.save.startsWith(path.resolve(root).replaceAll("\\", "/"))).toBe(false)
          // The workspace itself is never widened either.
          expect(approved.save.startsWith(path.resolve(directory).replaceAll("\\", "/"))).toBe(false)
        }).pipe(provide(directory, state))
      }),
    ),
  )

  it.live("removes its temporary workspace after use", () =>
    Effect.gen(function* () {
      const directory = yield* withTempDir((tmp) =>
        Effect.promise(async () => {
          await Bun.write(path.join(tmp.path, "kept.txt"), "x")
          return tmp.path
        }),
      )
      expect(yield* Effect.promise(() => fs.access(directory).then(() => true).catch(() => false))).toBe(false)
    }),
  )
})
