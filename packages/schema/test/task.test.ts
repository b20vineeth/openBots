import { expect, test } from "bun:test"
import { DateTime } from "effect"
import { Project } from "../src/project.js"
import { Shell } from "../src/shell.js"
import { Task } from "../src/task.js"

const at = 1_700_000_000_000
const projectID = Project.ID.make("project_task")
const projectV2ID = "prjv2_task"

const session = (input: Partial<Task.SessionSource> = {}): Task.SessionSource => ({
  id: "ses_task",
  projectID,
  projectV2ID,
  title: "Fix the release",
  time: {},
  ...input,
})

const shellInfo = (input: Partial<Shell.Info> = {}): Shell.Info => ({
  id: Shell.ID.ascending("sh_task"),
  status: "running",
  command: "bun run build",
  cwd: "/project",
  shell: "bash",
  file: "/tmp/sh_task.log",
  metadata: { sessionID: "ses_task" },
  time: { started: at - 3_000 },
  ...input,
})

const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("expected a change")
  return value
}

const seed = (change: Task.Change): readonly Task.Row[] => {
  const rows = Task.apply([], change)
  expect(rows).toHaveLength(1)
  return rows
}

const repeated = (type: Task.Type, count: number, state: Task.State, base: number) =>
  Array.from({ length: count }, (_, index) =>
    seed({
      id: Task.id(`${type}_${String(index).padStart(3, "0")}`),
      type,
      at: base + index,
      title: `task ${index}`,
      projectID,
      state,
      ...(Task.isTerminal(state) ? { completedAt: base + index } : { startedAt: base + index }),
    }),
  ).reduce<readonly Task.Row[]>((rows, row) => [...rows, row[0]], [])

// ---------------------------------------------------------------------------------------------
// Existing models

test("a running conversation projects the claim that owns it", () => {
  const rows = seed(Task.fromSession(session(), { at, running: true, startedAt: at - 5_000, owned: true }))
  expect(rows[0]).toMatchObject({
    id: "ses_task",
    type: "conversation",
    title: "Fix the release",
    projectID,
    projectV2ID,
    conversationID: "ses_task",
    state: "running",
    startedAt: at - 5_000,
    target: { kind: "session", sessionID: "ses_task" },
    actions: { open: true, cancel: true },
  })
  expect(rows[0].completedAt).toBeUndefined()
})

test("a session outcome completes the row with its own idle time", () => {
  const rows = seed(
    Task.fromSession(session({ outcome: "succeeded", time: { idle: DateTime.makeUnsafe(at) } }), {
      at: at + 100,
      owned: true,
    }),
  )
  expect(rows[0]).toMatchObject({ state: "completed", completedAt: at, actions: { open: true, cancel: false } })
})

test("a child session is a subagent task that keeps its parent", () => {
  const rows = seed(
    Task.fromSession(session({ id: "ses_child", parentID: "ses_parent", title: "Explore the codebase" }), {
      at,
      running: true,
      owned: true,
    }),
  )
  expect(rows[0]).toMatchObject({
    id: "ses_child",
    type: "subagent",
    conversationID: "ses_child",
    parentTaskID: "ses_parent",
    target: { kind: "session", sessionID: "ses_child" },
    actions: { open: true, cancel: true },
  })
})

test("a subagent job links to the parent the caller read from the child session", () => {
  const parent = seed(Task.fromSession(session(), { at, running: true, owned: true }))
  const rows = Task.apply(
    parent,
    required(
      Task.fromJob(
        { id: "ses_child", type: "subagent", title: "Explore", status: "running", started_at: at - 1_000 },
        { at, projectID, parentSessionID: "ses_task", owned: true },
      ),
    ),
  )
  expect(rows).toHaveLength(2)
  expect(rows[1]).toMatchObject({
    id: "ses_child",
    type: "subagent",
    parentTaskID: "ses_task",
    state: "running",
    actions: { open: true, cancel: true },
  })
})

test("a shell and its job are one row, not two", () => {
  const rows = Task.apply([], Task.fromShell(shellInfo(), { at, projectID, projectV2ID }))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    id: "sh_task",
    type: "shell",
    title: "bun run build",
    state: "running",
    conversationID: "ses_task",
    actions: { open: true, cancel: false },
  })

  const merged = Task.apply(
    rows,
    required(
      Task.fromJob(
        { id: "sh_task", type: "shell", title: "bun run build", status: "completed", started_at: at - 3_000, completed_at: at },
        { at: at + 10 },
      ),
    ),
  )
  expect(merged).toHaveLength(1)
  expect(merged[0]).toMatchObject({ state: "completed", completedAt: at })
})

