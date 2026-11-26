import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WindowsSandboxDriver } from "../src/filesystem/windows-driver.js"
import { SandboxStream } from "../src/process/sandbox-stream.js"

/**
 * Operating-system evidence for the streaming driver.
 *
 * Every case here starts a real child inside the AppContainer through the verified launcher and
 * talks to it over the relay. That is the difference between this file and
 * `test/sandbox-channel.test.ts`, which drives a synthetic session: only these cases can show that
 * Windows, not application code, enforces the boundary.
 *
 * The suite reports itself as skipped when the launcher is not verified on this host, because a
 * launcher whose manifest, hash or self-test did not pass is not evidence of anything.
 */

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const verification =
  process.platform === "win32" && existsSync(launcher)
    ? await WindowsSandboxDriver.verify({ launcherPath: launcher })
    : undefined
const confined = verification?.enforced === true && verification.streaming.ok === true

/**
 * Removes a scratch tree once the launcher's teardown has released it. Windows keeps a directory
 * busy while a terminating descendant still holds a handle, and a session reports its exit just
 * before the tree is fully gone; retrying is what makes that ordering invisible instead of flaky.
 */
const removeTree = async (path: string) => {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (!existsSync(path)) return
    try {
      await rm(path, { recursive: true, force: true })
      return
    } catch {
      await Bun.sleep(100)
    }
  }
}

const eventually = async (predicate: () => boolean, timeoutMs = 15_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await Bun.sleep(25)
  }
  return predicate()
}

async function start(options: { timeoutMs?: number; maxOutputBytes?: number } = {}) {
  const root = await mkdtemp(join(tmpdir(), "openbots-stream-"))
  const project = join(root, "project")
  const temp = join(root, "temp")
  await mkdir(project)
  await mkdir(temp)
  const session = SandboxStream.open({
    launcherPath: launcher,
    startupTimeoutMs: 30_000,
    ...(options.maxOutputBytes === undefined ? {} : { maxOutputBytes: options.maxOutputBytes }),
    request: {
      executionId: `stream_${Math.random().toString(36).slice(2, 10)}`,
      projectId: "stream_test",
      executable: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"),
      arguments: ["/d", "/q"],
      workingDirectory: project,
      tempDirectory: temp,
      filesystemRoots: [{ path: project, mode: "read-write" }],
      timeoutMs: options.timeoutMs ?? 30_000,
      budget: { maxProcesses: 8 },
    },
  })
  const chunks: { readonly channel: "stdout" | "stderr"; readonly text: string }[] = []
  session.subscribe((channel, data) => chunks.push({ channel, text: Buffer.from(data).toString("utf8") }))
  return {
    session,
    output: (channel?: "stdout" | "stderr") =>
      chunks
        .filter((chunk) => channel === undefined || chunk.channel === channel)
        .map((chunk) => chunk.text)
        .join(""),
    cleanup: async () => {
      await session.stop()
      await removeTree(root)
    },
  }
}

describe.skipIf(!confined)("windows confined streaming process", () => {
  test("verification reports streaming only after hosting a real worker", () => {
    expect(verification?.enforced).toBe(true)
    if (!verification?.enforced) return
    expect(verification.protocolVersion).toBe(2)
    expect(verification.streaming).toEqual({ ok: true })
    expect(verification.capabilities.streaming).toBe(true)
  })

  test(
    "starts a confined long-running worker and round-trips its stdin and stdout",
    async () => {
      const run = await start()
      try {
        await run.session.ready
        run.session.write(Buffer.from("echo STREAM_MARKER\r\n"))
        expect(await eventually(() => run.output("stdout").includes("STREAM_MARKER"))).toBe(true)
        run.session.end()
        const exit = await run.session.exited
        expect(exit.status).toBe("ok")
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "reports the worker's own exit status",
    async () => {
      const run = await start()
      try {
        await run.session.ready
        run.session.write(Buffer.from("exit 7\r\n"))
        const exit = await run.session.exited
        expect(exit).toMatchObject({ status: "ok", exitCode: 7 })
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "keeps the worker's two output channels apart",
    async () => {
      const run = await start()
      try {
        await run.session.ready
        run.session.write(Buffer.from("echo OUT_MARKER\r\n"))
        run.session.write(Buffer.from("echo ERR_MARKER 1>&2\r\n"))
        expect(await eventually(() => run.output("stderr").includes("ERR_MARKER"))).toBe(true)
        expect(run.output("stdout")).toContain("OUT_MARKER")
        expect(run.output("stdout")).not.toContain("ERR_MARKER")
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "enforces the execution deadline and terminates the job",
    async () => {
      const run = await start({ timeoutMs: 1_500 })
      try {
        await run.session.ready
        // A busy loop the worker cannot finish inside the deadline.
        run.session.write(Buffer.from("for /l %i in (1,1,100000000) do @rem\r\n"))
        const exit = await run.session.exited
        expect(exit.status).toBe("timeout")
        expect(exit.exitCode).toBe(124)
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "cancels the worker and leaves no live descendant",
    async () => {
      const run = await start()
      try {
        await run.session.ready
        // A synchronous grandchild: the job object holds two processes until the session ends.
        run.session.write(Buffer.from('cmd /c "for /l %i in (1,1,100000000) do @rem"\r\n'))
        await Bun.sleep(750)
        run.session.cancel("TEST_CANCEL")
        const exit = await run.session.exited
        expect(exit.status).toBe("cancelled")
        expect(exit.totalProcesses ?? 0).toBeGreaterThanOrEqual(2)
        // The job was closed with the tree terminated, so nothing survived the session.
        expect(exit.activeProcesses).toBe(0)
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "stops a worker that produces more output than the session allows",
    async () => {
      const run = await start({ maxOutputBytes: 32 * 1024 })
      try {
        await run.session.ready
        run.session.write(Buffer.from("for /l %i in (1,1,200000) do @echo xxxxxxxxxxxxxxxxxxxx\r\n"))
        const exit = await run.session.exited
        expect(exit.status).toBe("overflow")
        expect(run.session.outputBytes()).toBeGreaterThan(32 * 1024)
      } finally {
        await run.cleanup()
      }
    },
    120_000,
  )

  test(
    "denies a read outside the granted project from the confined worker",
    async () => {
      const outside = await mkdtemp(join(tmpdir(), "openbots-stream-outside-"))
      const run = await start()
      try {
        await writeFile(join(outside, "secret.txt"), "PROTECTED_MARKER")
        await run.session.ready
        run.session.write(Buffer.from(`type ${join(outside, "secret.txt")}\r\n`))
        // Give the worker a moment to report the denial, then close it.
        expect(await eventually(() => /\bdenied\b/i.test(run.output()), 10_000)).toBe(true)
        // The content never crossed the boundary, which is the property that matters.
        expect(run.output()).not.toContain("PROTECTED_MARKER")
        run.session.write(Buffer.from("exit 0\r\n"))
        await run.session.exited
      } finally {
        await run.cleanup()
        await removeTree(outside)
      }
    },
    120_000,
  )
})

describe.skipIf(process.platform !== "win32")("sandbox streaming failure reporting", () => {
  test("fails a session whose launcher does not exist", async () => {
    const session = SandboxStream.open({
      launcherPath: join(tmpdir(), "absent-openbots-sandbox.exe"),
      startupTimeoutMs: 5_000,
      request: {},
    })
    expect((await session.exited).status).toBe("failed")
  })
})
