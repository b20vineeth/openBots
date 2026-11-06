import { describe, expect, test } from "bun:test"
import { SecretScrub } from "@openbots/core/secret-scrub"

describe("text", () => {
  test("replaces a registered secret exactly, even when it has no recognisable shape", () => {
    const output = SecretScrub.text("request failed for hunter2-but-longer", ["hunter2-but-longer"])
    expect(output).not.toContain("hunter2-but-longer")
    expect(output).toContain(SecretScrub.MARKER)
  })

  test("redacts provider key shapes and bearer tokens without a registry", () => {
    const output = SecretScrub.text(
      "Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz123456 and ghp_abcdefghijklmnopqrstuvwxyz0123456789",
    )
    expect(output).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456")
    expect(output).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789")
  })

  test("redacts label-value secrets, JWTs, private keys, and URL userinfo", () => {
    const output = SecretScrub.text(
      "api_key=abcdefghijklmnop1234 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk mysql://user:password@host/db",
    )
    expect(output).not.toContain("abcdefghijklmnop1234")
    expect(output).not.toContain("eyJhbGciOiJIUzI1NiJ9")
    expect(output).not.toContain("user:password@")
  })

  test("leaves a short value alone so ordinary text is not mangled", () => {
    expect(SecretScrub.text("the answer is 42", ["42"])).toBe("the answer is 42")
  })

  test("leaves ordinary text intact", () => {
    expect(SecretScrub.text("compiled 3 files in 1.2s")).toBe("compiled 3 files in 1.2s")
  })
})

describe("structured surfaces", () => {
  test("redacts sensitive headers and keeps ordinary ones", () => {
    expect(
      SecretScrub.headers({
        Authorization: "Bearer abc",
        "x-api-key": "key-123456789",
        "content-type": "application/json",
      }),
    ).toEqual({
      Authorization: SecretScrub.MARKER,
      "x-api-key": SecretScrub.MARKER,
      "content-type": "application/json",
    })
  })

  test("redacts sensitive query parameters and keeps the rest of the URL", () => {
    const output = SecretScrub.url("https://example.com/callback?code=abc123&state=xyz&access_token=secret-token")
    expect(output).toContain("state=xyz")
    expect(output).not.toContain("abc123")
    expect(output).not.toContain("secret-token")
  })

  test("redacts a URL's userinfo", () => {
    expect(SecretScrub.url("https://user:pass@example.com/repo")).not.toContain("pass")
  })

  test("deep-redacts a payload by field name and keeps the structure", () => {
    expect(
      SecretScrub.value({
        error: "unauthorized",
        authorization: "Bearer abc",
        nested: { access_token: "secret", safe: "visible" },
        list: [{ password: "hunter2" }],
      }),
    ).toEqual({
      error: "unauthorized",
      authorization: SecretScrub.MARKER,
      nested: { access_token: SecretScrub.MARKER, safe: "visible" },
      list: [{ password: SecretScrub.MARKER }],
    })
  })

  test("survives a circular payload", () => {
    const circular: Record<string, unknown> = { token: "secret-token" }
    circular.self = circular
    expect(SecretScrub.value(circular)).toEqual({ token: SecretScrub.MARKER, self: "[circular]" })
  })
})

describe("environment", () => {
  test("drops credential-shaped variables and keeps runtime ones", () => {
    const output = SecretScrub.environment({
      PATH: "/usr/bin",
      HOME: "/home/user",
      OPENAI_API_KEY: "sk-123",
      GITHUB_TOKEN: "ghp_123",
      DATABASE_PASSWORD: "hunter2",
      AWS_SECRET_ACCESS_KEY: "abc",
      TERM: "xterm-256color",
    })
    expect(output).toEqual({ PATH: "/usr/bin", HOME: "/home/user", TERM: "xterm-256color" })
  })

  test("keeps undefined entries out rather than blanking names", () => {
    expect(SecretScrub.environment({ EMPTY_TOKEN: undefined, PATH: "/bin" })).toEqual({ PATH: "/bin" })
  })
})
