import { describe, expect, test } from "bun:test"
import { isolationMessage } from "@openbots/core/sandbox/launch"

describe("confinement refusal messages", () => {
  test("names the exact build command when the Windows launcher is missing", () => {
    const message = isolationMessage("launcher_missing")

    expect(message).toContain("build:sandbox-launcher")
    // The refusal must never suggest running the command without confinement.
    expect(message).not.toContain("unrestricted")
  })

  test("keeps a platform reason instead of replacing it with a generic sentence", () => {
    // This is how macOS reports that its guest helper is not provisioned.
    const message = isolationMessage("the macOS guest helper is not verified: helper_missing")

    expect(message).toContain("macOS guest helper")
    expect(message).toContain("helper_missing")
  })

  test("still answers with a sentence when there is no reason at all", () => {
    expect(isolationMessage(undefined)).toBe("No verified confinement driver is available.")
    expect(isolationMessage("   ")).toBe("No verified confinement driver is available.")
  })

  test("treats a blocked launcher as a code-integrity problem that needs a signed build", () => {
    expect(isolationMessage("launcher_blocked")).toContain("signed")
    expect(isolationMessage("hash_mismatch")).toContain("hash")
  })
})
