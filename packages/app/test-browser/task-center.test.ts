import { describe, expect, test } from "bun:test"
import type { TaskRow } from "@openbots/client/promise"
import {
  counts,
  groups,
  icon,
  index,
  meta,
  progress,
  ROWS_PER_SECTION,
  sectionOf,
  sessionHref,
  stateClass,
  stateLabel,
  timing,
  viewState,
} from "@/task-center/model"
import { createRefreshQueue, subscribeTasks, TASK_EVENTS } from "@/task-center/subscription"

const at = 1_700_000_000_000

const row = (input: Partial<TaskRow> = {}): TaskRow => ({
  id: "ses_task",
  type: "conversation",
  title: "Fix the release",
  projectID: "project_task",
  projectV2ID: "prjv2_task",
  conversationID: "ses_task",
  state: "running",
  startedAt: at,
  target: { kind: "session", sessionID: "ses_task" },
  actions: { open: true, cancel: true },
  ...input,
})

describe("task center model", () => {
  test("an active task reports its running state, start time and progress", () => {
    const active = row({
      progress: { kind: "tool", label: "Running tests", at },
    })
    expect(sectionOf(active.state)).toBe("active")
    expect(icon(active.state)).toBe("dot")
    expect(stateLabel(active.state)).toBe("Running")
    expect(stateClass(active.state)).toContain("--v2-state-fg-success")
    expect(progress(active)).toBe("Running tests")
    expect(timing(active, at + 65_000).label).toBe("1 m 5 s")
    expect(sessionHref("srv", active)).toBe("/server/srv/session/ses_task")
  })

  test("a completed task moves to recent and reports its age, not a duration", () => {
    const completed = row({ state: "completed", startedAt: at, completedAt: at + 30_000 })
    expect(sectionOf(completed.state)).toBe("recent")
    expect(icon(completed.state)).toBe("check")
    expect(stateLabel(completed.state)).toBe("Completed")
    expect(progress(completed)).toBeUndefined()
    expect(timing(completed, at + 90_000).label).toBe("1 m ago")
  })

  test("a failed task shows the redacted error line the projection produced", () => {
    const failed = row({
      state: "failed",
      startedAt: at,
      completedAt: at + 1_000,
      error: { type: "provider.error", message: "The model refused the request", redacted: true },
    })
    expect(sectionOf(failed.state)).toBe("failed")
    expect(icon(failed.state)).toBe("alert")
    expect(stateClass(failed.state)).toContain("--v2-state-fg-danger")
    expect(failed.error?.message).toBe("The model refused the request")
  })

  test("a cancelled task is distinct from a failure and offers no action", () => {
    const cancelled = row({ state: "cancelled", actions: { open: true, cancel: false } })
    expect(sectionOf(cancelled.state)).toBe("cancelled")
    expect(icon(cancelled.state)).toBe("slash")
    expect(stateLabel(cancelled.state)).toBe("Cancelled")
    expect(cancelled.actions.cancel).toBe(false)
  })

  test("a subagent names its parent and keeps its own navigation target", () => {
    const parent = row({ id: "ses_parent", title: "Build the release" })
    const child = row({
      id: "ses_child",
      type: "subagent",
      title: "Explore the repo",
      parentTaskID: "ses_parent",
      conversationID: "ses_child",
      target: { kind: "session", sessionID: "ses_child" },
    })
    const parents = index([parent, child])
    expect(meta(child, parents).text).toBe("Subagent in Build the release")
    expect(meta(parent, parents).text).toBe("Conversation")
    expect(sessionHref("srv", child)).toBe("/server/srv/session/ses_child")
  })

  test("an unknown row is neutral, not an error, and has no recorded time", () => {
    const orphan = row({ state: "unknown", startedAt: undefined, actions: { open: true, cancel: false } })
    expect(icon(orphan.state)).toBe("hollow")
    expect(stateLabel(orphan.state)).toBe("Recovering")
    expect(stateClass(orphan.state)).not.toContain("danger")
    expect(timing(orphan, at).label).toBe("—")
  })

  test("sections are stacked in a fixed order and each row appears once", () => {
    const rows = [
      row({ id: "ses_run" }),
      row({ id: "ses_fail", state: "failed", error: { type: "job", message: "boom", redacted: false } }),
      row({ id: "ses_stop", state: "cancelled" }),
      row({ id: "ses_done", state: "completed", completedAt: at }),
    ]
    const sections = groups(rows)
    expect(sections.map((section) => section.key)).toEqual(["active", "failed", "cancelled", "recent"])
    expect(sections.map((section) => section.rows.length)).toEqual([1, 1, 1, 1])
    expect(counts(rows)).toEqual({ active: 1, failed: 1, cancelled: 1, recent: 1 })
    expect(sections.flatMap((section) => section.rows).map((entry) => entry.id)).toHaveLength(rows.length)
  })

  test("replacing a snapshot with an updated row leaves one card, not two", () => {
    const running = row()
    const settled = row({ state: "completed", completedAt: at + 5_000, actions: { open: true, cancel: false } })
    const before = groups([running])
    const after = groups([settled])
    expect(before[0].rows).toHaveLength(1)
    expect(after[0].rows).toHaveLength(0)
    expect(after[3].rows).toHaveLength(1)
    expect(after.flatMap((section) => section.rows)).toHaveLength(1)
  })

  test("rendering is bounded per section", () => {
    const rows = Array.from({ length: ROWS_PER_SECTION + 15 }, (_, index) =>
      row({ id: `ses_${index}`, state: "completed", completedAt: at - index }),
    )
    expect(groups(rows)[3].rows).toHaveLength(ROWS_PER_SECTION)
    expect(groups(rows, 5)[3].rows).toHaveLength(5)
  })

  test("view state distinguishes loading, error, empty and ready", () => {
    expect(viewState({ loading: true, rows: [] })).toBe("loading")
    expect(viewState({ loading: false, error: "offline", rows: [row()] })).toBe("error")
    expect(viewState({ loading: false, rows: [] })).toBe("empty")
    expect(viewState({ loading: false, rows: [row()] })).toBe("ready")
  })

  test("status colours are semantic roles shared by both themes", () => {
    for (const state of ["running", "queued", "completed", "failed", "cancelled", "unknown"] as const) {
      const className = stateClass(state)
      expect(className).not.toContain("#")
      expect(className).toMatch(/text-\[var\(--|text-text-/)
    }
  })

  test("a terminal or shell target has no session route", () => {
    expect(sessionHref("srv", row({ type: "terminal", target: { kind: "terminal", ptyID: "pty_1" } }))).toBeUndefined()
    expect(sessionHref("srv", row({ type: "shell", target: { kind: "shell", shellID: "sh_1" } }))).toBeUndefined()
  })
})

describe("task center subscription", () => {
  test("subscribes to every lifecycle type and removes them all on cleanup", () => {
    const removed: string[] = []
    const types: string[] = []
    const cleanup = subscribeTasks(
      (type, handler) => {
        types.push(type)
        handler()
        return () => {
          removed.push(type)
        }
      },
      () => undefined,
    )
    expect(types).toEqual([...TASK_EVENTS])
    cleanup()
    expect(removed).toEqual([...TASK_EVENTS])
  })

  test("coalesces a burst into one follow-up refresh", async () => {
    let calls = 0
    let release = () => undefined
    const queue = createRefreshQueue(
      () =>
        new Promise<void>((resolve) => {
          calls += 1
          release = () => resolve()
        }),
    )
    queue.request()
    queue.request()
    queue.request()
    expect(calls).toBe(1)
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toBe(2)
    queue.dispose()
  })

  test("a disposed queue ignores later requests", async () => {
    let calls = 0
    const queue = createRefreshQueue(async () => {
      calls += 1
    })
    queue.dispose()
    queue.request()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toBe(0)
  })
})
