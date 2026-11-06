import { afterAll, describe, expect, it } from "bun:test"
import { OpenApiSource } from "@openbots/core/openapi/source"
import { Cause, Effect, Exit } from "effect"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const directory = mkdtempSync(join(tmpdir(), "openapi-source-"))

const file = (name: string, contents: string) => {
  const path = join(directory, name)
  writeFileSync(path, contents)
  return path
}

const document = (input: { version?: string; paths?: Record<string, unknown>; ref?: string } = {}) =>
  JSON.stringify({
    openapi: input.version ?? "3.0.3",
    info: { title: "Fixture", version: "1.0.0" },
    paths: input.paths ?? {
      "/status": { get: { operationId: "status", responses: { "200": { description: "ok" } } } },
    },
  })

/** Resolves the failure message, so a test fails loudly if loading unexpectedly succeeds. */
const failure = async (source: Parameters<typeof OpenApiSource.load>[0], policy?: OpenApiSource.Policy) => {
  const exit = await Effect.runPromise(OpenApiSource.load(source, policy).pipe(Effect.exit))
  if (Exit.isSuccess(exit)) throw new Error("expected the specification to be rejected")
  const error = Cause.squash(exit.cause)
  return error instanceof Error ? error.message : String(error)
}

const servers: Array<ReturnType<typeof Bun.serve>> = []

const serve = (handler: (request: Request) => Response | Promise<Response>) => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler })
  servers.push(server)
  return `http://127.0.0.1:${server.port}`
}

afterAll(() => {
  for (const server of servers) server.stop(true)
})

describe("OpenApiSource", () => {
  it("loads a local JSON document and fingerprints it", async () => {
    const path = file("basic.json", document())
    const loaded = await Effect.runPromise(OpenApiSource.load({ type: "file", path }))
    expect(loaded.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(Object.keys(loaded.document)).toContain("paths")
  })

  it("loads OpenAPI 3.1 and local YAML", async () => {
    const path = file(
      "basic.yaml",
      [
        "openapi: 3.1.0",
        "info:",
        "  title: Fixture",
        "  version: 1.0.0",
        "paths:",
        "  /status:",
        "    get:",
        "      operationId: status",
        "      responses:",
        "        '200':",
        "          description: ok",
      ].join("\n"),
    )
    const loaded = await Effect.runPromise(OpenApiSource.load({ type: "file", path }))
    expect((loaded.document.openapi as string).startsWith("3.1")).toBe(true)
  })

  it("rejects a missing, relative or traversing file path", async () => {
    expect(await failure({ type: "file", path: join(directory, "missing.json") })).toContain("does not exist")
    expect(await failure({ type: "file", path: "relative.json" })).toContain("absolute")
    expect(await failure({ type: "file", path: `${directory}/../escape.json` })).toContain("parent-directory")
  })

  it("rejects malformed, versioned and truncated documents", async () => {
    expect(await failure({ type: "file", path: file("broken.json", "{ nope") })).toContain("not valid JSON")
    expect(await failure({ type: "file", path: file("empty.json", "   ") })).toContain("empty")
    expect(await failure({ type: "file", path: file("v2.json", document({ version: "2.0" })) })).toContain(
      "Unsupported OpenAPI version",
    )
    expect(await failure({ type: "file", path: file("v32.json", document({ version: "3.2.0" })) })).toContain(
      "Unsupported OpenAPI version",
    )
    expect(
      await failure({ type: "file", path: file("nopaths.json", JSON.stringify({ openapi: "3.0.3" })) }),
    ).toContain("paths")
  })

  it("rejects external references and enforces the size limit", async () => {
    const external = JSON.stringify({
      openapi: "3.0.3",
      paths: { "/x": { get: { responses: { "200": { $ref: "https://evil.test/schema.json" } } } } },
    })
    expect(await failure({ type: "file", path: file("external.json", external) })).toContain("External $ref")
    expect(
      await failure({ type: "file", path: file("large.json", document()) }, { maxBytes: 32 }),
    ).toContain("exceeds 32 bytes")
  })

  it("rejects insecure and internal destinations without a trusted-local policy", async () => {
    expect(await failure({ type: "url", url: "http://example.com/spec.json" })).toContain("https")
    for (const url of [
      "https://127.0.0.1/spec.json",
      "https://localhost/spec.json",
      "https://10.0.0.5/spec.json",
      "https://172.16.0.9/spec.json",
      "https://192.168.1.10/spec.json",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/spec.json",
      "https://[fd00::1]/spec.json",
    ]) {
      expect(await failure({ type: "url", url })).toContain("blocked network destination")
    }
    expect(await failure({ type: "url", url: "https://user:pass@example.com/spec.json" })).toContain(
      "must not embed credentials",
    )
  })

  it("revalidates redirects so a public URL cannot reach a blocked destination", async () => {
    const base = serve((request) => {
      const url = new URL(request.url)
      if (url.pathname === "/redirect") return new Response(null, { status: 302, headers: { location: "/spec.json" } })
      if (url.pathname === "/metadata")
        return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } })
      if (url.pathname === "/loop")
        return new Response(null, { status: 302, headers: { location: "/loop" } })
      return new Response(document(), { headers: { "content-type": "application/json" } })
    })
    const policy = { allowLoopback: true }
    const loaded = await Effect.runPromise(OpenApiSource.load({ type: "url", url: `${base}/redirect` }, policy))
    expect(Object.keys(loaded.document)).toContain("paths")
    expect(await failure({ type: "url", url: `${base}/metadata` }, policy)).toContain(
      "blocked network destination",
    )
    expect(await failure({ type: "url", url: `${base}/loop` }, policy)).toContain("redirected too many times")
  })

  it("enforces content type, size and timeout limits", async () => {
    const base = serve((request) => {
      const url = new URL(request.url)
      if (url.pathname === "/html") return new Response("<html></html>", { headers: { "content-type": "text/html" } })
      if (url.pathname === "/large")
        return new Response(JSON.stringify({ padding: "x".repeat(4096) }), {
          headers: { "content-type": "application/json" },
        })
      if (url.pathname === "/slow")
        return new Promise((resolve) =>
          setTimeout(() => resolve(new Response(document(), { headers: { "content-type": "application/json" } })), 300),
        )
      return new Response("not found", { status: 404 })
    })
    const policy = { allowLoopback: true, maxBytes: 1024, timeoutMs: 50 }
    expect(await failure({ type: "url", url: `${base}/html` }, policy)).toContain("content type")
    expect(await failure({ type: "url", url: `${base}/large` }, policy)).toContain("exceeds 1024 bytes")
    expect(await failure({ type: "url", url: `${base}/slow` }, policy)).toContain("timed out")
    expect(await failure({ type: "url", url: `${base}/missing` }, { allowLoopback: true })).toContain("HTTP 404")
  })

  it("still blocks private networks when the trusted-local policy is on", async () => {
    expect(await failure({ type: "url", url: "https://10.0.0.5/spec.json" }, { allowLoopback: true })).toContain(
      "blocked network destination",
    )
  })
})
