import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  chatArguments,
  connectionStatus,
  executableDirectories,
  executionPolicy,
  parseVersion,
  providers,
  redact,
  resolveCommand,
  resolveExecutable,
  safeUrl,
} from "../src/cli"

const scratch = mkdtempSync(path.join(tmpdir(), "openbots cli "))

const executable = (name: string) => {
  const file = path.join(scratch, name)
  writeFileSync(file, "#!/bin/sh\nexit 0\n")
  chmodSync(file, 0o755)
  return file
}

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe("parseVersion", () => {
  test.each([
    ["claude 2.1.3 (Claude Code)", "2.1.3"],
    ["codex-cli 0.9.0-beta.1", "0.9.0"],
    ["2.0", "2.0"],
    ["no version here", undefined],
  ])("parses %p as %p", (output, expected) => {
    expect(parseVersion(output)).toBe(expected)
  })
})

describe("connectionStatus", () => {
  test("an installed executable is never a connection on its own", () => {
    expect(connectionStatus({ installed: true })).toBe("unverified")
    expect(connectionStatus({ installed: true, auth: { status: "unknown" } })).toBe("unverified")
  })

  test("reports the distinct failure states", () => {
    expect(connectionStatus({ installed: false })).toBe("not_installed")
    expect(connectionStatus({ installed: true, probeFailed: true })).toBe("error")
    expect(connectionStatus({ installed: true, auth: { status: "unknown", unsupported: true } })).toBe(
      "unsupported_version",
    )
    expect(connectionStatus({ installed: true, auth: { status: "unauthenticated", expired: true } })).toBe("expired")
    expect(connectionStatus({ installed: true, auth: { status: "unauthenticated" } })).toBe("not_authenticated")
    expect(connectionStatus({ installed: true, auth: { status: "authenticated" } })).toBe("connected")
  })
})

describe("redact", () => {
  test("removes credentials, tokens, and terminal escapes from renderable text", () => {
    const output = [
      "\u001b[32mstarting\u001b[0m",
      "key sk-abcdefghijklmnopqrstuvwx",
      "github ghp_abcdefghijklmnopqrstuvwxyz012345",
      "token=super-secret-value",
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12",
    ].join("\n")
    const value = redact(output)

    expect(value).toContain("starting")
    for (const secret of ["sk-abcdefghijklmnopqrstuvwx", "ghp_abcdefghijklmnopqrstuvwxyz012345", "super-secret-value", "eyJhbGciOiJIUzI1NiJ9"]) {
      expect(value).not.toContain(secret)
    }
    expect(value).not.toContain("\u001b")
  })
})

describe("resolveExecutable", () => {
  test("only resolves bare names from PATH", () => {
    expect(resolveExecutable("../bin/sh", { PATH: process.env.PATH })).toBeUndefined()
    expect(resolveExecutable("definitely-not-an-openbots-cli", { PATH: process.env.PATH })).toBeUndefined()
    expect(resolveExecutable("codex", { PATH: "" }, "linux")).toBeUndefined()
  })

  test("resolves a Windows .cmd wrapper through PATHEXT without becoming a shell string", () => {
    const wrapper = path.join(scratch, "my-agent.cmd")
    writeFileSync(wrapper, "@echo off\r\n")

    expect(resolveExecutable("my-agent", { PATH: scratch, PATHEXT: ".COM;.EXE;.BAT;.CMD" }, "win32")).toBe(wrapper)
    // A name carrying shell metacharacters is not a bare command, and is never resolved as one.
    expect(resolveExecutable("my-agent.cmd && calc", { PATH: scratch, PATHEXT: ".CMD" }, "win32")).toBeUndefined()
    expect(
      resolveCommand({ command: "my-agent.cmd && calc", configured: true, env: { PATH: scratch } }).ok,
    ).toBe(false)
  })

  test("prefers a native executable over a Windows PowerShell shim", () => {
    const shim = path.join(scratch, "shim-agent.ps1")
    const native = path.join(scratch, "shim-agent.exe")
    writeFileSync(shim, "# requires PowerShell\n")
    writeFileSync(native, "")

    // PATHEXT can list a script shim ahead of the real program. A spawned executable takes an
    // argument list and cannot be a script, so resolution keeps looking instead of returning it.
    expect(resolveExecutable("shim-agent", { PATH: scratch, PATHEXT: ".PS1;.EXE" }, "win32")).toBe(native)
  })

  test("does not append Windows extensions on POSIX", () => {
    const wrapper = path.join(scratch, "posix-agent.cmd")
    writeFileSync(wrapper, "#!/bin/sh\nexit 0\n")

    expect(resolveExecutable("posix-agent", { PATH: scratch }, "linux")).toBeUndefined()
  })

  test("finds executable user installs omitted from a macOS GUI PATH", () => {
    // The scenario is a macOS HOME, so its paths use POSIX separators even when a Windows host runs the test.
    // Windows accepts forward slashes, so the fixture file is still created and found on disk.
    const home = path.posix.join(scratch.replaceAll("\\", "/"), "mac-home")
    const bun = path.posix.join(home, ".bun", "bin")
    mkdirSync(bun, { recursive: true })
    const file = path.posix.join(bun, "codex")
    writeFileSync(file, "#!/bin/sh\nexit 0\n")
    chmodSync(file, 0o755)

    expect(resolveExecutable("codex", { PATH: "/usr/bin:/bin", HOME: home }, "darwin")).toBe(file)
  })

  test("includes Apple Silicon and Intel Homebrew roots without invoking a shell", () => {
    expect(executableDirectories({ PATH: "/usr/bin", HOME: "/Users/test" }, "darwin")).toEqual(
      expect.arrayContaining(["/opt/homebrew/bin", "/usr/local/bin", "/Users/test/.bun/bin"]),
    )
  })

  // The assertion is about the POSIX execute bit. Windows files have no such bit, so a Windows host cannot
  // represent the precondition and the case is skipped there rather than asserted against host semantics.
  test.skipIf(process.platform === "win32")("ignores non-executable files on POSIX", () => {
    const file = path.join(scratch, "not-executable")
    writeFileSync(file, "plain text\n")
    chmodSync(file, 0o644)

    expect(resolveExecutable("not-executable", { PATH: scratch }, "darwin")).toBeUndefined()
  })
})

