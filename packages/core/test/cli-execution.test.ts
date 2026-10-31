import { afterAll, describe, expect } from "bun:test"
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect, Exit, Fiber } from "effect"
import { ChildProcess } from "effect/process"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { AppProcess } from "@openbots/util/process"
import { environment } from "../src/cli-environment"
import { testEffect } from "./lib/effect"

// Every test spawns a real child process, so all of them use the live clock.
const it = testEffect(LayerNode.compile(AppProcess.node))

const NODE = process.execPath
const scratch = mkdtempSync(path.join(tmpdir(), "openbots-cli-exec-"))
const cwd = realpathSync(scratch)

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

// Dummy credentials only: these tests must never depend on a real key in the environment.
const PATH = process.env.PATH ?? ""
const host: NodeJS.ProcessEnv = {
  PATH,
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  SystemRoot: process.env.SystemRoot,
  APPDATA: process.env.APPDATA,
  OPENAI_API_KEY: "sk-test-openai-not-a-real-key",
  ANTHROPIC_API_KEY: "sk-ant-test-not-a-real-key",
  GITHUB_TOKEN: "ghp_testnotarealtoken00000000",
}

const printEnv = (env: Record<string, string>) =>
  ChildProcess.make(NODE, ["-e", "process.stdout.write(JSON.stringify(process.env))"], { env, cwd })

const waitForFile = (file: string) =>
  Effect.promise(async () => {
    for (let attempt = 0; attempt < 600; attempt++) {
      try {
        const contents = readFileSync(file, "utf8")
        if (contents) return contents
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`timed out waiting for ${file}`)
  })

const waitForExit = (pid: number) =>
  Effect.promise(async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        process.kill(pid, 0)
      } catch {
        return true
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return false
  })

describe("CLI child environment", () => {
  it.live(
    "a child sees no provider credential it was not granted",
    Effect.gen(function* () {
      const svc = yield* AppProcess.Service
      const result = yield* svc.run(printEnv(environment({ platform: process.platform, host })))
      const seen = JSON.parse(result.stdout.toString("utf8")) as Record<string, string>

      expect(seen.OPENAI_API_KEY).toBeUndefined()
      expect(seen.ANTHROPIC_API_KEY).toBeUndefined()
      expect(seen.GITHUB_TOKEN).toBeUndefined()
      expect(seen.PATH).toBe(PATH)
    }),
  )

  it.live(
    "a granted credential reaches the child while the others stay out",
    Effect.gen(function* () {
      const svc = yield* AppProcess.Service
      const result = yield* svc.run(
        printEnv(environment({ platform: process.platform, host, credentials: ["ANTHROPIC_API_KEY"] })),
      )
      const seen = JSON.parse(result.stdout.toString("utf8")) as Record<string, string>

      expect(seen.ANTHROPIC_API_KEY).toBe("sk-ant-test-not-a-real-key")
      expect(seen.OPENAI_API_KEY).toBeUndefined()
      expect(seen.GITHUB_TOKEN).toBeUndefined()
    }),
  )

  it.live(
    "a child starts in the working directory it was given",
    Effect.gen(function* () {
      const svc = yield* AppProcess.Service
      const env = environment({ platform: process.platform, host })
      const result = yield* svc.run(
        ChildProcess.make(NODE, ["-e", "process.stdout.write(process.cwd())"], { env, cwd }),
      )

      expect(realpathSync(result.stdout.toString("utf8").trim())).toBe(cwd)
    }),
  )
})

describe("CLI child termination", () => {
  const waiting = (pidFile: string) =>
    `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));setInterval(() => {}, 60000)`

  it.live(
    "a timed out run terminates its child instead of leaving it running",
    Effect.gen(function* () {
      const svc = yield* AppProcess.Service
      const pidFile = path.join(scratch, "timeout.pid")
      const env = environment({ platform: process.platform, host })
      const exit = yield* svc
        .run(ChildProcess.make(NODE, ["-e", waiting(pidFile)], { env, cwd }), { timeout: "1 second" })
        .pipe(Effect.exit)

      expect(Exit.isFailure(exit)).toBe(true)
      const pid = Number(yield* waitForFile(pidFile))
      expect(yield* waitForExit(pid)).toBe(true)
    }),
  )

  it.live(
    "cancelling an attempt kills the child and leaves no orphan",
    Effect.gen(function* () {
      const svc = yield* AppProcess.Service
      const pidFile = path.join(scratch, "cancel.pid")
      const env = environment({ platform: process.platform, host })
      const pid = yield* Effect.scoped(
        Effect.gen(function* () {
          const fiber = yield* svc
            .run(ChildProcess.make(NODE, ["-e", waiting(pidFile)], { env, cwd }))
            .pipe(Effect.forkScoped)
          const pid = Number(yield* waitForFile(pidFile))
          // Cancelling a login attempt closes its scope, which is what this interrupts.
          yield* Fiber.interrupt(fiber)
          return pid
        }),
      )

      expect(yield* waitForExit(pid)).toBe(true)
    }),
  )
})
