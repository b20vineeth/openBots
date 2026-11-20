import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import type { Plan, Platform } from "@openbots/core/build"
import { BuildExecutable } from "@openbots/core/build/executable"
import { FSUtil } from "@openbots/util/fs-util"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([FSUtil.node])))

const fixture = (files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-exe-")))
    yield* Effect.promise(async () => {
      for (const [name, content] of Object.entries(files)) await fs.writeFile(path.join(root, name), content)
    })
    return root
  })

const removed = (root: string) => Effect.promise(() => fs.rm(root, { recursive: true, force: true }))

const withFixture = <A, E, R>(files: Readonly<Record<string, string>>, body: (root: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const root = yield* fixture(files)
    return yield* body(root).pipe(Effect.ensuring(removed(root)))
  })

const plan = (overrides: Partial<Plan> & Pick<Plan, "executable">): Plan => ({
  stack: "maven",
  root: ".",
  wrapper: false,
  notes: [],
  build: { argv: [overrides.executable], cwd: ".", coversTests: true },
  ...overrides,
})

const resolveWith = (
  target: Plan,
  platform: Platform,
  lookup: (name: string) => string | undefined,
  root: string,
  fsService: FSUtil.Interface,
) => BuildExecutable.resolve({ plan: target, platform, lookup, root, fs: fsService })

describe("executable resolution", () => {
  it.effect("runs the Windows wrapper the plan named", () =>
    withFixture({ "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ executable: "mvnw.cmd", wrapper: true }), "win32", () => undefined, root, fsService)

        expect(result.state).toBe("ready")
        if (result.state !== "ready") return
        expect(result.executable).toBe(FSUtil.resolve(path.join(root, "mvnw.cmd")))
        expect(result.cwd).toBe(FSUtil.resolve(root))
      }),
    ),
  )

  it.effect("runs the POSIX wrapper on macOS and Linux", () =>
    withFixture({ mvnw: "#!/bin/sh" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        for (const platform of ["darwin", "linux"] as const) {
          const result = yield* resolveWith(plan({ executable: "./mvnw", wrapper: true }), platform, () => undefined, root, fsService)
          expect(result.state).toBe("ready")
          if (result.state !== "ready") return
          expect(result.executable).toBe(FSUtil.resolve(path.join(root, "mvnw")))
        }
      }),
    ),
  )

  it.effect("reports a declared wrapper that is missing", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ executable: "gradlew.bat", wrapper: true }), "win32", () => undefined, root, fsService)

        expect(result).toMatchObject({ state: "rejected", executable: "gradlew.bat", reason: "declared wrapper is missing" })
      }),
    ),
  )

  it.effect("refuses a wrapper that names a path instead of a project file", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        for (const executable of ["../evil.cmd", "sub/mvnw.cmd", "..\\evil.cmd"]) {
          const result = yield* resolveWith(plan({ executable, wrapper: true }), "win32", () => undefined, root, fsService)
          expect({ executable, state: result.state }).toEqual({ executable, state: "rejected" })
        }
      }),
    ),
  )

  it.effect("refuses a POSIX wrapper on Windows", () =>
    withFixture({ mvnw: "#!/bin/sh" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ executable: "./mvnw", wrapper: true }), "win32", () => undefined, root, fsService)

        expect(result).toMatchObject({ state: "rejected", reason: "Windows cannot run a POSIX wrapper" })
      }),
    ),
  )

  it.effect("reports a missing toolchain without substituting another one", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ executable: "mvn" }), "linux", () => undefined, root, fsService)

        expect(result).toEqual({ state: "missing", stack: "maven", executable: "mvn" })
      }),
    ),
  )

  it.effect("accepts an absolute program from toolchain discovery", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ stack: "bun", executable: "bun" }), "darwin", () => "/usr/local/bin/bun", root, fsService)

        expect(result).toMatchObject({ state: "ready", executable: "/usr/local/bin/bun", cwd: FSUtil.resolve(root) })
      }),
    ),
  )

  it.effect("refuses a discovery result that is not an absolute path", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* resolveWith(plan({ executable: "cargo", stack: "rust" }), "linux", () => "cargo", root, fsService)

        expect(result).toMatchObject({ state: "rejected", reason: "resolved executable is not an absolute path" })
      }),
    ),
  )

  it.effect("refuses a working directory outside the project", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const target = plan({
          executable: "mvn",
          build: { argv: ["mvn", "-B", "verify"], cwd: "../outside", coversTests: true },
        })
        const result = yield* resolveWith(target, "linux", () => "/usr/bin/mvn", root, fsService)

        expect(result).toMatchObject({ state: "rejected", reason: "working directory escapes the project" })
      }),
    ),
  )

  it.effect("refuses a Windows wrapper on macOS and Linux", () =>
    withFixture({ "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        for (const platform of ["darwin", "linux"] as const) {
          const result = yield* resolveWith(plan({ executable: "mvnw.cmd", wrapper: true }), platform, () => undefined, root, fsService)
          expect(result).toMatchObject({ state: "rejected", reason: "this platform cannot run a Windows wrapper" })
        }
      }),
    ),
  )

  it.effect("refuses a working directory that cannot be canonicalized", () =>
    withFixture({}, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const target = plan({
          executable: "mvn",
          build: { argv: ["mvn", "-B", "verify"], cwd: "missing", coversTests: true },
        })
        const result = yield* resolveWith(target, "linux", () => "/usr/bin/mvn", root, fsService)

        // The directory does not exist, so nothing can prove it is inside the project; a lexical fallback
        // would have accepted it and handed a relative directory to the executor.
        expect(result.state).toBe("rejected")
      }),
    ),
  )

  it.effect("resolves every plan in order and reports each outcome", () =>
    withFixture({ "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const results = yield* BuildExecutable.resolveAll({
          plans: [
            plan({ executable: "mvnw.cmd", wrapper: true }),
            plan({ stack: "rust", executable: "cargo", build: { argv: ["cargo", "build"], cwd: ".", coversTests: false } }),
          ],
          platform: "win32",
          root,
          fs: fsService,
          lookup: () => undefined,
        })

        expect(results.map((result) => result.state)).toEqual(["ready", "missing"])
        expect(results[1]).toMatchObject({ stack: "rust", executable: "cargo" })
      }),
    ),
  )
})
