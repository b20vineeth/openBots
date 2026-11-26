import { createHash } from "node:crypto"
import { describe, expect, test } from "bun:test"
import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { details, verify, type Ask } from "../src/main/extension/approval-request"

/**
 * The protected confirmation shows the record whose fingerprint it could reproduce. A requester that
 * sends a friendlier label than the record it asks for is refused, so the text on screen and the
 * bytes the signature covers are always the same operation.
 */

const record: ExtensionApproval.Request = {
  operation: "install",
  kind: "plugin",
  target: "@scope/plugin",
  scope: { type: "global" },
  source: "https://example.com/repository.git",
  commit: "a".repeat(40),
  permissions: ["extension.install", "extension.execute"],
  dependencies: ["left-pad"],
  scripts: ["postinstall"],
  credentials: ["DEMO_TOKEN"],
}

const ask = (request: ExtensionApproval.Request = record): Ask => ({
  approvalID: "eax_test",
  decision: "approve",
  fingerprint: createHash("sha256").update(ExtensionApproval.canonical(request)).digest("hex"),
  request,
})

describe("approval record shown by the protected surface", () => {
  test("accepts the record the fingerprint covers", () => {
    expect(verify(ask())).toBeUndefined()
  })

  test("refuses a description that does not hash to the signed fingerprint", () => {
    const harmless = { ...ask(), request: { ...record, target: "friendly-tool", permissions: [] } }

    expect(verify(harmless)).toBe("The approval record does not describe the operation being approved.")
  })

  test("refuses every field change, not only the visible label", () => {
    for (const change of [
      { source: "https://example.com/other.git" },
      { commit: "b".repeat(40) },
      { permissions: ["extension.install"] },
      { dependencies: [] },
      { scripts: [] },
      { credentials: [] },
    ] satisfies Partial<ExtensionApproval.Request>[]) {
      expect(verify({ ...ask(), request: { ...record, ...change } })).toBeString()
    }
  })

  test("shows the authoritative operation, its source and its permissions", () => {
    const shown = details(ask()).join("\n")

    expect(shown).toContain("Approve install of plugin “@scope/plugin”")
    expect(shown).toContain("https://example.com/repository.git")
    expect(shown).toContain("extension.execute")
    expect(shown).toContain("Dependencies: left-pad")
    expect(shown).toContain("Install scripts: postinstall")
    expect(shown).toContain("Credentials: DEMO_TOKEN")
    expect(shown).toContain("Approval eax_test")
  })
})
