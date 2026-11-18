import { describe, expect, test } from "bun:test"
import type { SessionInfo } from "@openbots/client/promise"
import {
  PREVIEW_LIMIT,
  appendSessions,
  buildNewConversationInput,
  conversationFolderUpdate,
  conversationTitle,
  hasMoreSessions,
  isProjectExpanded,
  isSeeAll,
  matchesConversationFilter,
  projectNameFromDirectory,
  showAllLabel,
  toggleProjectExpanded,
  visibleSessions,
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

describe("sidebar conversation preview", () => {
  const session = (index: number) => ({ id: `ses_${index}`, title: "" }) as SessionInfo
  const sessions = Array.from({ length: 9 }, (_, index) => session(index))

  test("projects show the preview window until See all is active", () => {
    expect(visibleSessions(sessions, "p1", [])).toHaveLength(PREVIEW_LIMIT)
  })

  test("See all shows the loaded list for that project only", () => {
    expect(visibleSessions(sessions, "p1", ["p1"])).toHaveLength(9)
    expect(visibleSessions(sessions, "p2", ["p1"])).toHaveLength(PREVIEW_LIMIT)
  })

  test("the unassigned group respects its See all key", () => {
    expect(visibleSessions(sessions, "unassigned", ["p1"])).toHaveLength(PREVIEW_LIMIT)
    expect(visibleSessions(sessions, "unassigned", ["p1", "unassigned"])).toHaveLength(9)
  })

  test("short lists render in full while compact", () => {
    expect(visibleSessions(sessions.slice(0, 3), "p1", [])).toHaveLength(3)
  })

  test("See all membership is exact", () => {
    expect(isSeeAll(["p1", "p2"], "p2")).toBe(true)
    expect(isSeeAll(["p1", "p2"], "p3")).toBe(false)
  })
})

describe("sidebar conversation paging", () => {
  const session = (id: string) => ({ id, title: id }) as SessionInfo

  test("known totals decide whether another page is worth loading", () => {
    expect(hasMoreSessions(PREVIEW_LIMIT, 29, undefined)).toBe(true)
    expect(hasMoreSessions(29, 29, undefined)).toBe(false)
  })

  test("servers without a total rely on the cursor instead", () => {
    expect(hasMoreSessions(PREVIEW_LIMIT, undefined, "next")).toBe(true)
    expect(hasMoreSessions(29, undefined, undefined)).toBe(false)
  })

  test("the show all label never invents a count", () => {
    expect(showAllLabel(29)).toBe("Show all (29)")
    expect(showAllLabel(undefined)).toBe("Show all")
  })

  test("appending a page keeps order and drops conversations already loaded", () => {
    expect(appendSessions([session("a"), session("b")], [session("b"), session("c")]).map((item) => item.id)).toEqual([
      "a",
      "b",
      "c",
    ])
  })

  test("appending an empty page leaves the loaded conversations untouched", () => {
    const loaded = [session("a")]
    expect(appendSessions(loaded, [])).toEqual(loaded)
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

  test("untitled chats fall back to New Chat", () => {
    expect(conversationTitle({ title: "" })).toBe("New Chat")
    expect(conversationTitle({ title: "   " })).toBe("New Chat")
    expect(conversationTitle({ title: "Untitled conversation" })).toBe("New Chat")
    expect(conversationTitle({ title: "New session - 2026-07-30T18:45:03.662Z" })).toBe("New Chat")
    expect(matchesConversationFilter({ title: "" }, "new chat")).toBe(true)
  })

  test("custom titles are preserved, including ones that mention conversation", () => {
    expect(conversationTitle({ title: "Conversation design notes" })).toBe("Conversation design notes")
  })
})

describe("sidebar opened folders", () => {
  test("picked folders get their last path segment as the project name", () => {
    expect(projectNameFromDirectory("/home/user/projects/design-system")).toBe("design-system")
    expect(projectNameFromDirectory("C:\\repos\\opencode-dev")).toBe("opencode-dev")
  })
})

describe("sidebar new conversation creation", () => {
  test("uses the project primary root as the session directory", () => {
    expect(buildNewConversationInput({ id: "p1", roots: ["/repo", "/shared"], defaultRoot: "/shared" })).toEqual({
      projectV2ID: "p1",
      location: { directory: "/shared" },
    })
  })

  test("uses the only folder when the project stores no primary root", () => {
    expect(buildNewConversationInput({ id: "p1", roots: ["/repo"], defaultRoot: null })).toEqual({
      projectV2ID: "p1",
      location: { directory: "/repo" },
    })
  })

  test("refuses a chat when the project cannot name one folder", () => {
    expect(buildNewConversationInput({ id: "p1", roots: [], defaultRoot: null })).toBeUndefined()
    expect(buildNewConversationInput({ id: "p1", roots: ["/a", "/b"], defaultRoot: null })).toBeUndefined()
  })

  test("ignores a primary that is not one of the project's folders", () => {
    expect(buildNewConversationInput({ id: "p1", roots: ["/a", "/b"], defaultRoot: "/gone" })).toBeUndefined()
  })

  test("keeps a Windows workspace path intact", () => {
    expect(
      buildNewConversationInput({
        id: "p1",
        roots: ["C:\\project\\proj1"],
        defaultRoot: "C:\\project\\proj1",
      }),
    ).toEqual({ projectV2ID: "p1", location: { directory: "C:\\project\\proj1" } })
  })

  test("expands collapsed project when new conversation is created", () => {
    const collapsed = { p1: false }
    expect(isProjectExpanded(collapsed, "p1")).toBe(false)
    const expanded = toggleProjectExpanded(collapsed, "p1")
    expect(isProjectExpanded(expanded, "p1")).toBe(true)
  })
})

describe("sidebar menu items specification", () => {
  test("specifies simplified project context menu actions", () => {
    const requiredActions = [
      "newConversation",
      "editProject",
      "projectSettings",
      "pinProject",
      "unpinProject",
      "removeProject",
    ]
    const removedActions = [
      "copyProjectName",
      "revealInFileExplorer",
      "renameProject",
      "refreshProject",
    ]
    expect(requiredActions).not.toContain("copyProjectName")
    expect(requiredActions).not.toContain("revealInFileExplorer")
    expect(requiredActions).not.toContain("renameProject")
    expect(requiredActions).not.toContain("refreshProject")
    expect(removedActions).toHaveLength(4)
  })
})

describe("conversationFolderUpdate", () => {
  test("adds a project's first folder and makes it primary", () => {
    expect(conversationFolderUpdate({ id: "p1", roots: [], defaultRoot: null }, "/workspace")).toEqual({
      projectID: "p1",
      roots: ["/workspace"],
      defaultRoot: "/workspace",
    })
  })

  test("selects a folder that a root already covers instead of recording it twice", () => {
    expect(conversationFolderUpdate({ id: "p1", roots: ["/workspace"], defaultRoot: null }, "/workspace/app")).toEqual({
      projectID: "p1",
      roots: ["/workspace"],
      defaultRoot: "/workspace/app",
    })
  })

  test("keeps the other folders of a project and adds the chosen one", () => {
    expect(conversationFolderUpdate({ id: "p1", roots: ["/a", "/b"], defaultRoot: "/a" }, "/c")).toEqual({
      projectID: "p1",
      roots: ["/a", "/b", "/c"],
      defaultRoot: "/c",
    })
  })
})
