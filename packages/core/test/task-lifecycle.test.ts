import { describe, expect } from "bun:test"
import { DateTime, Effect, Ref } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AbsolutePath } from "@openbots/core/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { SessionTable } from "@openbots/core/session/sql"
import { TaskProjection } from "@openbots/core/task"
import { Project } from "@openbots/schema/project"
import { Pty } from "@openbots/schema/pty"
import { Session } from "@openbots/schema/session"
import { SessionEvent } from "@openbots/schema/session-event"
import { SessionMessage } from "@openbots/schema/session-message"
import { Shell } from "@openbots/schema/shell"
import { Task } from "@openbots/schema/task"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, TaskProjection.node])),
)

const projectID = Project.ID.make("project_task")
const directory = AbsolutePath.make("/project")

type Fixture = {
  readonly id: string
  readonly parentID?: string
  readonly title?: string
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly idle?: number
}

const addSession = (input: Fixture) =>
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    yield* db
      .insert(ProjectTable)
      .values({
        id: projectID,
        worktree: directory,
        sandboxes: [],
        time_created: 1_000,
        time_updated: 1_000,
        time_active: 1_000,
      })
      .onConflictDoNothing()
      .run()
    const sessionID = Session.ID.make(input.id)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: projectID,
        parent_id: input.parentID === undefined ? undefined : Session.ID.make(input.parentID),
        directory,
        slug: input.id,
        version: "2",
        title: input.title,
        idle_outcome: input.outcome,
        time_idle: input.idle,
        time_created: 1_000,
        time_updated: 1_000,
      })
      .run()
    return sessionID
  })

const row = (snapshot: Task.Snapshot, id: string) => snapshot.rows.find((entry) => String(entry.id) === id)

/** Reads until the projection reflects the expectation; the bus delivers through a stream. */
const waitFor = <A>(read: Effect.Effect<A>, done: (value: A) => boolean) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 250; attempt++) {
      const value = yield* read
      if (done(value)) return value
      yield* Effect.sleep("2 millis")
    }
    return yield* read
  })

const waitForRow = (projection: TaskProjection.Interface, id: string, state: Task.State) =>
  waitFor(projection.snapshot, (snapshot) => row(snapshot, id)?.state === state)

const session = (input: Fixture & { readonly at: number }) =>
  Task.fromSession(
    {
      id: input.id,
      parentID: input.parentID,
      projectID,
      title: input.title,
      time: {},
    },
    { at: input.at, state: "completed" },
  )

