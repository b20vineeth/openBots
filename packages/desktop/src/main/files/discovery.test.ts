import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { clearDiscoveryCache, discoverInstalledApps } from "./discovery"

describe("Installed Application Discovery", () => {
  test("discovers system applications including file manager as the first entry", async () => {
    clearDiscoveryCache()
    const result = await Effect.gen(function* () {
      return yield* discoverInstalledApps({ refresh: true })
    }).pipe(
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
      Effect.runPromise,
    )

    expect(Array.isArray(result)).toBe(true)
    expect(result.length).toBeGreaterThanOrEqual(1)

    // First entry must always be File Explorer (on Windows) or Finder (on macOS)
    const first = result[0]
    if (process.platform === "win32") {
      expect(first.id).toBe("explorer")
      expect(first.name).toBe("File Explorer")
      expect(first.platform).toBe("windows")
    } else if (process.platform === "darwin") {
      expect(first.id).toBe("finder")
      expect(first.name).toBe("Finder")
      expect(first.platform).toBe("macos")
    }

    expect(first.supportedTargets).toContain("directory")
    expect(first.supportedTargets).toContain("file")
    expect(first.status).toBe("available")

    // Every returned application must have required properties
    for (const app of result) {
      expect(typeof app.id).toBe("string")
      expect(typeof app.name).toBe("string")
      expect(["windows", "macos", "linux"]).toContain(app.platform)
      expect(typeof app.executablePath).toBe("string")
      expect(app.executablePath.length).toBeGreaterThan(0)
      expect(typeof app.icon).toBe("string")
      expect(Array.isArray(app.supportedTargets)).toBe(true)
      expect(["available", "unavailable"]).toContain(app.status)
    }

    // Result caching test
    const cached = await Effect.gen(function* () {
      return yield* discoverInstalledApps()
    }).pipe(
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
      Effect.runPromise,
    )
    expect(cached).toEqual(result)
  })
})
