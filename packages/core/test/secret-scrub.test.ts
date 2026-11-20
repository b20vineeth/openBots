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

  test("redacts a bare labelled credential the compound labels would miss", () => {
    const output = SecretScrub.text("failed for token=abcdefghijklmnop and passwd:zyxwvutsrqponm")
    expect(output).not.toContain("abcdefghijklmnop")
    expect(output).not.toContain("zyxwvutsrqponm")
    expect(output).toContain(SecretScrub.MARKER)
  })

  test("keeps a short labelled value readable", () => {
    expect(SecretScrub.text("token=abc set in the header")).toBe("token=abc set in the header")
  })

  test.each(["token", "access_token", "auth_token", "credential", "passwd"])(
    "redacts a %s label",
    (label) => {
      const output = SecretScrub.text(`handshake failed: ${label}=abcdefghijklmn`)
      expect(output).not.toContain("abcdefghijklmn")
      expect(output).toContain(SecretScrub.MARKER)
    },
  )

  test("redacts Authorization: Bearer", () => {
    const output = SecretScrub.text("Authorization: Bearer abcdefghijklmnop")
    expect(output).not.toContain("abcdefghijklmnop")
  })

  test("respects the twelve character floor on both sides", () => {
    // Eleven characters stay readable; twelve are redacted.
    expect(SecretScrub.text("token=abcdefghijk end")).toContain("abcdefghijk")
    expect(SecretScrub.text("token=abcdefghijkl end")).not.toContain("abcdefghijkl")
    expect(SecretScrub.text(`token=${"a".repeat(64)}`)).not.toContain("a".repeat(64))
  })

  test("redacts a quoted or JSON-shaped value", () => {
    expect(SecretScrub.text('token="abcdefghijkl"')).not.toContain("abcdefghijkl")
    const json = SecretScrub.text('{"token":"abcdefghijkl","credential":"mnopqrstuvwx"}')
    expect(json).not.toContain("abcdefghijkl")
    expect(json).not.toContain("mnopqrstuvwx")
    expect(json).toContain("token")
  })

  test("redacts a URL query parameter", () => {
    expect(SecretScrub.text("/callback?token=abcdefghijkl&state=ok")).not.toContain("abcdefghijkl")
  })

  test("redacts every credential on one line and across lines", () => {
    const one = SecretScrub.text("token=aaaaaaaaaaaa credential=bbbbbbbbbbbb passwd=cccccccccccc")
    expect(one).not.toContain("aaaaaaaaaaaa")
    expect(one).not.toContain("bbbbbbbbbbbb")
    expect(one).not.toContain("cccccccccccc")

    const lines = SecretScrub.text("token=aaaaaaaaaaaa\npasswd=bbbbbbbbbbbb")
    expect(lines).not.toContain("aaaaaaaaaaaa")
    expect(lines).not.toContain("bbbbbbbbbbbb")
  })

  test("ignores label case and does not match the tail of a longer name", () => {
    expect(SecretScrub.text("TOKEN=abcdefghijkl")).not.toContain("abcdefghijkl")
    expect(SecretScrub.text("Passwd=abcdefghijkl")).not.toContain("abcdefghijkl")
    expect(SecretScrub.text("mytoken=abcdefghijkl stays")).toContain("abcdefghijkl")
  })

  test("leaves ordinary prose readable", () => {
    expect(SecretScrub.text("the token: is documented in the guide")).toBe("the token: is documented in the guide")
    expect(SecretScrub.text("signature: none provided")).toBe("signature: none provided")
  })

  test("keeps an ordinary method signature readable", () => {
    const java = "signature: public java.util.Map<String, Object> handle(HttpRequest request, int count)"
    expect(SecretScrub.text(java)).toBe(java)
    const typescript = "signature: (payload: Payload, options: Options) => Promise<void>"
    expect(SecretScrub.text(typescript)).toBe(typescript)
  })

  test("keeps an ordinary signing diagnostic readable", () => {
    expect(SecretScrub.text("signature: verification failed for release.tar.gz")).toBe(
      "signature: verification failed for release.tar.gz",
    )
    expect(SecretScrub.text("signature algorithm: RSA-SHA256")).toBe("signature algorithm: RSA-SHA256")
  })

  test("redacts a signature that authenticates a request", () => {
    const param = SecretScrub.text("https://bucket.example.com/o?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeefdeadbeef0123")
    expect(param).not.toContain("deadbeefdeadbeef0123")
    // The non-secret algorithm parameter stays readable.
    expect(param).toContain("AWS4-HMAC-SHA256")

    const header = SecretScrub.text("x-hub-signature: abcdef0123456789")
    expect(header).not.toContain("abcdef0123456789")
  })

  test("is stable on an already redacted value", () => {
    expect(SecretScrub.text(`token=${SecretScrub.MARKER}`)).toBe(`token=${SecretScrub.MARKER}`)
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
