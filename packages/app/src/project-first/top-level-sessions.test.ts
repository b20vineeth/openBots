import { describe, expect, test } from "bun:test"
import { topLevelSessionQuery } from "./top-level-sessions"

describe("top-level session query", () => {
  test("asks for top-level sessions so a delegated child session is never a conversation", () => {
    const query = topLevelSessionQuery({ projectV2: "project", archived: false, order: "desc", limit: 20 })

    expect(query.parentID).toBeNull()
    expect(query.projectV2).toBe("project")
    expect(query.limit).toBe(20)
  })

  test("keeps the caller's filters intact", () => {
    const query = topLevelSessionQuery({ projectV2: null, archived: false, order: "desc", search: "profile", limit: 5 })

    expect(query.parentID).toBeNull()
    expect(query.search).toBe("profile")
    expect(query.projectV2).toBeNull()
  })

  test("a caller cannot widen it back to child sessions", () => {
    // The parent is assigned last, so a future call site that passes a parentID by mistake still
    // cannot make an internal agent session appear as a separate top-level conversation.
    const query = topLevelSessionQuery({ parentID: "ses_child", limit: 1 })

    expect(query.parentID).toBeNull()
    expect(query.limit).toBe(1)
  })
})
