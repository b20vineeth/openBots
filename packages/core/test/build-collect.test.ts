import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { BuildCollect } from "@openbots/core/build/collect"
import { detect } from "@openbots/core/build"
import { FSUtil } from "@openbots/util/fs-util"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const layer = AppNodeBuilder.build(LayerNode.group([FSUtil.node]))
const it = testEffect(layer)

/** A disposable project directory; every test writes inside one and removes it afterwards. */
const fixture = (files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-build-")))
    yield* Effect.promise(async () => {
      for (const [name, content] of Object.entries(files)) {
        await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
        await fs.writeFile(path.join(root, name), content)
      }
    })
    return root
  })

const removed = (root: string) => Effect.promise(() => fs.rm(root, { recursive: true, force: true }))

const withFixture = <A, E, R>(
  files: Readonly<Record<string, string>>,
  body: (root: string) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const root = yield* fixture(files)
    return yield* body(root).pipe(Effect.ensuring(removed(root)))
  })

/** Whether this host lets the process create a symlink; Windows without Developer Mode does not. */
const symlinks = await Effect.runPromise(
  Effect.gen(function* () {
    const root = yield* fixture({ "target.txt": "outside" })
    const created = yield* Effect.promise(() =>
      fs
        .symlink(path.join(root, "target.txt"), path.join(root, "link.txt"))
        .then(() => true)
        .catch(() => false),
    )
    yield* removed(root)
    return created
  }),
)

