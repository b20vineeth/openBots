import { describe, expect, test } from "bun:test"
import { touchesCode } from "@openbots/core/tool/plugin/build"

/**
 * Whether a completed tool call obliges the agent to verify.
 *
 * The rule is deliberately narrow: only source edits do. A conversation, a documentation change or
 * an image must never start a build, and a mutation whose target cannot be read is treated as source
 * because a skipped verification is worse than one build too many.
 */
describe("build verification trigger", () => {
  test("counts edits and writes to source files", () => {
    expect(touchesCode("edit", { path: "src/Calculator.java" })).toBe(true)
    expect(touchesCode("write", { path: "app/main.py" })).toBe(true)
    expect(touchesCode("apply_patch", { patchText: "*** Update File: src/app.ts\n@@\n-a\n+b" })).toBe(true)
    expect(touchesCode("patch", { patchText: "--- a/pkg/main.go\n+++ b/pkg/main.go" })).toBe(true)
  })

  test("never starts a build for documentation, images or read-only work", () => {
    expect(touchesCode("write", { path: "README.md" })).toBe(false)
    expect(touchesCode("edit", { path: "docs/architecture.mdx" })).toBe(false)
    expect(touchesCode("edit", { path: "assets/diagram.svg" })).toBe(false)
    expect(touchesCode("read", { path: "src/Calculator.java" })).toBe(false)
    expect(touchesCode("shell", { command: "ls" })).toBe(false)
    expect(touchesCode("apply_patch", { patchText: "*** Update File: CHANGELOG.md\n+x" })).toBe(false)
  })

  test("treats an unreadable mutation target as source rather than skipping verification", () => {
    expect(touchesCode("write", {})).toBe(true)
    expect(touchesCode("edit", undefined)).toBe(true)
  })
})
