import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { decodeConsoleOutput } from "@openbots/core/shell/output-encoding"
import { SandboxShell } from "@openbots/core/shell/sandbox"

const launcher = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const cmd = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe")

/** Runs one command the way the sandbox runs it and returns the bytes the child wrote. */
const capture = async (command: string) => {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-encoding-"))
  const executionID = `encoding-${Math.random().toString(36).slice(2, 10)}`
  const output = path.join(root, `${executionID}.bin`)
  const start = SandboxShell.start({
    launcherPath: launcher,
    request: {
      protocolVersion: 2,
      projectId: "openbots-encoding-test",
      executionId: executionID,
      executable: cmd,
      arguments: ["/c", command],
      workingDirectory: root,
      tempDirectory: root,
      filesystemRoots: [{ path: root, mode: "read-write" }],
      timeoutMs: 20_000,
      outputRoot: root,
      outputFile: output,
    },
    cancelFile: path.join(root, "cancel.flag"),
    executionId: executionID,
    watchdogMs: 60_000,
  })
  const outcome = await start.exited
  const text = await readFile(output).then(
    (buffer) => buffer,
    () => Buffer.alloc(0),
  )
  await rm(root, { recursive: true, force: true })
  return { outcome, bytes: text, text: decodeConsoleOutput(text) }
}

describe.skipIf(process.platform !== "win32")("sandboxed command output encoding", () => {
  test(
    "decodes accented European output from cmd exactly",
    async () => {
      const { outcome, bytes, text } = await capture("echo äöüß ÉÇ éèêë Çç")

      expect(outcome).toEqual({ status: "exited", exit: 0 })
      // The child wrote the OEM code page, not UTF-8: ä is 0x84, never the 0xC3 0xA4 pair.
      expect(bytes.includes(0x84)).toBe(true)
      expect(bytes.includes(0xc3)).toBe(false)
      // Characters outside the code page are not restored: the child replaced them with a best fit.
      expect(text).toBe("äöüß ÉÇ éèêë Çç\r\n")
    },
    120_000,
  )

  test(
    "decodes stderr with the same encoding as stdout",
    async () => {
      const { outcome, text } = await capture("1>&2 echo äöüß")

      expect(outcome).toEqual({ status: "exited", exit: 0 })
      expect(text).toBe("äöüß\r\n")
    },
    120_000,
  )

  test(
    "keeps ASCII output byte for byte",
    async () => {
      const { text } = await capture("echo plain ascii")

      expect(text).toBe("plain ascii\r\n")
    },
    120_000,
  )

  test(
    "keeps UTF-8 output that a native tool writes",
    async () => {
      // A child that writes UTF-8 must not be re-decoded as the OEM code page.
      const root = await mkdtemp(path.join(tmpdir(), "openbots-encoding-utf8-"))
      try {
        const executionID = `encoding-utf8-${Math.random().toString(36).slice(2, 10)}`
        const output = path.join(root, `${executionID}.bin`)
        const script = path.join(root, "emit.js")
        await Bun.write(script, 'process.stdout.write("\u4e16\u754c \u041f\u0440\u0438\u0432\u0435\u0442")\n')
        const start = SandboxShell.start({
          launcherPath: launcher,
          request: {
            protocolVersion: 2,
            projectId: "openbots-encoding-test",
            executionId: executionID,
            executable: process.execPath,
            arguments: [script],
            workingDirectory: root,
            tempDirectory: root,
            filesystemRoots: [{ path: root, mode: "read-write" }],
            timeoutMs: 20_000,
            outputRoot: root,
            outputFile: output,
          },
          cancelFile: path.join(root, "cancel.flag"),
          executionId: executionID,
          watchdogMs: 60_000,
        })
        const outcome = await start.exited
        const text = decodeConsoleOutput(await readFile(output))

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(text).toBe("世界 Привет")
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
