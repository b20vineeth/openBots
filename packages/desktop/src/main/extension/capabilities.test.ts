import { describe, expect, test } from "bun:test"
import { Capabilities } from "./capabilities"

describe("extension capability grants", () => {
  test("a declared permission nobody approved is pending and denied", () => {
    const journal = Capabilities.load(undefined)

    expect(Capabilities.pending(journal, "acme", ["filesystem.write"])).toEqual(["filesystem.write"])
    expect(() => Capabilities.assert(journal, "acme", "filesystem.write")).toThrow(Capabilities.Denied)
  })

  test("an approved permission is allowed and recorded", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["filesystem.read"], 1)

    expect(() => Capabilities.assert(journal, "acme", "filesystem.read")).not.toThrow()
    expect(Capabilities.history(journal, "acme")).toEqual([
      { extension: "acme", permission: "filesystem.read", action: "granted", at: 1 },
    ])
  })

  test("approving the same set twice records one grant", () => {
    const once = Capabilities.grant(Capabilities.load(undefined), "acme", ["http.request"], 1)
    const twice = Capabilities.grant(once, "acme", ["http.request"], 2)

    expect(twice).toBe(once)
    expect(Capabilities.history(twice, "acme")).toHaveLength(1)
  })

  test("an update that adds a permission stays pending while the old grants hold", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["filesystem.read"], 1)

    expect(Capabilities.pending(journal, "acme", ["filesystem.read", "credential.reference"])).toEqual([
      "credential.reference",
    ])
    expect(() => Capabilities.assert(journal, "acme", "filesystem.read")).not.toThrow()
    expect(() => Capabilities.assert(journal, "acme", "credential.reference")).toThrow(Capabilities.Denied)
  })

  test("revoking a permission denies it immediately and is audited", () => {
    const granted = Capabilities.grant(Capabilities.load(undefined), "acme", ["browser.automation"], 1)
    const revoked = Capabilities.revoke(granted, "acme", "browser.automation", 2)

    expect(() => Capabilities.assert(revoked, "acme", "browser.automation")).toThrow(Capabilities.Denied)
    expect(Capabilities.history(revoked, "acme").map((entry) => entry.action)).toEqual(["granted", "revoked"])
  })

  test("grants survive a round trip and a damaged journal grants nothing", () => {
    const granted = Capabilities.grant(Capabilities.load(undefined), "acme", ["storage.extension"], 7)
    const reloaded = Capabilities.load(Capabilities.serialize(granted))

    expect(() => Capabilities.assert(reloaded, "acme", "storage.extension")).not.toThrow()
    expect(Capabilities.load("{not json")).toEqual({ grants: {}, audit: [] })
    expect(Capabilities.load('{"grants":{"acme":{"permissions":"all","approved":1}}}')).toEqual({
      grants: {},
      audit: [],
    })
  })

  test("one extension's grant never authorizes another", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["ai.model"], 1)

    expect(() => Capabilities.assert(journal, "other", "ai.model")).toThrow(Capabilities.Denied)
  })
})
