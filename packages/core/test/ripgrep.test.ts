import { beforeEach, describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Cause, Deferred, Effect, Exit, Fiber, Layer } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Environment } from "@openbots/core/environment/index"
import { Location } from "@openbots/core/location"
import { Ripgrep } from "@openbots/core/ripgrep"
import { RelativePath } from "@openbots/core/schema"
import { hostEnvironmentLayer } from "./fixture/environment"
import { tmpdir, tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { tempLocationLayer } from "./fixture/location"

const it = testEffect(AppNodeBuilder.build(Ripgrep.node, [Location.node.replace(tempLocationLayer)]))

// Cancellation is a contract of `Ripgrep.Interface`, so these tests observe the real child processes
// rather than a proxy: the spawner seam records each pid, and a park holds a handle after it exists
// but before the search receives it, which is the only window where startup can be cancelled.
const cancelSpawns: number[] = []
const cancelParks: Array<{ parked: Deferred.Deferred<void>; release: Deferred.Deferred<void> }> = []
let spawnSignal: Deferred.Deferred<void> | undefined

const recordingEnvironment = Layer.effect(
  Environment.Service,
  Effect.gen(function* () {
    const environment = yield* Environment.Service
    return Environment.Service.of({
      ...environment,
      spawner: ChildProcessSpawner.make((command) =>
        environment.spawner.spawn(command).pipe(
          Effect.tap((handle) => Effect.sync(() => cancelSpawns.push(handle.pid))),
          Effect.tap(() => (spawnSignal ? Deferred.succeed(spawnSignal, undefined) : Effect.void)),
          Effect.tap(() => {
            const park = cancelParks.shift()
            if (!park) return Effect.void
            return Effect.gen(function* () {
              yield* Deferred.succeed(park.parked, undefined)
              yield* Deferred.await(park.release)
            })
          }),
        ),
      ),
    })
  }),
).pipe(Layer.provide(hostEnvironmentLayer))

const itCancel = testEffect(
  AppNodeBuilder.build(Ripgrep.node, [
    Location.node.replace(tempLocationLayer),
    Environment.node.replace(recordingEnvironment),
  ]),
)

const writeFiles = (directory: string, count: number) =>
  Effect.promise(() =>
    Promise.all(
      Array.from({ length: count }, (_, index) => Bun.write(path.join(directory, `f${index}.ts`), "needle\n")),
    ),
  )

const fileNames = (count: number) =>
  Array.from({ length: count }, (_, index) => RelativePath.make(`f${index}.ts`)).sort()

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The spawner releases a child inside the interruption, so a settled cancellation means it is gone. */
const expectGone = (pid: number) => expect({ pid, running: isRunning(pid) }).toEqual({ pid, running: false })

/** A cancelled search settles as a typed failure that preserves the caller's abort reason. */
const expectCancelled = <A, E>(exit: Exit.Exit<A, E>, reason: Error) => {
  expect(Exit.isFailure(exit)).toBe(true)
  if (!Exit.isFailure(exit)) return
  const error = Cause.squash(exit.cause)
  expect(error).toBeInstanceOf(Ripgrep.Error)
  expect((error as Ripgrep.Error).cause).toBe(reason)
}

describe("Ripgrep", () => {
  for (const hidden of [undefined, false, true]) {
    for (const limit of hidden ? [10] : [1, 10]) {
      it.live(`glob honors hidden=${hidden} before limit=${limit}`, () =>
        Effect.gen(function* () {
          const tmp = yield* tmpdirScoped()
          yield* Effect.promise(() =>
            Promise.all(
              ["src/visible.ts", ".hidden.ts", "src/.hidden.ts", ".hidden/nested.ts", ".git/config.ts"].map((file) =>
                Bun.write(path.join(tmp.path, file), "needle\n"),
              ),
            ),
          )
          const ripgrep = yield* Ripgrep.Service
          const files = yield* ripgrep.glob({
            cwd: tmp.path,
            pattern: "**/*.ts",
            limit,
            ...(hidden === undefined ? {} : { hidden }),
          })

          expect(files.map((item) => item.path).sort()).toEqual(
            (hidden ? [".hidden.ts", ".hidden/nested.ts", "src/.hidden.ts", "src/visible.ts"] : ["src/visible.ts"]).map(
              (file) => RelativePath.make(file),
            ),
          )
        }),
      )
    }
  }

  it.live("globs files as an array", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "src")))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "src", "match.ts"), "needle\n"))

          const ripgrep = yield* Ripgrep.Service
          const result = yield* ripgrep.glob({ cwd: tmp.path, pattern: "**/*.ts", limit: 10 })
          expect(result.map((item) => item.path)).toEqual([RelativePath.make("src/match.ts")])
        }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )

  it.live("greps files with include filtering", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "src")))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "src", "match.ts"), "needle\n"))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "src", "skip.txt"), "needle\n"))

          const ripgrep = yield* Ripgrep.Service
          const result = yield* ripgrep.grep({
            cwd: tmp.path,
            pattern: "needle",
            include: "*.ts",
            limit: 10,
          })
          expect(result).toHaveLength(1)
          expect(result[0]?.entry.path).toBe(RelativePath.make("src/match.ts"))
          expect(result[0]?.submatches[0]?.text).toBe("needle")
        }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )

  it.live("keeps ignored files out of catch-all find results", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "node_modules", "pkg"), { recursive: true }))
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "src")))
          yield* Effect.promise(() => Bun.$`git init -q ${tmp.path}`)
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, ".gitignore"), "node_modules/\n"))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "node_modules", "pkg", "index.js"), "ignored\n"))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "src", "index.js"), "included\n"))

          const ripgrep = yield* Ripgrep.Service
          const files = yield* ripgrep.find({ cwd: tmp.path, pattern: "*", limit: 10 })
          expect(files.map((item) => item.path)).toContain(RelativePath.make("src/index.js"))
          expect(files.map((item) => item.path)).not.toContain(RelativePath.make("node_modules/pkg/index.js"))
        }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )

  it.live("never includes git metadata", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, ".openbots")))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, ".openbots", "config"), "needle\n"))
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, ".git")))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, ".git", "config"), "needle\n"))
          const ripgrep = yield* Ripgrep.Service

          const files = yield* ripgrep.find({ cwd: tmp.path, pattern: "**/*", limit: 10 })
          expect(files.map((item) => item.path)).toContain(RelativePath.make(".openbots/config"))
          expect(files.map((item) => item.path)).not.toContain(RelativePath.make(".git/config"))

          const observed: string[] = []
          const limited = yield* ripgrep.find({
            cwd: tmp.path,
            pattern: "**/*",
            limit: 1,
            onEntry: (entry) => Effect.sync(() => observed.push(entry.path)),
          })
          expect(observed).toEqual(limited.map((item) => item.path))

          const matches = yield* ripgrep.grep({ cwd: tmp.path, pattern: "needle", include: "config", limit: 10 })
          expect(matches.map((item) => item.entry.path)).toContain(RelativePath.make(".openbots/config"))
          expect(matches.map((item) => item.entry.path)).not.toContain(RelativePath.make(".git/config"))
        }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )

  it.live("excludes protected directory trees from catch-all find results", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.mkdir(path.join(tmp.path, "Pictures")))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "Pictures", "private.jpg"), "private\n"))
          yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "visible.txt"), "visible\n"))

          const ripgrep = yield* Ripgrep.Service
          const files = yield* ripgrep.find({
            cwd: tmp.path,
            pattern: "*",
            limit: 10,
            exclude: ["Pictures/**"],
          })

          expect(files.map((item) => item.path)).toContain(RelativePath.make("visible.txt"))
          expect(files.map((item) => item.path)).not.toContain(RelativePath.make("Pictures/private.jpg"))
        }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )

  it.live("returns a bounded preview for matches on oversized lines", () =>
    Effect.acquireUseRelease(
      Effect.promise(() => tmpdir()),
      (tmp) =>
        Effect.gen(function* () {
          yield* Effect.promise(() =>
            fs.writeFile(path.join(tmp.path, "generated.ts"), `Cloudflare${"x".repeat(70 * 1024)}\n`),
          )

          const ripgrep = yield* Ripgrep.Service
          const matches = yield* ripgrep.grep({
            cwd: tmp.path,
            pattern: "Cloudflare",
            limit: 10,
          })

          expect(matches).toHaveLength(1)
          expect(matches[0]?.entry.path).toBe(RelativePath.make("generated.ts"))
          expect(matches[0]?.text).toHaveLength(2_003)
          expect(matches[0]?.text.endsWith("...")).toBe(true)
          expect(matches[0]?.submatches).toEqual([{ text: "Cloudflare", start: 0, end: 10 }])
      }),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    ),
  )
})