describe("workspace collection", () => {
  it.effect("reads project manifests and never a dependency or generated tree", () =>
    withFixture(
      {
        "package.json": JSON.stringify({ name: "app", scripts: { build: "tsc" } }),
        "bun.lock": "",
        "services/api/pom.xml": "<project/>",
        "node_modules/dep/package.json": "{}",
        "target/package.json": "{}",
        "dist/app/package.json": "{}",
        "sub/build/package.json": "{}",
      },
      (root) =>
        Effect.gen(function* () {
          const fsService = yield* FSUtil.Service
          const collection = yield* BuildCollect.collect({ fs: fsService, root })

          expect(collection.root).toBe(FSUtil.resolve(root))
          expect(collection.workspace.paths).toEqual(["bun.lock", "package.json", "services/api/pom.xml"])
          expect(Object.keys(collection.workspace.contents)).toEqual(["package.json", "services/api/pom.xml"])
          expect(collection.truncated).toBe(false)
          expect(collection.skipped).toEqual([])
          expect(collection.complete).toBe(true)
        }),
    ),
  )

  it.effect("produces evidence the detector plans from", () =>
    withFixture(
      { "package.json": JSON.stringify({ scripts: { build: "tsc -p .", test: "bun test" } }), "bun.lock": "" },
      (root) =>
        Effect.gen(function* () {
          const fsService = yield* FSUtil.Service
          const collection = yield* BuildCollect.collect({ fs: fsService, root })
          const detection = detect({
            workspace: collection.workspace,
            platform: "linux",
            complete: collection.complete,
          })

          expect(detection.plans.map((plan) => plan.stack)).toEqual(["bun"])
          expect(detection.plans[0]?.build?.argv).toEqual(["bun", "run", "build"])
          expect(detection.ambiguous).toEqual([])
          expect(detection.complete).toBe(true)
        }),
    ),
  )

  it.effect("reports a manifest the depth bound left out instead of treating the project as empty", () =>
    withFixture(
      {
        "a/b/c/d/e/f/package.json": "{}",
        "a/b/c/d/e/f/g/package.json": "{}",
      },
      (root) =>
        Effect.gen(function* () {
          const fsService = yield* FSUtil.Service
          const collection = yield* BuildCollect.collect({ fs: fsService, root })
          const detection = detect({
            workspace: collection.workspace,
            platform: "linux",
            complete: collection.complete,
          })

          expect(collection.workspace.paths).toEqual(["a/b/c/d/e/f/package.json"])
          expect(collection.truncated).toBe(false)
          expect(collection.skipped).toEqual([
            { path: "a/b/c/d/e/f/g/package.json", reason: "is deeper than 6 directory levels" },
          ])
          expect(collection.complete).toBe(false)
          expect(detection.complete).toBe(false)
        }),
    ),
  )

  it.effect("reports an empty project as complete discovery", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const collection = yield* BuildCollect.collect({ fs: fsService, root })
        const detection = detect({
          workspace: collection.workspace,
          platform: "linux",
          complete: collection.complete,
        })

        expect(collection.workspace.paths).toEqual([])
        expect(collection.skipped).toEqual([])
        expect(collection.truncated).toBe(false)
        expect(collection.complete).toBe(true)
        expect(detection.plans).toEqual([])
        expect(detection.complete).toBe(true)
        expect(detection.ambiguous).toEqual([])
      }),
    ),
  )

  it.effect("reports the file bound so a truncated walk is never mistaken for an empty project", () =>
    withFixture(
      Object.fromEntries(Array.from({ length: 401 }, (_, index) => [`m${index}/package.json`, "{}"])),
      (root) =>
        Effect.gen(function* () {
          const fsService = yield* FSUtil.Service
          const collection = yield* BuildCollect.collect({ fs: fsService, root })

          expect(collection.workspace.paths).toHaveLength(400)
          expect(collection.truncated).toBe(true)
          expect(collection.complete).toBe(false)
        }),
    ),
  )

  it.effect("reports an oversized manifest instead of reading it", () =>
    withFixture({ "package.json": " ".repeat(262_145) }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const collection = yield* BuildCollect.collect({ fs: fsService, root })

        expect(collection.workspace.paths).toEqual([])
        expect(collection.skipped).toEqual([{ path: "package.json", reason: "is larger than 262144 bytes" }])
        expect(collection.complete).toBe(false)
      }),
    ),
  )

  it.effect("keeps a manifest that is not valid JSON, so the detector reports it", () =>
    withFixture({ "package.json": "{", "bun.lock": "" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const collection = yield* BuildCollect.collect({ fs: fsService, root })
        const detection = detect({
          workspace: collection.workspace,
          platform: "linux",
          complete: collection.complete,
        })

        expect(collection.workspace.contents["package.json"]).toBe("{")
        expect(detection.plans).toEqual([])
        expect(detection.ambiguous.join(" ")).toContain("could not be read as JSON")
      }),
    ),
  )

  it.effect("refuses a root that is not a directory", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const failure = yield* BuildCollect.collect({ fs: fsService, root: path.join(root, "missing") }).pipe(Effect.flip)

        expect(failure).toBeInstanceOf(BuildCollect.UnsafeRoot)
      }),
    ),
  )

  it.effect("refuses to canonicalize a path the filesystem will not resolve", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        // A lexical fallback would hand back a path here; containment cannot be decided from one, so the
        // helper reports nothing and every caller treats that as a refusal.
        expect(yield* BuildCollect.canonical(fsService, path.join(root, "missing"))).toBeUndefined()
        expect(yield* BuildCollect.canonical(fsService, root)).toBe(FSUtil.resolve(root))
      }),
    ),
  )

  test.skipIf(!symlinks)("rejects a manifest that resolves outside the project", () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const outside = yield* fixture({ "pom.xml": "<outside/>" })
        const root = yield* fixture({})
        yield* Effect.promise(() => fs.symlink(path.join(outside, "pom.xml"), path.join(root, "pom.xml")))
        const fsService = yield* FSUtil.Service

        const collection = yield* BuildCollect.collect({ fs: fsService, root }).pipe(
          Effect.ensuring(removed(root)),
          Effect.ensuring(removed(outside)),
        )

        expect(collection.workspace.paths).toEqual([])
        expect(collection.workspace.contents).toEqual({})
        expect(collection.skipped).toEqual([{ path: "pom.xml", reason: "resolves outside the project" }])
        expect(collection.complete).toBe(false)
      }).pipe(Effect.provide(layer)),
    ),
  )
})

describe("wrapper collection", () => {
  it.effect("collects the Windows Gradle wrapper the detector then runs", () =>
    withFixture({ "build.gradle": "", "gradlew.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const collection = yield* BuildCollect.collect({ fs: fsService, root })
        const detection = detect({
          workspace: collection.workspace,
          platform: "win32",
          complete: collection.complete,
        })

        expect(collection.workspace.paths).toEqual(["build.gradle", "gradlew.cmd"])
        expect(detection.plans[0]?.build?.argv).toEqual(["gradlew.cmd", "build"])
        expect(detection.ambiguous).toEqual([])
      }),
    ),
  )

  it.effect("collects a wrapper this host cannot run so the detector can refuse it", () =>
    withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const collection = yield* BuildCollect.collect({ fs: fsService, root })
        const detection = detect({
          workspace: collection.workspace,
          platform: "linux",
          complete: collection.complete,
        })

        expect(collection.workspace.paths).toEqual(["mvnw.cmd", "pom.xml"])
        // The wrapper is present, so the plan must not pretend it is absent and use `mvn` from PATH.
        expect(detection.plans[0]?.build).toBeUndefined()
        expect(detection.plans[0]?.wrapper).toBe(true)
        expect(detection.missing).toEqual([])
        expect(detection.ambiguous.join(" ")).toContain("cannot run")
        expect(collection.complete).toBe(true)
      }),
    ),
  )
})
