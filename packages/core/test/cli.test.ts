import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { connectionStatus, parseVersion, providers, redact, resolveCommand, resolveExecutable, safeUrl } from "../src/cli"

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
    expect(resolveExecutable("codex", { PATH: "" })).toBeUndefined()
  })
})

describe("resolveCommand", () => {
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

describe("providers", () => {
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
