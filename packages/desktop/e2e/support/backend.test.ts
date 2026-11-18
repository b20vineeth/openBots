import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { assertOwnedRegistration, createIsolatedBackend, stopOwnedService } from "./backend"

function profile() {
  return mkdtempSync(path.join(tmpdir(), "openbots-backend-ownership-"))
}

function registration(root: string, pid: number, port: number) {
  const directory = path.join(root, "desktop", "openbots")
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, "service-local.json")
  writeFileSync(file, JSON.stringify({ pid, url: `http://127.0.0.1:${port}`, version: "test" }))
  return file
}

function child() {
  return Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1_000)"], {
    stdout: "ignore",
    stderr: "ignore",
  })
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function freePort() {
  return new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = address !== null && typeof address === "object" ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/** Whether the port can be bound again, which is what "released" has to mean for the next launch. */
function bindable(port: number) {
  return new Promise<boolean>((resolve) => {
    const server = createServer()
    server.once("error", () => resolve(false))
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)))
  })
}

describe("E2E backend ownership", () => {
  test("stops the registered process and removes only its registration", async () => {
    const root = profile()
    const port = await freePort()
    const process = child()
    const file = registration(root, process.pid, port)

    try {
      const result = await stopOwnedService({ stateFile: file, root, expectedPort: port })

      expect(result.pid).toBe(process.pid)
      expect(result.stopped).toBe(true)
      expect(result.portReleased).toBe(true)
      expect(existsSync(file)).toBe(false)
      expect(alive(process.pid)).toBe(false)
    } finally {
      process.kill("SIGKILL")
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a registration outside the test root without signalling it", async () => {
    const ownedRoot = profile()
    const foreignRoot = profile()
    const port = await freePort()
    const process = child()
    const file = registration(ownedRoot, process.pid, port)

    try {
      await expect(stopOwnedService({ stateFile: file, root: foreignRoot, expectedPort: port })).rejects.toThrow(
        "outside the test profile",
      )
      expect(alive(process.pid)).toBe(true)
    } finally {
      process.kill("SIGKILL")
      rmSync(ownedRoot, { recursive: true, force: true })
      rmSync(foreignRoot, { recursive: true, force: true })
    }
  })

  test("refuses a port that does not match the registration", async () => {
    const root = profile()
    const port = await freePort()
    const process = child()
    const file = registration(root, process.pid, port)

    try {
      expect(() =>
        assertOwnedRegistration(file, root, { pid: process.pid, url: `http://127.0.0.1:${port}` }, port + 1),
      ).toThrow("does not match")
      expect(alive(process.pid)).toBe(true)
    } finally {
      process.kill("SIGKILL")
      rmSync(root, { recursive: true, force: true })
    }
  })

  // Teardown has to end the profile's life, not only its backend: a launch that is closed keeps the
  // directory with its session store, logs and staged CLI, and repeated runs accumulate them until the
  // machine cannot start the next one in time.
  test("disposes the throwaway profile and frees its port", async () => {
    const backend = createIsolatedBackend(undefined, { onboarding: false })
    await backend.prepare()
    const port = backend.port

    expect(existsSync(backend.root)).toBe(true)
    expect(existsSync(path.join(backend.root, "config", "openbots", "service-local.json"))).toBe(true)

    const result = await backend.dispose()

    expect(result.portReleased).toBe(true)
    expect(existsSync(backend.root)).toBe(false)
    expect(await bindable(port)).toBe(true)
  }, 60_000)

  test("stops a second time without signalling anything", async () => {
    const root = profile()
    const port = await freePort()
    const process = child()
    const file = registration(root, process.pid, port)

    try {
      expect((await stopOwnedService({ stateFile: file, root, expectedPort: port })).stopped).toBe(true)
      const again = await stopOwnedService({ stateFile: file, root, expectedPort: port })

      expect(again.stopped).toBe(false)
      expect(again.portReleased).toBe(true)
      expect(alive(process.pid)).toBe(false)
    } finally {
      process.kill("SIGKILL")
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("fails safely when no registration exists and the port belongs to someone else", async () => {
    const root = profile()
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    const port = address !== null && typeof address === "object" ? address.port : 0

    try {
      await expect(
        stopOwnedService({ stateFile: path.join(root, "desktop", "openbots", "service-local.json"), root, expectedPort: port }),
      ).rejects.toThrow("refusing to stop an unowned process")
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)
})
