import { afterEach, expect, test } from "bun:test"
import type { Info } from "../src/service.js"
import { decide, probeResult } from "../src/service-probe"

// A registered file is only a hint. These tests pin the health contract the registration relies on:
// `/api/info` answers 503 while the service boots, 500 when its boot failed, and 200 only once the
// application router is installed, so a registration written at bind time is never reported ready.

const servers: Array<ReturnType<typeof Bun.serve>> = []

afterEach(() => {
  servers.splice(0).forEach((server) => server.stop(true))
})

function serve(handler: (request: Request) => Response) {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler })
  servers.push(server)
  return server
}

function registration(server: { port: number }, input: Partial<Info> = {}): Info {
  return { url: `http://127.0.0.1:${server.port}`, pid: process.pid, version: "2.0.0", ...input }
}

function info(pid: number, version = "2.0.0") {
  return Response.json({ version, pid })
}

test("a service that is still booting is waited for, not reported ready", async () => {
  // The real service answers /api/info with its identity while it boots, so the client can tell this
  // instance apart from a replacement.
  const server = serve(() =>
    Response.json(
      { version: "2.0.0", pid: process.pid, code: "service_starting" },
      { status: 503, headers: { "retry-after": "1" } },
    ),
  )
  const result = await probeResult(registration(server))

  expect(result.service?.state).toBe("waiting")
  expect(decide(result.service!, {})).toEqual({ _tag: "wait" })
})

test("a service that failed to boot is reported failed", async () => {
  const server = serve(() =>
    Response.json({ version: "2.0.0", pid: process.pid, code: "service_failed" }, { status: 500 }),
  )
  const result = await probeResult(registration(server))

  expect(result.service?.state).toBe("failed")
  expect(decide(result.service!, {})).toEqual({
    _tag: "fail",
    error: new Error("Background service failed to start"),
  })
})

test("a service that answers its health request is ready and reusable", async () => {
  const server = serve(() => info(process.pid))
  const result = await probeResult(registration(server))

  expect(result.service?.state).toBe("ready")
  expect(result.service?.compatible).toBe(true)
  expect(decide(result.service!, { version: "2.0.0" })).toEqual({ _tag: "reuse" })
})

test("a service shutting down stops being ready", async () => {
  const server = serve(() =>
    Response.json({ version: "2.0.0", pid: process.pid, code: "service_stopping" }, { status: 503 }),
  )
  const result = await probeResult(registration(server))

  expect(result.service?.state).not.toBe("ready")
})

test("a registration answered by a different process is treated as stale", async () => {
  const server = serve(() => info(process.pid + 1))
  const result = await probeResult(registration(server, { pid: process.pid }))

  expect(result.service).toBeUndefined()
})

test("a registration whose owner no longer listens is not ready", async () => {
  const server = serve(() => info(process.pid))
  const registrationForClosedPort = registration(server)
  server.stop(true)

  const result = await probeResult(registrationForClosedPort, 500)

  expect(result.service).toBeUndefined()
})

test("a service without the health endpoint is incompatible rather than ready", async () => {
  const server = serve(() => new Response("not found", { status: 404 }))
  const result = await probeResult(registration(server))

  expect(result.service?.state).toBe("ready")
  expect(result.service?.compatible).toBe(false)
  expect(decide(result.service!, {})).toMatchObject({ _tag: "fail" })
})

test("concurrent readiness checks agree on one service", async () => {
  const server = serve(() => info(process.pid))
  const results = await Promise.all(Array.from({ length: 5 }, () => probeResult(registration(server))))

  expect(results.map((result) => result.service?.state)).toEqual(Array(5).fill("ready"))
})
