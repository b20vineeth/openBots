import { describe, expect, test } from "bun:test"
import { connectionStatus, parseVersion, redact, resolveExecutable, safeUrl } from "../src/cli"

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
