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
    expect(result.reason).toBe("undeclared")
    expect(result.denied).toBeInstanceOf(Capabilities.Denied)
    expect(result.denied.permission).toBe("process.cli")
    expect(result.journal.audit.at(-1)).toEqual({
      extension: "acme",
      permission: "process.cli",
      action: "denied",
      at: 1,
      scope: "application",
      reason: "undeclared",
    })
  })

  test("a declared capability nobody approved is denied and audited with its project", () => {
    const result = decide({ capability: "storage", declared: ["storage.extension"], project: "project-a", at: 7 })

    expect(result.allowed).toBe(false)
    expect(result.journal.audit).toEqual([
      {
        extension: "acme",
        permission: "storage.extension",
        action: "denied",
        at: 7,
        scope: "application",
        project: "project-a",
        reason: "missing_grant",
      },
    ])
  })

  test("a declared and approved capability is allowed and audited", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["server.endpoints"], 2, {
      project: "project-a",
      installation: "1.0.0",
    })
    const result = decide({
      journal,
      capability: "serverEndpoints",
      declared: ["server.endpoints"],
      project: "project-a",
      installation: "1.0.0",
      invocation: "run-1",
      at: 3,
    })

    expect(result.allowed).toBe(true)
    expect(result.journal.audit.map((entry) => entry.action)).toEqual(["granted", "allowed"])
    expect(result.journal.audit.at(-1)).toMatchObject({ scope: "project", project: "project-a", invocation: "run-1" })
  })

  test("revoking an approval denies the very next access", () => {
    const granted = Capabilities.grant(Capabilities.load(undefined), "acme", ["window.embed"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })
    const revoked = Capabilities.revoke(granted, "acme", "window.embed", 2, { project: "project-a" })
    const result = decide({
      journal: revoked,
      capability: "embeds",
      declared: ["window.embed"],
      project: "project-a",
      installation: "1.0.0",
      at: 3,
    })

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

  test("a project-scoped access without a project is denied", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["server.endpoints"], 1)
    const result = decide({ journal, capability: "serverEndpoints", declared: ["server.endpoints"], at: 2 })

    expect(result.allowed).toBe(false)
    if (result.allowed) throw new Error("expected a refusal")
    expect(result.reason).toBe("missing_project")
  })

  test("a removed project is denied even while its old approval still exists", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["filesystem.read"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })
    const result = decide({
      journal,
      capability: "serverEndpoints",
      declared: ["server.endpoints"],
      project: "project-a",
      projectKnown: false,
      at: 2,
    })

    expect(result.allowed).toBe(false)
    if (result.allowed) throw new Error("expected a refusal")
    expect(result.reason).toBe("removed_project")
  })

  test("a disabled extension, an uninstalled extension and a stale invocation are all denied", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["storage.extension"], 1)

    expect(decide({ journal, capability: "storage", declared: ["storage.extension"], enabled: false })).toMatchObject(
      { allowed: false, reason: "disabled" },
    )
    expect(decide({ journal, capability: "storage", declared: ["storage.extension"], installed: false })).toMatchObject(
      { allowed: false, reason: "uninstalled" },
    )
    expect(decide({ journal, capability: "storage", declared: ["storage.extension"], stale: true })).toMatchObject({
      allowed: false,
      reason: "stale_invocation",
    })
  })

  test("a permission this build cannot classify is never approved", () => {
    const result = decide({ capability: "storage", declared: ["storage.extension"] })

    expect(Policy.classify("storage.extension")).toBe("application")
    expect(Policy.classify("filesystem.read")).toBe("project")
    expect(Policy.classify("telepathy")).toBeUndefined()
    expect(result.allowed).toBe(false)
  })

  test("the declared project permissions are the ones a project invocation must hold", () => {
    expect(Policy.projectPermissions(["filesystem.read", "storage.extension", "shell.execute", "telepathy"])).toEqual([
      "filesystem.read",
      "shell.execute",
    ])
  })

  test("an application approval never authorizes a project accessor", () => {
    const journal = Capabilities.grant(
      Capabilities.load(undefined),
      "acme",
      ["storage.extension", "server.endpoints"],
      1,
    )
    const result = decide({
      journal,
      capability: "serverEndpoints",
      declared: ["storage.extension", "server.endpoints"],
      project: "project-a",
      projectKnown: true,
    })

    expect(result.allowed).toBe(false)
    if (result.allowed) throw new Error("expected a refusal")
    expect(result.reason).toBe("missing_grant")
  })

  test("a project approval from another installation is refused", () => {
    const journal = Capabilities.grant(Capabilities.load(undefined), "acme", ["filesystem.read"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })
    const result = decide({
      journal,
      capability: "serverEndpoints",
      declared: ["server.endpoints"],
      project: "project-a",
      installation: "2.0.0",
      at: 2,
    })

    expect(result.allowed).toBe(false)
    if (result.allowed) throw new Error("expected a refusal")
    expect(result.reason).toBe("installation")
  })

  test("formatted errors name the extension, permission and reason", () => {
    const denied = new Capabilities.Denied("acme", "process.cli", "missing_grant")

    expect(denied.message).toBe("acme is not approved for process.cli, so the capability is denied.")
    expect(denied.code).toBe("capabilityDenied")
    expect(denied.reason).toBe("missing_grant")
  })
})
