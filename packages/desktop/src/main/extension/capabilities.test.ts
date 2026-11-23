import { describe, expect, test } from "bun:test"
import { Capabilities } from "./capabilities"

const empty = () => Capabilities.load(undefined)

describe("extension capability grants", () => {
  test("a declared permission nobody approved is pending and denied", () => {
    const journal = empty()

    expect(Capabilities.pending(journal, "acme", ["filesystem.write"])).toEqual(["filesystem.write"])
    expect(() => Capabilities.assert(journal, "acme", "filesystem.write")).toThrow(Capabilities.Denied)
  })

  test("an approved permission is allowed and recorded", () => {
    const journal = Capabilities.grant(empty(), "acme", ["filesystem.read"], 1)

    expect(() => Capabilities.assert(journal, "acme", "filesystem.read")).not.toThrow()
    expect(Capabilities.history(journal, "acme")).toEqual([
      { extension: "acme", permission: "filesystem.read", action: "granted", at: 1, scope: "application" },
    ])
  })

  test("approving the same set twice records one grant", () => {
    const once = Capabilities.grant(empty(), "acme", ["http.request"], 1)
    const twice = Capabilities.grant(once, "acme", ["http.request"], 2)

    expect(twice).toBe(once)
    expect(Capabilities.history(twice, "acme")).toHaveLength(1)
  })

  test("an update that adds a permission stays pending while the old grants hold", () => {
    const journal = Capabilities.grant(empty(), "acme", ["filesystem.read"], 1)

    expect(Capabilities.pending(journal, "acme", ["filesystem.read", "credential.reference"])).toEqual([
      "credential.reference",
    ])
    expect(() => Capabilities.assert(journal, "acme", "filesystem.read")).not.toThrow()
    expect(() => Capabilities.assert(journal, "acme", "credential.reference")).toThrow(Capabilities.Denied)
  })

  test("revoking a permission denies it immediately and is audited", () => {
    const granted = Capabilities.grant(empty(), "acme", ["browser.automation"], 1)
    const revoked = Capabilities.revoke(granted, "acme", "browser.automation", 2)

    expect(() => Capabilities.assert(revoked, "acme", "browser.automation")).toThrow(Capabilities.Denied)
    expect(Capabilities.history(revoked, "acme").map((entry) => entry.action)).toEqual(["granted", "revoked"])
  })

  test("grants survive a round trip and a damaged journal grants nothing", () => {
    const granted = Capabilities.grant(empty(), "acme", ["storage.extension"], 7)
    const reloaded = Capabilities.load(Capabilities.serialize(granted))

    expect(() => Capabilities.assert(reloaded, "acme", "storage.extension")).not.toThrow()
    expect(Capabilities.load("{not json")).toEqual({ version: 2, grants: {}, projects: {}, audit: [] })
    expect(Capabilities.load('{"grants":{"acme":{"permissions":"all","approved":1}}}')).toEqual({
      version: 2,
      grants: {},
      projects: {},
      audit: [],
    })
  })

  test("a version 1 journal still decodes, so an upgrade keeps an existing approval", () => {
    const legacy =
      '{"grants":{"acme":{"permissions":["storage.extension"],"approved":4}},"audit":[{"extension":"acme","permission":"storage.extension","action":"granted","at":4}]}'
    const journal = Capabilities.load(legacy)

    expect(Capabilities.granted(journal, "acme")).toEqual(["storage.extension"])
    expect(journal.audit[0]?.scope).toBe("application")
  })

  test("one extension's grant never authorizes another", () => {
    const journal = Capabilities.grant(empty(), "acme", ["ai.model"], 1)

    expect(() => Capabilities.assert(journal, "other", "ai.model")).toThrow(Capabilities.Denied)
  })
})

