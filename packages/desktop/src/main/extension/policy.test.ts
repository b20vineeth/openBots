import { describe, expect, test } from "bun:test"
import { Capabilities } from "./capabilities"
import * as Policy from "./policy"

const decide = (input: Partial<Parameters<typeof Policy.decide>[0]> & { capability: Policy.Capability }) =>
  Policy.decide({
    journal: Capabilities.load(undefined),
    extension: "acme",
    declared: [],
    at: 1,
    ...input,
  })

describe("extension capability policy", () => {
  test("a built-in is trusted by installation and leaves no decision in the journal", () => {
    const result = decide({ capability: "cli", trusted: true })

    expect(result.allowed).toBe(true)
    expect(result.journal.audit).toEqual([])
  })

  test("an undeclared capability is denied even when an approval exists", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["process.cli"], 1)
    const result = decide({ journal, capability: "cli" })

    expect(result.allowed).toBe(false)
    if (result.allowed) throw new Error("expected a refusal")
    expect(result.denied).toBeInstanceOf(Capabilities.Denied)
    expect(result.denied.permission).toBe("process.cli")
    expect(result.journal.audit.at(-1)).toEqual({
      extension: "acme",
      permission: "process.cli",
      action: "denied",
      at: 1,
    })
  })

  test("a declared capability nobody approved is denied and audited with its project", () => {
    const result = decide({ capability: "storage", declared: ["storage.extension"], project: "/work/shop", at: 7 })

    expect(result.allowed).toBe(false)
    expect(result.journal.audit).toEqual([
      {
        extension: "acme",
        permission: "storage.extension",
        action: "denied",
        at: 7,
        project: "/work/shop",
      },
    ])
  })

  test("a declared and approved capability is allowed and audited", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["server.endpoints"], 2)
    const result = decide({ journal, capability: "serverEndpoints", declared: ["server.endpoints"], at: 3 })

    expect(result.allowed).toBe(true)
    expect(result.journal.audit.map((entry) => entry.action)).toEqual(["granted", "allowed"])
  })

  test("revoking an approval denies the very next access", () => {
    const granted = Capabilities.grant(Capabilities.load(undefined), "acme", ["window.embed"], 1)
    const revoked = Capabilities.revoke(granted, "acme", "window.embed", 2)
    const result = decide({ journal: revoked, capability: "embeds", declared: ["window.embed"], at: 3 })

    expect(result.allowed).toBe(false)
    expect(result.journal.audit.map((entry) => entry.action)).toEqual(["granted", "revoked", "denied"])
  })

  test("each accessor maps to its own permission, so one approval never opens another", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["storage.extension"], 1)
    const declared = ["storage.extension", "process.cli", "app.restart"]

    expect(decide({ journal, capability: "storage", declared }).allowed).toBe(true)
    expect(decide({ journal, capability: "cli", declared }).allowed).toBe(false)
    expect(decide({ journal, capability: "restart", declared }).allowed).toBe(false)
  })

  test("the audit stays bounded, keeping the newest decisions", () => {
    let journal = Capabilities.load(undefined)

    for (let at = 0; at < 600; at++)
      journal = Capabilities.record(journal, {
        extension: "acme",
        permission: "process.cli",
        action: "denied",
        at,
      })

    expect(journal.audit).toHaveLength(512)
    expect(journal.audit[0]?.at).toBe(88)
    expect(journal.audit.at(-1)?.at).toBe(599)
  })

  test("formatted errors name the extension and permission", () => {
    const denied = new Capabilities.Denied("acme", "process.cli")

    expect(denied.message).toBe("acme is not approved for process.cli, so the capability is denied.")
    expect(denied.code).toBe("capabilityDenied")
  })
})
