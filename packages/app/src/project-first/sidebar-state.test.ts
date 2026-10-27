import { describe, expect, test } from "bun:test"
import {
  buildNewConversationInput,
  conversationTitle,
  isProjectExpanded,
  isSectionOpen,
  matchesConversationFilter,
  sectionKey,
  toggleProjectExpanded,
  toggleSection,
} from "./sidebar-state"

describe("sidebar project expansion", () => {
  test("projects expand by default when no stored preference exists", () => {
    expect(isProjectExpanded({}, "p1")).toBe(true)
  })

  test("toggling collapses then re-expands a single project", () => {
    const collapsed = toggleProjectExpanded({}, "p1")
    expect(isProjectExpanded(collapsed, "p1")).toBe(false)
    expect(isProjectExpanded(toggleProjectExpanded(collapsed, "p1"), "p1")).toBe(true)
  })

  test("toggling one project leaves other projects untouched", () => {
    const next = toggleProjectExpanded({ p1: true, p2: true }, "p1")
    expect(isProjectExpanded(next, "p1")).toBe(false)
    expect(isProjectExpanded(next, "p2")).toBe(true)
  })
})

describe("sidebar section expansion", () => {
  test("conversations and files sections default to open", () => {
    expect(isSectionOpen({}, sectionKey("p1", "conversations"))).toBe(true)
    expect(isSectionOpen({}, sectionKey("p1", "files"))).toBe(true)
  })

  test("sections expand and collapse independently", () => {
    const conversations = sectionKey("p1", "conversations")
    const files = sectionKey("p1", "files")
    const next = toggleSection({}, conversations)
    expect(isSectionOpen(next, conversations)).toBe(false)
    expect(isSectionOpen(next, files)).toBe(true)
  })

  test("section keys are scoped per project", () => {
    expect(sectionKey("p1", "files")).not.toBe(sectionKey("p2", "files"))
  })
})

describe("sidebar conversation search", () => {
  test("empty query matches every conversation", () => {
    expect(matchesConversationFilter({ title: "Deploy checklist" }, "")).toBe(true)
    expect(matchesConversationFilter({ title: "Deploy checklist" }, "   ")).toBe(true)
  })

  test("filtering is case-insensitive", () => {
    expect(matchesConversationFilter({ title: "Deploy Checklist" }, "deploy")).toBe(true)
    expect(matchesConversationFilter({ title: "Deploy Checklist" }, "CHECKLIST")).toBe(true)
  })

  test("non-matching titles are excluded", () => {
    expect(matchesConversationFilter({ title: "Deploy Checklist" }, "rollback")).toBe(false)
  })

  test("untitled conversations fall back to their placeholder title", () => {
    expect(conversationTitle({ title: "" })).toBe("Untitled conversation")
    expect(matchesConversationFilter({ title: "" }, "untitled")).toBe(true)
  })
})

describe("sidebar new conversation creation", () => {
  test("uses the project default root as the session directory", () => {
    expect(buildNewConversationInput({ id: "p1", defaultRoot: "/repo" })).toEqual({
      projectV2ID: "p1",
      location: { directory: "/repo" },
    })
  })

  test("omits the session location when the project has no default root", () => {
    expect(buildNewConversationInput({ id: "p1", defaultRoot: null })).toEqual({
      projectV2ID: "p1",
      location: undefined,
    })
  })
})