test("a job kind the contract does not model is ignored", () => {
  expect(Task.fromJob({ id: "job_1", type: "tool", status: "running", started_at: at }, { at })).toBeUndefined()
})

test("a terminal keeps its navigation target and offers no action in v1", () => {
  const rows = seed(Task.fromPty({ id: "pty_task", title: "zsh", status: "running" }, { at, projectID, projectV2ID }))
  expect(rows[0]).toMatchObject({
    id: "pty_task",
    type: "terminal",
    state: "running",
    target: { kind: "terminal", ptyID: "pty_task" },
    actions: { open: false, cancel: false },
  })

  const failed = seed(Task.fromPty({ id: "pty_task", title: "zsh", status: "exited", exitCode: 130 }, { at, projectID }))
  expect(failed[0]).toMatchObject({ state: "failed", completedAt: at })
  expect(failed[0].error).toBeUndefined()
})

// ---------------------------------------------------------------------------------------------
// Status normalization

test("native statuses map onto the task vocabulary", () => {
  expect(Task.stateOf({ kind: "execution", outcome: "succeeded" })).toBe("completed")
  expect(Task.stateOf({ kind: "execution", outcome: "failed" })).toBe("failed")
  expect(Task.stateOf({ kind: "execution", outcome: "interrupted" })).toBe("cancelled")
  expect(Task.stateOf({ kind: "job", status: "error" })).toBe("failed")
  expect(Task.stateOf({ kind: "job", status: "cancelled" })).toBe("cancelled")
  expect(Task.stateOf({ kind: "shell", status: "exited" })).toBe("completed")
  expect(Task.stateOf({ kind: "shell", status: "exited", exit: 2 })).toBe("failed")
  expect(Task.stateOf({ kind: "shell", status: "timeout" })).toBe("failed")
  expect(Task.stateOf({ kind: "shell", status: "killed" })).toBe("cancelled")
  expect(Task.stateOf({ kind: "terminal", status: "exited" })).toBe("completed")
  expect(Task.stateOf({ kind: "terminal", status: "exited", exitCode: 1 })).toBe("failed")
  expect(Task.stateOf({ kind: "enqueued" })).toBe("queued")
  expect(Task.stateOf({ kind: "claim" })).toBe("unknown")
})

test("normalization never rewrites a terminal state and never downgrades running work", () => {
  expect(Task.normalize("running", "queued")).toBe("running")
  expect(Task.normalize("running", "unknown")).toBe("running")
  expect(Task.normalize("queued", "running")).toBe("running")
  expect(Task.normalize("completed", "failed")).toBe("completed")
  expect(Task.normalize("failed", "completed")).toBe("failed")
  expect(Task.normalize("cancelled", "running")).toBe("cancelled")
  expect(Task.normalize(undefined, "unknown")).toBe("unknown")
  expect(Task.normalize("failed", undefined)).toBe("failed")
})

test("work leaving the queue drops its waiting progress", () => {
  const queued = seed(
    Task.fromSession(session(), { at, queued: true, progress: { kind: "queued", label: "Waiting for a turn", at } }),
  )
  expect(queued[0].state).toBe("queued")

  const started = Task.apply(
    queued,
    required(Task.fromEvent({ type: "session.execution.started", created: at + 1_000, data: { sessionID: "ses_task" } }, { owned: true })),
  )
  expect(started[0]).toMatchObject({ state: "running", startedAt: at + 1_000, actions: { open: true, cancel: true } })
  expect(started[0].progress).toBeUndefined()
})

// ---------------------------------------------------------------------------------------------
// Events

test("execution events settle a task and carry its error", () => {
  let rows = seed(
    required(
      Task.fromEvent({ type: "session.execution.started", created: at, data: { sessionID: "ses_task" } }, {
        projectID,
        projectV2ID,
        owned: true,
      }),
    ),
  )
  rows = Task.apply(
    rows,
    required(
      Task.fromEvent(
        {
          type: "session.execution.failed",
          created: at + 2_000,
          data: { sessionID: "ses_task", error: { type: "provider.error", message: "The model refused the request" } },
        },
        { projectID },
      ),
    ),
  )
  expect(rows[0]).toMatchObject({
    state: "failed",
    completedAt: at + 2_000,
    error: { type: "provider.error", message: "The model refused the request", redacted: false },
    actions: { open: true, cancel: false },
  })
})

