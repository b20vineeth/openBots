import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect, type Scope } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import type { ChildProcessHandle } from "effect/process/ChildProcessSpawner"
import { CrossSpawnSpawner } from "@openbots/util/cross-spawn-spawner"
import { LayerNode } from "@openbots/util/effect/layer-node"

/**
 * Termination policy is a property of the spawner, not of `detached`. These tests start real Bun
 * processes so a tree or a leaf is observable on both Windows and POSIX, and they only ever kill
 * processes they created themselves. Every spawn happens inside the same scope as its stop, because
 * the handle's scope owns the process.
 */
const layer = LayerNode.compile(CrossSpawnSpawner.node)

const run = <A, E>(effect: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope>) =>
  Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(layer)))

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(check: () => boolean, label: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (check()) return
    await sleep(50)
  }
  throw new Error(`timed out waiting for ${label}`)
}

async function readPid(file: string) {
  await waitFor(() => fs.existsSync(file) && fs.readFileSync(file, "utf8").trim().length > 0, file)
  const pid = Number(fs.readFileSync(file, "utf8"))
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`invalid pid in ${file}: ${pid}`)
  return pid
}

const spawnLeaf = (options: ChildProcess.CommandOptions = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
        ...options,
      }),
    )
    return { handle, pid: Number(handle.pid) }
  })

const stop = (handle: ChildProcessHandle) =>
  handle.kill({ killSignal: "SIGTERM", forceKillAfter: "2 seconds" })

/** Writes a parent and child script that each spawn one further process and report its pid. */
function treeFixture(root: string) {
  const childPid = path.join(root, "child.pid")
  const grandchildPid = path.join(root, "grandchild.pid")
  const child = path.join(root, "child.js")
  const parent = path.join(root, "parent.js")
  fs.writeFileSync(
    child,
    `
      const grandchild = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
        stdio: ["ignore", "ignore", "ignore"],
      })
      await Bun.write(process.argv[2], String(grandchild.pid))
      setInterval(() => {}, 1000)
    `,
  )
  fs.writeFileSync(
    parent,
    `
      const spawned = Bun.spawn([process.execPath, process.argv[2], process.argv[4]], {
        stdio: ["ignore", "ignore", "ignore"],
      })
      await Bun.write(process.argv[3], String(spawned.pid))
      setInterval(() => {}, 1000)
    `,
  )
  return { parent, child, childPid, grandchildPid }
}

const spawnTree = (fixture: ReturnType<typeof treeFixture>, options: ChildProcess.CommandOptions = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(
        process.execPath,
        [fixture.parent, fixture.child, fixture.childPid, fixture.grandchildPid],
        { stdin: "ignore", stdout: "ignore", stderr: "ignore", ...options },
      ),
    )
    return { handle, pid: Number(handle.pid) }
  })

describe("cross-spawn-spawner termination policy", () => {
  test("direct terminates a verified leaf process", async () => {
    const pid = await run(
      Effect.gen(function* () {
        const { handle, pid } = yield* spawnLeaf({ termination: "direct" })
        expect(isRunning(pid)).toBe(true)
        yield* stop(handle)
        yield* Effect.promise(() => waitFor(() => !isRunning(pid), `leaf ${pid} to exit`))
        return pid
      }),
    )
    expect(isRunning(pid)).toBe(false)
  })

  test("tree terminates a child and grandchild", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-spawn-tree-"))
    try {
      const fixture = treeFixture(root)
      await run(
        Effect.gen(function* () {
          const { handle, pid } = yield* spawnTree(fixture)
          const childPid = yield* Effect.promise(() => readPid(fixture.childPid))
          const grandchildPid = yield* Effect.promise(() => readPid(fixture.grandchildPid))
          expect([pid, childPid, grandchildPid].every(isRunning)).toBe(true)

          yield* stop(handle)
          yield* Effect.promise(() =>
            waitFor(
              () => [pid, childPid, grandchildPid].every((candidate) => !isRunning(candidate)),
              "the process tree to exit",
            ),
          )
        }),
      )
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  test("tree terminates the tree even when detachment is disabled", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-spawn-detached-"))
    let descendants: number[] = []
    try {
      const fixture = treeFixture(root)
      await run(
        Effect.gen(function* () {
          const { handle, pid } = yield* spawnTree(fixture, { detached: false })
          const childPid = yield* Effect.promise(() => readPid(fixture.childPid))
          const grandchildPid = yield* Effect.promise(() => readPid(fixture.grandchildPid))
          descendants = [childPid, grandchildPid]

          yield* stop(handle)
          yield* Effect.promise(() => waitFor(() => !isRunning(pid), `root ${pid} to exit`))

          // Windows `taskkill /T` walks parent ids and does not need a process group. POSIX has no
          // group to signal without detachment, so tree cleanup deliberately degrades to the child.
          if (process.platform === "win32") {
            yield* Effect.promise(() =>
              waitFor(
                () => [childPid, grandchildPid].every((candidate) => !isRunning(candidate)),
                "the detached tree to exit",
              ),
            )
            descendants = []
          }
        }),
      )
    } finally {
      for (const pid of descendants) {
        try {
          process.kill(pid, "SIGKILL")
        } catch {
          // Already gone.
        }
      }
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  test("killing one process leaves unrelated processes running", async () => {
    await run(
      Effect.gen(function* () {
        const first = yield* spawnLeaf({ termination: "direct" })
        const second = yield* spawnLeaf({ termination: "direct" })
        yield* Effect.addFinalizer(() => Effect.ignore(first.handle.kill({ killSignal: "SIGKILL" })))

        yield* stop(first.handle)
        yield* Effect.promise(() => waitFor(() => !isRunning(first.pid), `leaf ${first.pid} to exit`))
        expect(isRunning(second.pid)).toBe(true)

        yield* stop(second.handle)
        yield* Effect.promise(() => waitFor(() => !isRunning(second.pid), `leaf ${second.pid} to exit`))
      }),
    )
  })

  test("repeated stops do not leak processes", async () => {
    await run(
      Effect.gen(function* () {
        for (let round = 0; round < 3; round++) {
          const { handle, pid } = yield* spawnLeaf({ termination: "direct" })
          yield* stop(handle)
          yield* Effect.promise(() => waitFor(() => !isRunning(pid), `round ${round} leaf ${pid} to exit`))
        }
      }),
    )
  })
})
