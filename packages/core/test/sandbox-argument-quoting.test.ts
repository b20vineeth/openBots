import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SandboxShell } from "@openbots/core/shell/sandbox"

const launcher = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const cmd = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe")
const findstr = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "findstr.exe")

/**
 * The launcher passes a command interpreter's arguments through verbatim, because the interpreter
 * parses its own command string, and quotes everything else the way the C runtime expects. These
 * cases prove that an authorized literal argument cannot become a different command: every path
 * stays quoted, stays inside the grant, and produces file effects only where the request allowed.
 */
const run = async (input: {
  readonly arguments: readonly string[]
  readonly executable?: string
  readonly root: string
  readonly timeoutMs?: number
}) => {
  const executionID = `quoting-${Math.random().toString(36).slice(2, 10)}`
  const output = path.join(input.root, `${executionID}.out`)
  const start = SandboxShell.start({
    launcherPath: launcher,
    request: {
      protocolVersion: 2,
      projectId: "openbots-quoting-test",
      executionId: executionID,
      executable: input.executable ?? cmd,
      arguments: input.arguments,
      workingDirectory: input.root,
      tempDirectory: input.root,
      filesystemRoots: [{ path: input.root, mode: "read-write" }],
      timeoutMs: input.timeoutMs ?? 20_000,
      outputRoot: input.root,
      outputFile: output,
    },
    cancelFile: path.join(input.root, "cancel.flag"),
    executionId: executionID,
    watchdogMs: 60_000,
  })
  const outcome = await start.exited
  const text = await readFile(output, "utf8").catch(() => "")
  return { outcome, text }
}

describe.skipIf(process.platform !== "win32")("launcher argument quoting", () => {
  test(
    "keeps a metacharacter in an authorized file name literal",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-quote-amp-"))
      try {
        // `&` would start a second command if the quoted path were ever re-split.
        const name = path.join(root, "a&b.txt")
        await Bun.write(name, "SAFE_LITERAL")
        const { outcome, text } = await run({ root, arguments: ["/c", `type "${name}"`] })

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(text).toContain("SAFE_LITERAL")
        // The text after `&` is part of the file name, not a command that ran.
        expect(existsSync(path.join(root, "b.txt"))).toBe(false)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "keeps a directory whose name ends in a space addressable",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-quote-space-"))
      try {
        const directory = path.join(root, "trailing space ")
        await mkdir(directory, { recursive: true })
        await Bun.write(path.join(directory, "file.txt"), "SPACED_TRAILING")
        const { outcome, text } = await run({
          root,
          arguments: ["/c", `type "${path.join(directory, "file.txt")}"`],
        })

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(text).toContain("SPACED_TRAILING")
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "passes a quoted argument with embedded quotes through a shell",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-quote-embedded-"))
      try {
        // cmd doubles an embedded quote rather than escaping it; the argument must arrive unchanged
        // for that rule to apply at all.
        const { outcome, text } = await run({ root, arguments: ["/c", 'echo "say ""hi"""'] })

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(text).toContain("say")
        expect(text).toContain("hi")
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "passes a spaced argument to a program that is not a shell",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-quote-argv-"))
      try {
        await Bun.write(path.join(root, "needle.txt"), "needle one\nother line\n")
        // One argv element that contains a space: only correct CRT quoting keeps it whole.
        const { outcome, text } = await run({
          root,
          executable: findstr,
          arguments: ["/C:needle one", path.join(root, "needle.txt")],
        })

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(text).toContain("needle one")
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "keeps a trailing backslash before a closing quote intact",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-quote-backslash-"))
      try {
        const target = path.join(root, "spaced dir") + path.sep
        // The backslash sits right before the closing quote, where a naive quoter turns the quote
        // into data and the directory argument is lost.
        const { outcome } = await run({ root, arguments: ["/c", `mkdir "${target}"`] })

        expect(outcome).toEqual({ status: "exited", exit: 0 })
        expect(existsSync(path.join(root, "spaced dir"))).toBe(true)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