describe("Ripgrep cancellation", () => {
  beforeEach(() => {
    cancelSpawns.length = 0
    cancelParks.length = 0
    spawnSignal = undefined
  })

  // A: the signal arrives while ripgrep is still reading its input.
  itCancel.live("cancels a search that is still running", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      // Sparse, so the fixture is free to create but long enough to read that rg outlives the abort.
      yield* Effect.promise(async () => {
        await fs.writeFile(path.join(tmp.path, "large.txt"), "")
        await fs.truncate(path.join(tmp.path, "large.txt"), 512 * 1024 * 1024)
      })
      const spawned = Deferred.makeUnsafe<void>()
      spawnSignal = spawned
      const controller = new AbortController()
      const reason = new Error("cancel a running search")
      const ripgrep = yield* Ripgrep.Service

      const fiber = yield* ripgrep
        .grep({ cwd: tmp.path, pattern: "needle", limit: 10, signal: controller.signal })
        .pipe(Effect.forkChild({ startImmediately: true }))
      yield* Deferred.await(spawned)
      const pid = cancelSpawns[0]!
      expect({ pid, running: isRunning(pid) }).toEqual({ pid, running: true })

      controller.abort(reason)
      const exit = yield* Fiber.await(fiber)
      expectCancelled(exit, reason)
      expectGone(pid)
    }),
  )

  // B: the signal is already aborted, so there is nothing to race.
  itCancel.live("spawns nothing for a search aborted before it starts", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 1)
      const controller = new AbortController()
      const reason = new Error("cancel before start")
      controller.abort(reason)
      const ripgrep = yield* Ripgrep.Service

      const exit = yield* Effect.exit(
        ripgrep.find({ cwd: tmp.path, pattern: "**/*.ts", limit: 10, signal: controller.signal }),
      )
      expectCancelled(exit, reason)
      expect(cancelSpawns).toEqual([])
    }),
  )

  // C: the search has handed results to the caller and is parked inside the consumer when it stops.
  itCancel.live("cancels while results are streaming to the caller", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 30)
      const observed: string[] = []
      const entered = Deferred.makeUnsafe<void>()
      const gate = Deferred.makeUnsafe<void>()
      const controller = new AbortController()
      const reason = new Error("cancel mid-stream")
      const ripgrep = yield* Ripgrep.Service

      const fiber = yield* ripgrep
        .find({
          cwd: tmp.path,
          pattern: "**/*.ts",
          limit: 100,
          signal: controller.signal,
          onEntry: (entry) =>
            Effect.gen(function* () {
              observed.push(entry.path)
              if (observed.length < 3) return
              yield* Deferred.succeed(entered, undefined)
              yield* Deferred.await(gate)
            }),
        })
        .pipe(Effect.forkChild({ startImmediately: true }))

      yield* Deferred.await(entered)
      expect(observed).toHaveLength(3)
      controller.abort(reason)
      const exit = yield* Fiber.await(fiber)
      expectCancelled(exit, reason)
      expectGone(cancelSpawns[0]!)
      yield* Deferred.succeed(gate, undefined)
    }),
  )

  // D: two searches share one service instance; only the cancelled one may be affected.
  itCancel.live("cancels one of two concurrent searches", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 30)
      const firstEntered = Deferred.makeUnsafe<void>()
      const firstGate = Deferred.makeUnsafe<void>()
      const secondEntered = Deferred.makeUnsafe<void>()
      const secondGate = Deferred.makeUnsafe<void>()
      const controller = new AbortController()
      const reason = new Error("cancel the first search")
      const ripgrep = yield* Ripgrep.Service

      const cancelled = yield* ripgrep
        .find({
          cwd: tmp.path,
          pattern: "**/*.ts",
          limit: 100,
          signal: controller.signal,
          onEntry: () =>
            Effect.gen(function* () {
              yield* Deferred.succeed(firstEntered, undefined)
              yield* Deferred.await(firstGate)
            }),
        })
        .pipe(Effect.forkChild({ startImmediately: true }))
      const survivor = yield* ripgrep
        .find({
          cwd: tmp.path,
          pattern: "**/*.ts",
          limit: 100,
          onEntry: () =>
            Effect.gen(function* () {
              yield* Deferred.succeed(secondEntered, undefined)
              yield* Deferred.await(secondGate)
            }),
        })
        .pipe(Effect.forkChild({ startImmediately: true }))

      yield* Deferred.await(firstEntered)
      yield* Deferred.await(secondEntered)
      expect(cancelSpawns).toHaveLength(2)

      controller.abort(reason)
      const exit = yield* Fiber.await(cancelled)
      expectCancelled(exit, reason)

      // The survivor was mid-stream through the same service while the other was cancelled.
      yield* Deferred.succeed(secondGate, undefined)
      const files = yield* Fiber.join(survivor)
      expect(files.map((file) => file.path).sort()).toEqual(fileNames(30))
      cancelSpawns.forEach(expectGone)
      yield* Deferred.succeed(firstGate, undefined)
    }),
  )

  // E: cancellation is repeatable on the same instance, and each attempt gets its own child.
  itCancel.live("cancels repeatedly with one service instance", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 6)
      const ripgrep = yield* Ripgrep.Service

      const cancelOnce = (label: string) =>
        Effect.gen(function* () {
          const entered = Deferred.makeUnsafe<void>()
          const gate = Deferred.makeUnsafe<void>()
          const controller = new AbortController()
          const reason = new Error(label)
          const before = cancelSpawns.length
          const fiber = yield* ripgrep
            .find({
              cwd: tmp.path,
              pattern: "**/*.ts",
              limit: 100,
              signal: controller.signal,
              onEntry: () =>
                Effect.gen(function* () {
                  yield* Deferred.succeed(entered, undefined)
                  yield* Deferred.await(gate)
                }),
            })
            .pipe(Effect.forkChild({ startImmediately: true }))

          yield* Deferred.await(entered)
          controller.abort(reason)
          const exit = yield* Fiber.await(fiber)
          expectCancelled(exit, reason)
          const pids = cancelSpawns.slice(before)
          expect(pids).toHaveLength(1)
          expectGone(pids[0]!)
          yield* Deferred.succeed(gate, undefined)
        })

      yield* cancelOnce("first cancel")
      yield* cancelOnce("second cancel")
      yield* cancelOnce("third cancel")
      expect(new Set(cancelSpawns).size).toBe(3)
    }),
  )

  // F: a cancellation leaves the adapter usable for the next search.
  itCancel.live("completes a fresh search after a cancellation", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 10)
      const entered = Deferred.makeUnsafe<void>()
      const gate = Deferred.makeUnsafe<void>()
      const controller = new AbortController()
      const ripgrep = yield* Ripgrep.Service
      const fiber = yield* ripgrep
        .find({
          cwd: tmp.path,
          pattern: "**/*.ts",
          limit: 100,
          signal: controller.signal,
          onEntry: () =>
            Effect.gen(function* () {
              yield* Deferred.succeed(entered, undefined)
              yield* Deferred.await(gate)
            }),
        })
        .pipe(Effect.forkChild({ startImmediately: true }))

      yield* Deferred.await(entered)
      controller.abort(new Error("cancel before the retry"))
      yield* Fiber.await(fiber)
      yield* Deferred.succeed(gate, undefined)

      const files = yield* ripgrep.find({ cwd: tmp.path, pattern: "**/*.ts", limit: 100 })
      expect(files.map((file) => file.path).sort()).toEqual(fileNames(10))
      cancelSpawns.forEach(expectGone)
    }),
  )

  // G: a child acquired during startup, and one stopped by the result limit, both get released.
  itCancel.live("releases children acquired during startup and cut short by the limit", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 30)
      const ripgrep = yield* Ripgrep.Service

      const parked = Deferred.makeUnsafe<void>()
      const release = Deferred.makeUnsafe<void>()
      cancelParks.push({ parked, release })
      const controller = new AbortController()
      const reason = new Error("cancel during startup")
      const fiber = yield* ripgrep
        .find({ cwd: tmp.path, pattern: "**/*.ts", limit: 100, signal: controller.signal })
        .pipe(Effect.forkChild({ startImmediately: true }))

      // The child exists, but the search never receives its handle.
      yield* Deferred.await(parked)
      const parkedPid = cancelSpawns.at(-1)!
      controller.abort(reason)
      const exit = yield* Fiber.await(fiber)
      expectCancelled(exit, reason)
      expectGone(parkedPid)
      yield* Deferred.succeed(release, undefined)

      // An early return at the limit closes the scope the same way.
      const before = cancelSpawns.length
      const limited = yield* ripgrep.find({ cwd: tmp.path, pattern: "**/*.ts", limit: 1 })
      expect(limited).toHaveLength(1)
      const limitedPids = cancelSpawns.slice(before)
      expect(limitedPids).toHaveLength(1)
      limitedPids.forEach(expectGone)
    }),
  )

  // H: cancellation is not on the normal path.
  itCancel.live("completes normal searches and reaps their children", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 12)
      const ripgrep = yield* Ripgrep.Service

      const files = yield* ripgrep.find({ cwd: tmp.path, pattern: "**/*.ts", limit: 100 })
      expect(files.map((file) => file.path).sort()).toEqual(fileNames(12))
      const matches = yield* ripgrep.grep({ cwd: tmp.path, pattern: "needle", limit: 100 })
      expect(matches).toHaveLength(12)
      expect(cancelSpawns).toHaveLength(2)
      cancelSpawns.forEach(expectGone)
    }),
  )

  // I: an interrupted search must not leave a rejection behind for the process to report.
  itCancel.live("leaves no unhandled rejection after a cancellation", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* writeFiles(tmp.path, 6)
      const rejections: unknown[] = []
      const onRejection = (reason: unknown) => rejections.push(reason)
      process.on("unhandledRejection", onRejection)

      yield* Effect.gen(function* () {
        const entered = Deferred.makeUnsafe<void>()
        const gate = Deferred.makeUnsafe<void>()
        const controller = new AbortController()
        const ripgrep = yield* Ripgrep.Service
        const fiber = yield* ripgrep
          .find({
            cwd: tmp.path,
            pattern: "**/*.ts",
            limit: 100,
            signal: controller.signal,
            onEntry: () =>
              Effect.gen(function* () {
                yield* Deferred.succeed(entered, undefined)
                yield* Deferred.await(gate)
              }),
          })
          .pipe(Effect.forkChild({ startImmediately: true }))

        yield* Deferred.await(entered)
        controller.abort(new Error("cancel and observe"))
        yield* Fiber.await(fiber)
        yield* Deferred.succeed(gate, undefined)
        // Rejections are reported asynchronously, so give the runtime a turn before asserting.
        yield* Effect.sleep(50)
      }).pipe(Effect.ensuring(Effect.sync(() => process.off("unhandledRejection", onRejection))))

      expect(rejections).toEqual([])
    }),
  )
})
