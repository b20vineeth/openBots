import { describe, expect, test } from "bun:test"
import { Shell } from "@openbots/schema/shell"
import { ShellResult } from "../src/shell/result.js"

const base = {
  id: Shell.ID.create(),
  status: "exited" as const,
  command: "javac Hello.java",
  cwd: "C:\\work",
  shell: "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.EXE",
  file: "C:\\work\\.openbots-shell",
  metadata: { sessionID: "ses_result", background: true },
  time: { started: 1, completed: 2 },
}

const sandbox = (failure?: string) => ({
  driver: "windows-appcontainer",
  protocolVersion: 2,
  ...(failure === undefined ? {} : { failure }),
})

describe("shell result notification", () => {
  test("reports a launcher start failure as an error instead of a completion", () => {
    const result = ShellResult.userNotification({
      info: {
        ...base,
        metadata: { ...base.metadata, sandbox: sandbox("GRANT_FAILED: the sandbox could not start javac.") },
      },
      capture: undefined,
    })
    expect(result.metadata).toMatchObject({ source: "shell", state: "error" })
    expect(result.text).toContain("failed to start")
    expect(result.text).toContain("GRANT_FAILED")
    expect(result.text).toContain("javac Hello.java")
  })

  test("keeps the completion notice for a command that ran", () => {
    const result = ShellResult.userNotification({
      info: { ...base, exit: 0, metadata: { ...base.metadata, sandbox: sandbox() } },
      capture: { output: "compiled", truncated: false },
    })
    expect(result.metadata).toMatchObject({ source: "shell", state: "completed", exit: 0 })
    expect(result.text).not.toContain("failed to start")
  })

  test("ignores a sandbox record that carries no failure reason", () => {
    const result = ShellResult.userNotification({
      info: { ...base, exit: 1, metadata: { ...base.metadata, sandbox: sandbox() } },
      capture: undefined,
    })
    expect(result.metadata).toMatchObject({ state: "completed" })
    expect(ShellResult.sandboxFailure({ sandbox: sandbox() })).toBeUndefined()
    expect(ShellResult.sandboxFailure({ sandbox: sandbox("launcher_timeout") })).toBe("launcher_timeout")
    expect(ShellResult.sandboxFailure({ sandbox: "not a record" })).toBeUndefined()
  })
})