describe("TaskProjection", () => {
  it.live("queues admitted work, promotes it to running and completes it", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.InboxEnqueued, {
        sessionID,
        inboxID: SessionMessage.ID.create(),
        item: { type: "synthetic", payload: { text: "Continue" }, delivery: "queue" },
      })
      const queued = yield* waitForRow(projection, "ses_agent", "queued")
      expect(row(queued, "ses_agent")).toMatchObject({
        type: "conversation",
        title: "Fix the release",
        projectID,
        conversationID: "ses_agent",
        target: { kind: "session", sessionID: "ses_agent" },
        actions: { open: true, cancel: false },
      })

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      const running = yield* waitForRow(projection, "ses_agent", "running")
      const started = row(running, "ses_agent")
      expect(started?.startedAt).toBeGreaterThan(0)
      expect(started?.actions).toEqual({ open: true, cancel: true })

      yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID })
      const completed = yield* waitForRow(projection, "ses_agent", "completed")
      expect(row(completed, "ses_agent")?.completedAt).toBeGreaterThanOrEqual(started?.startedAt ?? 0)
      expect(row(completed, "ses_agent")?.actions).toEqual({ open: true, cancel: false })
      expect(completed.rows).toHaveLength(1)

      yield* unsubscribe
    }),
  )

  it.live("projects a child session as a subagent task linked to its parent", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const parentID = yield* addSession({ id: "ses_parent", title: "Build the release" })
      const childID = yield* addSession({ id: "ses_child", parentID: "ses_parent", title: "Explore the repo" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID: parentID })
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID: childID })
      const running = yield* waitForRow(projection, "ses_child", "running")

      expect(row(running, "ses_parent")).toMatchObject({ type: "conversation" })
      expect(row(running, "ses_child")).toMatchObject({
        type: "subagent",
        parentTaskID: "ses_parent",
        conversationID: "ses_child",
        target: { kind: "session", sessionID: "ses_child" },
        actions: { open: true, cancel: true },
      })
      expect(running.rows).toHaveLength(2)

      yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID: childID })
      yield* waitForRow(projection, "ses_child", "completed")
      yield* unsubscribe
    }),
  )

  it.live("projects a terminal and keeps its exit status", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(Pty.Event.Created, {
        info: {
          id: Pty.ID.ascending("pty_task"),
          title: "zsh",
          command: "zsh",
          args: [],
          cwd: "/project",
          status: "running",
          pid: 4_242,
        },
      })
      const running = yield* waitForRow(projection, "pty_task", "running")
      expect(row(running, "pty_task")).toMatchObject({
        type: "terminal",
        title: "zsh",
        projectID,
        target: { kind: "terminal", ptyID: "pty_task" },
        actions: { open: false, cancel: false },
      })

      yield* bus.publish(Pty.Event.Exited, { id: Pty.ID.ascending("pty_task"), exitCode: 130 })
      const failed = yield* waitForRow(projection, "pty_task", "failed")
      expect(row(failed, "pty_task")?.completedAt).toBeGreaterThan(0)
      yield* unsubscribe
    }),
  )

  it.live("attributes a background shell to its conversation and settles on exit", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(Shell.Event.Created, {
        info: {
          id: Shell.ID.ascending("sh_task"),
          status: "running",
          command: "bun run build",
          cwd: "/project",
          shell: "bash",
          file: "/tmp/sh_task.log",
          metadata: { sessionID: "ses_agent" },
          time: { started: 1_000 },
        },
      })
      const running = yield* waitForRow(projection, "sh_task", "running")
      expect(row(running, "sh_task")).toMatchObject({
        type: "shell",
        title: "bun run build",
        conversationID: "ses_agent",
        target: { kind: "shell", shellID: "sh_task" },
        actions: { open: true, cancel: false },
      })

      yield* bus.publish(Shell.Event.Exited, { id: Shell.ID.ascending("sh_task"), status: "exited", exit: 0 })
      yield* waitForRow(projection, "sh_task", "completed")
      yield* unsubscribe
    }),
  )

  it.live("records a failure with a safe error summary", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.Execution.Failed, {
        sessionID,
        error: { type: "provider.error", message: "The model refused the request" },
      })
      const failed = yield* waitForRow(projection, "ses_agent", "failed")
      expect(row(failed, "ses_agent")?.error).toEqual({
        type: "provider.error",
        message: "The model refused the request",
        redacted: false,
      })
      expect(row(failed, "ses_agent")?.actions).toEqual({ open: true, cancel: false })
      yield* unsubscribe
    }),
  )

  it.live("redacts credentials in a failure before they reach a row", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.Execution.Failed, {
        sessionID,
        error: {
          type: "provider.error",
          message: "Authorization: Bearer sk-abc1234567890abcdefghij\nsecond line",
        },
      })
      const failed = yield* waitForRow(projection, "ses_agent", "failed")
      expect(row(failed, "ses_agent")?.error?.redacted).toBe(true)
      expect(row(failed, "ses_agent")?.error?.message).not.toContain("abc1234567890")
      expect(row(failed, "ses_agent")?.error?.message).not.toContain("\n")
      yield* unsubscribe
    }),
  )

  it.live("cancels a task without offering a cancel action", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* waitForRow(projection, "ses_agent", "running")
      yield* bus.publish(SessionEvent.Execution.Interrupted, { sessionID, reason: "user" })
      const cancelled = yield* waitForRow(projection, "ses_agent", "cancelled")
      expect(row(cancelled, "ses_agent")?.actions).toEqual({ open: true, cancel: false })
      yield* unsubscribe
    }),
  )

  it.live("collapses a duplicate observation without notifying again", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const notifications = yield* Ref.make(0)
      const unsubscribe = yield* projection.subscribe(() => Ref.update(notifications, (count) => count + 1))

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* waitForRow(projection, "ses_agent", "running")
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* Effect.sleep("20 millis")

      const snapshot = yield* projection.snapshot
      expect(snapshot.rows).toHaveLength(1)
      expect(row(snapshot, "ses_agent")?.state).toBe("running")
      expect(yield* Ref.get(notifications)).toBe(1)
      yield* unsubscribe
    }),
  )

  it.live("ignores an event older than the row it would change", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      // A row completed further in the future than any event this server can publish.
      const future = Date.now() + 60_000
      const [completed] = Task.apply([], session({ id: "ses_agent", at: future }))
      yield* projection.seed([completed])
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* Effect.sleep("20 millis")

      const snapshot = yield* projection.snapshot
      expect(row(snapshot, "ses_agent")?.state).toBe("completed")
      expect(row(snapshot, "ses_agent")?.completedAt).toBe(future)
      yield* unsubscribe
    }),
  )

  it.live("drops a task whose source was deleted", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* waitForRow(projection, "ses_agent", "running")
      yield* bus.publish(SessionEvent.Deleted, { sessionID })
      const empty = yield* waitFor(projection.snapshot, (snapshot) => snapshot.rows.length === 0)
      expect(empty.rows).toEqual([])
      yield* unsubscribe
    }),
  )

  it.live("creates no row for a source it cannot place", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      yield* addSession({ id: "ses_agent", title: "Fix the release" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* bus.publish(Shell.Event.Created, {
        info: {
          id: Shell.ID.ascending("sh_orphan"),
          status: "running",
          command: "bun run build",
          cwd: "/project",
          shell: "bash",
          file: "/tmp/sh_orphan.log",
          metadata: {},
          time: { started: 1_000 },
        },
      })
      yield* bus.publish(Pty.Event.Created, {
        info: {
          id: Pty.ID.ascending("pty_orphan"),
          title: "zsh",
          command: "zsh",
          args: [],
          cwd: "/elsewhere",
          status: "running",
          pid: 4_242,
        },
      })
      yield* Effect.sleep("20 millis")
      expect((yield* projection.snapshot).rows).toEqual([])
      yield* unsubscribe
    }),
  )

  it.live("keeps active work and bounds completed and failed history", () =>
    Effect.gen(function* () {
      const projection = yield* TaskProjection.Service
      const completed = Array.from({ length: 28 }, (_, index) =>
        Task.apply([], session({ id: `ses_done_${index}`, at: 1_000 + index }))[0],
      )
      const failed = Array.from({ length: 4 }, (_, index) =>
        Task.apply(
          [],
          Task.fromSession(
            { id: `ses_failed_${index}`, projectID, title: `Failed ${index}`, time: {} },
            { at: 2_000 + index, state: "failed", error: { type: "provider.error", message: "boom" } },
          ),
        )[0],
      )
      const running = Task.apply(
        [],
        Task.fromSession({ id: "ses_running", projectID, title: "Running", time: {} }, { at: 3_000, state: "running" }),
      )[0]

      yield* projection.seed([...completed, ...failed, running])
      const snapshot = yield* projection.snapshot

      expect(snapshot.rows.filter((entry) => entry.state === "running")).toHaveLength(1)
      expect(snapshot.rows.filter((entry) => entry.state === "failed")).toHaveLength(4)
      expect(snapshot.rows.filter((entry) => entry.state === "completed")).toHaveLength(25)
      expect(snapshot.truncated).toBe(true)
      expect(row(snapshot, "ses_done_27")).toBeDefined()
      expect(row(snapshot, "ses_done_0")).toBeUndefined()
    }),
  )

  it.live("notifies every subscriber and stops the bus subscription with the last one", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const first = yield* addSession({ id: "ses_first", title: "First" })
      const second = yield* addSession({ id: "ses_second", title: "Second" })
      const third = yield* addSession({ id: "ses_third", title: "Third" })

      const left = yield* Ref.make(0)
      const right = yield* Ref.make(0)
      const leaveLeft = yield* projection.subscribe(() => Ref.update(left, (count) => count + 1))
      const leaveRight = yield* projection.subscribe(() => Ref.update(right, (count) => count + 1))

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID: first })
      yield* waitForRow(projection, "ses_first", "running")
      expect(yield* Ref.get(left)).toBe(1)
      expect(yield* Ref.get(right)).toBe(1)

      yield* leaveLeft
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID: second })
      yield* waitForRow(projection, "ses_second", "running")
      expect(yield* Ref.get(left)).toBe(1)
      expect(yield* Ref.get(right)).toBe(2)

      yield* leaveRight
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID: third })
      yield* Effect.sleep("30 millis")
      expect(row(yield* projection.snapshot, "ses_third")).toBeUndefined()
    }),
  )

  it.live("applies concurrent updates from independent tasks without mixing them", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const first = yield* addSession({ id: "ses_one", title: "One" })
      const second = yield* addSession({ id: "ses_two", title: "Two" })
      const third = yield* addSession({ id: "ses_three", title: "Three" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      yield* Effect.forEach([first, second, third], (sessionID) =>
        bus.publish(SessionEvent.Execution.Started, { sessionID }),
      { discard: true })
      const running = yield* waitFor(projection.snapshot, (snapshot) => snapshot.rows.length === 3)
      expect(running.rows.every((entry) => entry.state === "running")).toBe(true)

      yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID: second })
      yield* bus.publish(SessionEvent.Execution.Failed, {
        sessionID: third,
        error: { type: "provider.error", message: "rate limited" },
      })
      const settled = yield* waitFor(
        projection.snapshot,
        (snapshot) => row(snapshot, "ses_two")?.state === "completed" && row(snapshot, "ses_three")?.state === "failed",
      )
      expect(row(settled, "ses_one")?.state).toBe("running")
      expect(row(settled, "ses_two")?.state).toBe("completed")
      expect(row(settled, "ses_three")?.error?.message).toBe("rate limited")
      expect(settled.rows).toHaveLength(3)
      yield* unsubscribe
    }),
  )

  it.live("settles a task whose events arrive after the first seed", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_late", title: "Late" })
      const unsubscribe = yield* projection.subscribe(() => Effect.void)

      // The row exists before any event: the projection seeded it from the stored session.
      const [seeded] = Task.apply([], Task.fromSession({ id: "ses_late", projectID, title: "Late", time: {} }, { at: Date.now() }))
      yield* projection.seed([seeded])
      expect(row(yield* projection.snapshot, "ses_late")?.state).toBe("unknown")

      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID })
      const settled = yield* waitForRow(projection, "ses_late", "completed")
      expect(row(settled, "ses_late")?.completedAt).toBeGreaterThan(0)
      expect(settled.rows).toHaveLength(1)
      yield* unsubscribe
    }),
  )

  it.live("recovers after the consumer disconnects by seeding the resumed snapshot", () =>
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const projection = yield* TaskProjection.Service
      const sessionID = yield* addSession({ id: "ses_resume", title: "Resume" })

      const first = yield* projection.subscribe(() => Effect.void)
      yield* bus.publish(SessionEvent.Execution.Started, { sessionID })
      yield* waitForRow(projection, "ses_resume", "running")
      yield* first

      // While nobody is subscribed the stream is stopped; the event is not buffered.
      yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID })
      yield* Effect.sleep("30 millis")
      expect(row(yield* projection.snapshot, "ses_resume")?.state).toBe("running")

      // A reconnecting consumer reads the current server state and seeds it.
      const second = yield* projection.subscribe(() => Effect.void)
      const [stored] = Task.apply(
        [],
        Task.fromSession(
          { id: "ses_resume", projectID, title: "Resume", outcome: "succeeded", time: { idle: DateTime.makeUnsafe(Date.now()) } },
          { at: Date.now() },
        ),
      )
      yield* projection.seed([stored])
      expect(row(yield* projection.snapshot, "ses_resume")?.state).toBe("completed")
      yield* second
    }),
  )
})