describe("resolveCommand", () => {
  test.skipIf(process.platform !== "win32")("refuses a Windows script shim instead of failing in the shell", () => {
    const shim = path.join(scratch, "agent.ps1")
    writeFileSync(shim, "# requires PowerShell\n")

    const result = resolveCommand({ command: shim, configured: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toContain("script shim")
  })
  test("accepts an existing executable file, including one under a path with spaces", () => {
    const file = executable("my agent")
    const result = resolveCommand({ command: file, configured: true })

    expect(result).toEqual({ ok: true, path: file, source: "manual" })
  })

  test("rejects directories, relative paths, traversal, and empty commands", () => {
    const directory = path.join(scratch, "folder")
    mkdirSync(directory, { recursive: true })

    expect(resolveCommand({ command: directory, configured: true })).toEqual({
      ok: false,
      reason: `No file exists at ${directory}.`,
    })
    expect(resolveCommand({ command: "./agent", configured: true }).ok).toBe(false)
    expect(resolveCommand({ command: path.join(scratch, "..", "agent"), configured: true }).ok).toBe(false)
    expect(resolveCommand({ command: "   " }).ok).toBe(false)
  })

  test("resolves a bare name from PATH and reports it as automatic", () => {
    const result = resolveCommand({ command: "node" })

    expect(result.ok).toBe(true)
    expect(result.ok && result.source).toBe("auto")
    expect(resolveCommand({ command: "definitely-not-an-openbots-cli" }).ok).toBe(false)
  })
})

describe("executionPolicy", () => {
  test("always allows a built-in adapter, whose commands are code", () => {
    expect(executionPolicy({ custom: false, approved: false })).toEqual({ allowed: true })
  })

  test("refuses a custom provider until its exact program is approved", () => {
    const denied = executionPolicy({ custom: true, approved: false })

    expect(denied.allowed).toBe(false)
    expect(denied.allowed === false && denied.reason).toContain("not approved")
    expect(executionPolicy({ custom: true, approved: true })).toEqual({ allowed: true })
  })
})

describe("chatArguments", () => {
  test("delegates the default model to the CLI and preserves explicit overrides", () => {
    const chat = { args: ["exec", "--json"], modelFlag: "-m", defaultModel: "default" }

    expect(chatArguments(chat, "default")).toEqual(["exec", "--json"])
    expect(chatArguments(chat, "gpt-explicit")).toEqual(["exec", "--json", "-m", "gpt-explicit"])
  })
})

describe("providers", () => {
  test("an unapproved custom provider stays inert, including its credential list", () => {
    const custom = providers({
      providers: { "my-agent": { name: "My Agent", executable: "my-agent", environment: ["MY_AGENT_KEY"] } },
    }).find((provider) => provider.id === "my-agent")

    expect(custom?.approved).toBe(false)
    expect(executionPolicy(custom!).allowed).toBe(false)
    expect(custom?.environment).toEqual(["MY_AGENT_KEY"])
    expect(
      providers({ providers: { "my-agent": { name: "My Agent", approved: true } } }).find(
        (provider) => provider.id === "my-agent",
      )?.approved,
    ).toBe(true)
  })

  test("a built-in adapter cannot be given credentials by settings", () => {
    const [codex] = providers({ providers: { codex: { environment: ["OPENAI_API_KEY"], approved: false } } })

    expect(codex.approved).toBe(true)
    expect(codex.environment).toEqual([])
  })

  test("keeps built-in adapters and applies only the configured executable", () => {
    const [codex] = providers({ providers: { codex: { executable: "/opt/tools/codex" } } })

    expect(codex.id).toBe("codex")
    expect(codex.command).toBe("/opt/tools/codex")
    expect(codex.configured).toBe(true)
    expect(codex.custom).toBe(false)
    // The adapter's documented commands still decide what runs.
    expect(codex.login?.args).toEqual(["login", "--device-auth"])
    expect(codex.auth?.args).toEqual(["login", "status"])
  })

  test("turns an unknown settings entry into a custom provider driven by its own commands", () => {
    const custom = providers({
      providers: {
        "my-agent": {
          name: "My Agent",
          executable: "/usr/local/bin/my-agent",
          loginArgs: ["auth", "login"],
          statusArgs: ["auth", "status"],
        },
      },
    }).find((provider) => provider.id === "my-agent")

    expect(custom).toMatchObject({
      name: "My Agent",
      providerID: "my-agent",
      command: "/usr/local/bin/my-agent",
      custom: true,
      transport: "none",
    })
    expect(custom?.login?.args).toEqual(["auth", "login"])
    expect(custom?.auth?.args).toEqual(["auth", "status"])
  })

  test("omits a disabled provider and never invents commands it was not given", () => {
    const resolved = providers({
      providers: { claude: { disabled: true }, "my-agent": { name: "My Agent" } },
    })

    expect(resolved.some((provider) => provider.id === "claude")).toBe(false)

    const custom = resolved.find((provider) => provider.id === "my-agent")

    expect(custom?.login).toBeUndefined()
    expect(custom?.auth).toBeUndefined()
  })
})

describe("providers chat", () => {
  test("offers a chat mode only where the vendor documents one", () => {
    const resolved = providers()
    const codex = resolved.find((provider) => provider.id === "codex")
    const gemini = resolved.find((provider) => provider.id === "gemini")
    const copilot = resolved.find((provider) => provider.id === "copilot")

    expect(codex?.transport).toBe("jsonl")
    expect(codex?.chat?.defaultModel).toBe("default")
    expect(codex?.catalog.models).toEqual([{ id: "default", name: "Codex default" }])
    // The prompt is appended last, so a provider whose flag takes it lists that flag last.
    expect(gemini?.chat?.args.at(-1)).toBe("-p")
    expect(gemini?.chat?.output).toBe("json")
    // Copilot documents no record shape for its JSONL and expects blanket tool approval.
    expect(copilot?.transport).toBe("none")
    expect(copilot?.chat).toBeUndefined()
  })

  test("reads a configured argument list as plain text and keeps approval ahead of it", () => {
    const builtin = providers({ providers: { codex: { chatArgs: ["chat", "--text"] } } }).find(
      (provider) => provider.id === "codex",
    )
    const custom = providers({
      providers: { "my-agent": { name: "My Agent", executable: "my-agent", chatArgs: ["--print"] } },
    }).find((provider) => provider.id === "my-agent")

    expect(builtin?.chat).toEqual({ args: ["chat", "--text"], output: "text", prompt: "argv" })
    expect(builtin?.transport).toBe("one-shot")
    expect(custom?.chat).toEqual({ args: ["--print"], output: "text", prompt: "argv" })
    expect(custom?.approved).toBe(false)
    expect(executionPolicy(custom!).allowed).toBe(false)
  })
})

describe("safeUrl", () => {
  test("keeps a device sign-in URL but drops credential parameters", () => {
    const url = safeUrl(
      "Open https://auth.example.com/device?user_code=ABCD-1234&code=secret&access_token=tok&state=xyz",
    )

    expect(url).toBe("https://auth.example.com/device?user_code=ABCD-1234&state=xyz")
  })

  test("ignores output without a URL", () => {
    expect(safeUrl("Signed in.")).toBeUndefined()
  })
})