test("a duplicate observation returns the same rows and the same array", () => {
  const start = required(
    Task.fromEvent({ type: "session.execution.started", created: at, data: { sessionID: "ses_task" } }, {
      projectID,
      owned: true,
    }),
  )
  const rows = Task.apply([], start)
  expect(Task.apply(rows, start)).toBe(rows)

  const shell = Task.apply([], Task.fromShell(shellInfo(), { at, projectID }))
  expect(Task.apply(shell, Task.fromShell(shellInfo(), { at, projectID }))).toBe(shell)

  const exited = required(
    Task.fromEvent({ type: "shell.exited", created: at + 500, data: { id: "sh_task", status: "exited", exit: 0 } }, {
      projectID,
    }),
  )
  const settled = Task.apply(shell, exited)
  expect(Task.apply(settled, exited)).toBe(settled)
})

test("out-of-order events cannot move a task backwards", () => {
  let rows = seed(
    required(
      Task.fromEvent({ type: "session.execution.started", created: at, data: { sessionID: "ses_task" } }, {
        projectID,
        owned: true,
      }),
    ),
  )
  rows = Task.apply(
    rows,
    required(
      Task.fromEvent(
        { type: "session.execution.failed", created: at + 1_000, data: { sessionID: "ses_task", error: { type: "tool", message: "boom" } } },
        { projectID },
      ),
    ),
  )
  expect(rows[0].state).toBe("failed")

  // Delivered late: an earlier success than the recorded failure.
  const early = Task.apply(
    rows,
    required(Task.fromEvent({ type: "session.execution.succeeded", created: at + 900, data: { sessionID: "ses_task" } }, { projectID })),
  )
  expect(early).toBe(rows)

  // Delivered late: a later success that must not overwrite the recorded failure or its time.
  const late = Task.apply(
    rows,
    required(
      Task.fromEvent({ type: "session.execution.succeeded", created: at + 5_000, data: { sessionID: "ses_task" } }, { projectID }),
    ),
  )
  expect(late[0]).toMatchObject({ state: "failed", completedAt: at + 1_000 })
})

test("an event that cannot place a task creates no row", () => {
  const orphan = required(
    Task.fromEvent({ type: "session.execution.interrupted", created: at, data: { sessionID: "ses_task", reason: "user" } }),
  )
  expect(Task.apply([], orphan)).toEqual([])

  const placed = Task.apply([], { ...orphan, projectID })
  expect(placed[0]).toMatchObject({ state: "cancelled", completedAt: at, projectID })
})

// ---------------------------------------------------------------------------------------------
// Metadata gaps

test("missing metadata never blocks the row and never invents a time", () => {
  const untitled = seed(Task.fromSession(session({ title: undefined, projectV2ID: undefined }), { at, running: true }))
  expect(untitled[0]).toMatchObject({ title: "ses_task", state: "running" })
  expect(untitled[0].startedAt).toBeUndefined()
  expect(untitled[0].projectV2ID).toBeUndefined()

  // A session with neither a live drain nor an outcome is unknown, not failed.
  const unknown = seed(Task.fromSession(session({ outcome: undefined }), { at }))
  expect(unknown[0].state).toBe("unknown")
  expect(unknown[0].actions).toEqual({ open: true, cancel: false })

  // A shell with no session attribution cannot open a conversation.
  const detached = seed(
    Task.fromShell(shellInfo({ metadata: {} }), { at, projectID }),
  )
  expect(detached[0].conversationID).toBeUndefined()
  expect(detached[0].actions.open).toBe(false)
})

// ---------------------------------------------------------------------------------------------
// Redaction

test("error summaries drop credentials, stay on one line and are bounded", () => {
  const summary = Task.summarize({
    type: "provider.error",
    message: "Authorization: Bearer sk-abc1234567890abcdefghij\nsecond line with details",
  })
  expect(summary.type).toBe("provider.error")
  expect(summary.message).not.toContain("abc1234567890")
  expect(summary.message).not.toContain("\n")
  expect(summary.redacted).toBe(true)

  const url = Task.summarize({ type: "fetch", message: "GET https://user:pass@example.com/data failed" })
  expect(url.message).not.toContain("user:pass")
  expect(url.redacted).toBe(true)

  const plain = Task.summarize({ type: "job", message: "Command failed: exit 1" })
  expect(plain).toEqual({ type: "job", message: "Command failed: exit 1", redacted: false })

  const long = Task.summarize({ type: "job", message: "x".repeat(900) })
  expect(long.message.length).toBeLessThanOrEqual(500)
  expect(long.message.endsWith("…")).toBe(true)
})

