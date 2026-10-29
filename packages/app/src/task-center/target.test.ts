import { describe, expect, test } from "bun:test"
import { ServerConnection } from "@/runtime/server/registry"
import { taskCenterServerKey } from "./target"

const local = ServerConnection.Key.make("local")
const remote = ServerConnection.Key.make("https://example.com:4096")
const other = ServerConnection.Key.make("https://other.example.com:4096")

describe("task center target server", () => {
  test("keeps the route's server on a server-scoped screen", () => {
    expect(
      taskCenterServerKey({ route: { type: "session", sessionId: "s1", server: remote }, selection: local, visible: [local] }),
    ).toBe(remote)
    expect(
      taskCenterServerKey({
        route: { type: "project", projectID: "p1", server: remote },
        selection: local,
        visible: [local],
      }),
    ).toBe(remote)
    // Opening it again from the Task Center keeps the same server rather than falling back.
    expect(taskCenterServerKey({ route: { type: "tasks", server: remote }, selection: local, visible: [local] })).toBe(
      remote,
    )
  })

  test("uses the home selection outside a server-scoped screen", () => {
    for (const route of [{ type: "home" }, { type: "settings" }, { type: "connect" }, { type: "draft", draftID: "d1" }] as const) {
      expect(taskCenterServerKey({ route, selection: other, visible: [local, remote] })).toBe(other)
    }
  })

  test("falls back to the first visible server, then to nothing", () => {
    expect(taskCenterServerKey({ route: { type: "home" }, selection: undefined, visible: [remote, local] })).toBe(remote)
    expect(taskCenterServerKey({ route: { type: "home" }, selection: undefined, visible: [] })).toBeUndefined()
  })
})