describe("project-scoped capability grants", () => {
  test("a project approval applies to that project and nowhere else", () => {
    const journal = Capabilities.grant(empty(), "acme", ["filesystem.read"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })

    expect(() => Capabilities.assert(journal, "acme", "filesystem.read", "project-a")).not.toThrow()
    expect(() => Capabilities.assert(journal, "acme", "filesystem.read", "project-b")).toThrow(Capabilities.Denied)
    expect(() => Capabilities.assert(journal, "acme", "filesystem.read")).toThrow(Capabilities.Denied)
    expect(Capabilities.granted(journal, "acme")).toEqual([])
  })

  test("a project approval cannot be reused for another project by editing its id", () => {
    const journal = Capabilities.grant(empty(), "acme", ["shell.execute"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })

    expect(Capabilities.granted(journal, "acme", "project-a")).toEqual(["shell.execute"])
    expect(Capabilities.granted(journal, "acme", "project-a/../project-b")).toEqual([])
    expect(Capabilities.projects(journal, "acme")).toEqual(["project-a"])
  })

  test("an explicit denial outranks an older project approval and is audited", () => {
    const granted = Capabilities.grant(empty(), "acme", ["browser.automation"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })
    const denied = Capabilities.deny(granted, "acme", ["browser.automation"], 2, {
      project: "project-a",
      installation: "1.0.0",
    })

    expect(Capabilities.granted(denied, "acme", "project-a")).toEqual([])
    expect(Capabilities.denied(denied, "acme", "project-a")).toEqual(["browser.automation"])
    expect(Capabilities.history(denied, "acme").map((entry) => entry.action)).toEqual(["granted", "denied"])
  })

  test("a new installation never inherits a project approval", () => {
    const old = Capabilities.grant(empty(), "acme", ["screenshot.capture"], 1, {
      project: "project-a",
      installation: "1.0.0",
    })
    const reconciled = Capabilities.reconcile(old, "acme", "1.1.0", 2)

    expect(Capabilities.granted(reconciled, "acme", "project-a")).toEqual([])
    expect(Capabilities.projects(reconciled, "acme")).toEqual([])
    expect(reconciled.audit.at(-1)).toMatchObject({ action: "reset", reason: "installation", project: "project-a" })

    const approved = Capabilities.grant(old, "acme", ["screenshot.capture"], 3, {
      project: "project-a",
      installation: "1.1.0",
    })

    expect(Capabilities.granted(approved, "acme", "project-a")).toEqual(["screenshot.capture"])
    expect(Capabilities.installation(approved, "acme", "project-a")).toBe("1.1.0")
  })

  test("uninstalling forgets every approval, so reinstalling starts denied", () => {
    const granted = Capabilities.grant(
      Capabilities.grant(empty(), "acme", ["filesystem.read"], 1),
      "acme",
      ["credential.reference"],
      2,
      { project: "project-a", installation: "1.0.0" },
    )
    const forgotten = Capabilities.forget(granted, "acme", 3)

    expect(Capabilities.granted(forgotten, "acme")).toEqual([])
    expect(Capabilities.granted(forgotten, "acme", "project-a")).toEqual([])
    expect(Capabilities.projects(forgotten, "acme")).toEqual([])
  })

  test("a removed project takes its approvals with it", () => {
    const journal = Capabilities.grant(
      Capabilities.grant(empty(), "acme", ["filesystem.read"], 1, {
        project: "project-a",
        installation: "1.0.0",
      }),
      "other",
      ["filesystem.read"],
      2,
      { project: "project-a", installation: "1.0.0" },
    )
    const removed = Capabilities.forgetProject(journal, "project-a", 3)

    expect(Capabilities.granted(removed, "acme", "project-a")).toEqual([])
    expect(Capabilities.granted(removed, "other", "project-a")).toEqual([])
    expect(removed.audit.filter((entry) => entry.reason === "project_removed")).toHaveLength(2)
  })

  test("the audit stays bounded, keeping the newest decisions", () => {
    let journal = empty()

    for (let at = 0; at < 600; at++)
      journal = Capabilities.record(journal, {
        extension: "acme",
        permission: "process.cli",
        action: "denied",
        at,
        scope: "application",
      })

    expect(journal.audit).toHaveLength(512)
    expect(journal.audit[0]?.at).toBe(88)
    expect(journal.audit.at(-1)?.at).toBe(599)
  })
})