test("a redacted error reaches the row, and only a failed row keeps one", () => {
  const rows = seed(
    required(
      Task.fromEvent(
        {
          type: "session.execution.failed",
          created: at,
          data: { sessionID: "ses_task", error: { type: "provider.error", message: "api_key=abcdef1234567890abcdef" } },
        },
        { projectID },
      ),
    ),
  )
  expect(rows[0].error).toMatchObject({ redacted: true })
  expect(rows[0].error?.message).not.toContain("abcdef1234567890abcdef")

  const recovered = Task.apply(
    rows,
    required(Task.fromEvent({ type: "session.execution.started", created: at + 1_000, data: { sessionID: "ses_task" } })),
  )
  expect(recovered[0].state).toBe("running")
  expect(recovered[0].error).toBeUndefined()
})

// ---------------------------------------------------------------------------------------------
// Ordering and retention

test("ordering is deterministic and groups active work first", () => {
  const rows = [
    ...repeated("conversation", 2, "completed", at),
    ...repeated("shell", 2, "running", at - 10),
    ...repeated("subagent", 2, "failed", at - 20),
  ]
  const ordered = Task.order(rows).map((row) => String(row.id))
  expect(ordered).toEqual(["shell_001", "shell_000", "subagent_001", "subagent_000", "conversation_001", "conversation_000"])
  expect(Task.order([...rows].reverse()).map((row) => String(row.id))).toEqual(ordered)

  // Same state and same time: the ID breaks the tie, whatever the input order.
  const twin = seed({ id: Task.id("ses_aaa"), type: "conversation", at, projectID, state: "completed", completedAt: at })
  const twinOther = seed({ id: Task.id("ses_zzz"), type: "conversation", at, projectID, state: "completed", completedAt: at })
  expect(Task.order([...twinOther, ...twin]).map((row) => String(row.id))).toEqual(["ses_aaa", "ses_zzz"])
})

test("history is bounded per outcome while active work is always kept", () => {
  const rows = [
    ...repeated("conversation", 40, "completed", at),
    ...repeated("shell", 30, "failed", at),
    ...repeated("subagent", 2, "running", at),
  ]
  const retained = Task.retain(rows, { completed: 5, failed: 3 })
  expect(retained.truncated).toBe(true)
  expect(retained.rows.filter((row) => row.state === "running")).toHaveLength(2)
  expect(retained.rows.filter((row) => row.state === "completed").map((row) => String(row.id))).toEqual([
    "conversation_039",
    "conversation_038",
    "conversation_037",
    "conversation_036",
    "conversation_035",
  ])
  expect(retained.rows.filter((row) => row.state === "failed").map((row) => String(row.id))).toEqual([
    "shell_029",
    "shell_028",
    "shell_027",
  ])

  const complete = Task.retain(rows, { completed: 40, failed: 30 })
  expect(complete.truncated).toBe(false)
  expect(complete.rows).toHaveLength(72)
})

test("a snapshot is bounded, ordered and records its own time", () => {
  const rows = [
    ...repeated("conversation", 3, "completed", at),
    ...repeated("shell", 1, "running", at),
  ]
  const snapshot = Task.snapshot(rows, at + 1_000, { completed: 1, failed: 1 })
  expect(snapshot.at).toBe(at + 1_000)
  expect(snapshot.truncated).toBe(true)
  expect(snapshot.rows.map((row) => String(row.id))).toEqual(["shell_000", "conversation_002"])
})

test("retiring a deleted source removes exactly its row", () => {
  const rows = [
    ...seed({ id: Task.id("sh_gone"), type: "shell", at, projectID, state: "running", startedAt: at }),
    ...seed({ id: Task.id("sh_kept"), type: "shell", at, projectID, state: "running", startedAt: at }),
  ]
  expect(Task.retire(rows, Task.id("sh_gone")).map((row) => String(row.id))).toEqual(["sh_kept"])
  expect(Task.retire(rows, Task.id("sh_missing"))).toBe(rows)
})
