import { describe, expect, test } from "bun:test"
import { Option } from "effect"
import { compatibilityFailure, compareVersions, decodeManifest } from "./manifest"

const minimal = {
  schema: "openbots.gui-extension/1",
  id: "example.test-extension",
  name: "Example Test Extension",
  version: "0.1.0",
  renderer: "renderer/index.js",
  imports: { renderer: ["@openbots/gui-extensions/sdk"] },
}

const decode = (value: unknown) => Option.getOrUndefined(decodeManifest(JSON.stringify(value)))

describe("extension manifest", () => {
  test("accepts an extension that declares nothing beyond what it runs", () => {
    const manifest = decode(minimal)

    expect(manifest?.id).toBe("example.test-extension")
    expect(manifest?.compatibility).toBeUndefined()
    expect(manifest?.permissions).toBeUndefined()
    expect(compatibilityFailure(manifest!, { platform: "windows", version: "2.0.20" })).toBeUndefined()
  })

  test("keeps publisher metadata, compatibility and declared permissions", () => {
    const manifest = decode({
      ...minimal,
      publisher: "OpenBots",
      description: "A fixture that proves the manifest carries what install checks need.",
      compatibility: { platforms: ["windows", "macos"], minAppVersion: "2.1.0" },
      permissions: ["project.read", "storage.extension"],
    })

    expect(manifest?.publisher).toBe("OpenBots")
    expect(manifest?.compatibility).toEqual({ platforms: ["windows", "macos"], minAppVersion: "2.1.0" })
    expect(manifest?.permissions).toEqual(["project.read", "storage.extension"])
  })

  test.each([
    { name: "an unknown schema", value: { ...minimal, schema: "openbots.gui-extension/2" } },
    { name: "an id with capitals", value: { ...minimal, id: "Example.Extension" } },
    { name: "an absolute renderer path", value: { ...minimal, renderer: "/renderer/index.js" } },
    { name: "no imports", value: { ...minimal, imports: undefined } },
    { name: "an empty platform list", value: { ...minimal, compatibility: { platforms: [] } } },
    { name: "an unknown platform", value: { ...minimal, compatibility: { platforms: ["beos"] } } },
    { name: "a permission without an area", value: { ...minimal, permissions: ["read"] } },
    { name: "a duplicate permission", value: { ...minimal, permissions: ["project.read", "project.read"] } },
  ])("rejects $name", ({ value }) => {
    expect(decode(value)).toBeUndefined()
  })
})

describe("manifest compatibility", () => {
  test("refuses a platform the build is not", () => {
    const manifest = decode({ ...minimal, compatibility: { platforms: ["macos"] } })!

    expect(compatibilityFailure(manifest, { platform: "windows", version: "2.0.20" })?.code).toBe(
      "incompatiblePlatform",
    )
    expect(compatibilityFailure(manifest, { platform: "macos", version: "2.0.20" })).toBeUndefined()
  })

  test("refuses an extension that needs a newer build", () => {
    const manifest = decode({ ...minimal, compatibility: { minAppVersion: "2.11.0" } })!

    expect(compatibilityFailure(manifest, { platform: "windows", version: "2.0.20" })?.code).toBe(
      "incompatibleVersion",
    )
    expect(compatibilityFailure(manifest, { platform: "windows", version: "2.11.0" })).toBeUndefined()
    expect(compatibilityFailure(manifest, { platform: "windows", version: "2.12.3" })).toBeUndefined()
  })

  test("refuses a minimum when the build cannot report its version", () => {
    const manifest = decode({ ...minimal, compatibility: { minAppVersion: "2.0.0" } })!

    expect(compatibilityFailure(manifest, { platform: "windows", version: "" })?.code).toBe("incompatibleVersion")
  })

  test("orders versions by numeric segments", () => {
    expect(compareVersions("2.0.9", "2.0.20")).toBe(-1)
    expect(compareVersions("2.0.20", "2.0.20")).toBe(0)
    expect(compareVersions("2.1", "2.0.20")).toBe(1)
    expect(compareVersions("2.0.20-beta.1", "2.0.20")).toBe(0)
  })
})
