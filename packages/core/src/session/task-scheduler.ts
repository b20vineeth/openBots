export * as TaskScheduler from "./task-scheduler.js"

import { Cause, Clock, Data, Deferred, Effect, Exit, Fiber, Option, Queue, Ref, Scope } from "effect"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { TaskReport } from "@openbots/schema/task-report"
import { TaskResult } from "@openbots/schema/task-result"
import { Agent } from "../agent.js"
import { Job } from "../job.js"
import { Project } from "../project.js"
import { Session } from "../session.js"
import { PlanSummary } from "./plan-summary.js"
import { SubagentJob } from "./subagent-job.js"
import { TaskContext } from "./task-context.js"
import { WorkspaceGate } from "./workspace-gate.js"

/**
 * Runs one task plan as a dependency graph.
 *
 * The scheduler owns only ordering and lifecycle: a task starts once every dependency
 * completed, and a task whose dependency failed, was cancelled, or was skipped never runs.
 * Each task's real work is injected through `spawn`, which is what keeps this reusable — the
 * live adapter runs it as a child Session through the existing SubagentJob path, and the
 * concurrency governor bounds how many of those children actually run at once.
 *
 * Plan state is in memory for the lifetime of the run. A process that dies mid-plan leaves
 * the durable child Sessions and their jobs behind, which the existing restart recovery
 * resumes individually; the graph itself is not restored.
 */

/** Structured evidence a runner reports, on top of the outcome itself. */
export interface Report {
  readonly evidence?: readonly TaskResult.Evidence[]
  readonly changedFiles?: readonly string[]
  readonly warnings?: readonly string[]
}

/** What one task's runner reported. A task may end without a session, e.g. a local action. */
export type Outcome = Report &
  (
    | { readonly state: "completed"; readonly output?: string }
    | { readonly state: "failed"; readonly error: string }
    | { readonly state: "cancelled"; readonly error?: string }
  )

export interface SpawnInput {
  readonly plan: TaskPlan.Plan
  readonly task: TaskPlan.Task
  readonly parentSessionID: Session.ID
  /**
   * Results of the tasks this task depends on, in declared order. The runner decides what
   * the task is told; the scheduler only passes results the graph already settled.
   */
  readonly dependencies: readonly TaskResult.Result[]
  /** The workspace hold this task's child runs inside, so its tools do not wait on it. */
  readonly owner: string
  /** An approved investigation correction that applies only to this attempt. */
  readonly correction?: string
}

export interface Spawned {
  /** The child Session running the task, when the runner creates one. */
  readonly sessionID?: Session.ID
  /** The project the task ran in, so its result can never be shared outside that project. */
  readonly projectID?: Project.ID
  /** Resolves once the task's agent is done. Interruption means it was cancelled. */
  readonly outcome: Effect.Effect<Outcome>
  /**
   * Stops the task. Best effort, idempotent, and safe to call after it settled.
   *
   * A spawn that is interrupted before it returns must clean up after itself: the scheduler
   * cannot stop work it was never handed.
   */
  readonly cancel: Effect.Effect<void>
}

export interface TaskState {
  readonly task: TaskPlan.Task
  readonly status: TaskPlan.Status
  /** What the task does to the workspace, which decides whether it ran beside other work. */
  readonly mutation: TaskPlan.Mutation
  readonly sessionID?: Session.ID
  readonly output?: string
  readonly error?: string
  /** Why the task is where it is, such as the dependency that blocked it. */
  readonly reason?: string
  readonly startedAt?: number
  readonly completedAt?: number
  /** Which attempt was running, or the last one that ran. */
  readonly attempts?: number
  /** Files another task changed while this one was running. */
  readonly conflicts?: readonly TaskResult.Conflict[]
  /** The bounded, redacted envelope a dependent task receives. */
  readonly result?: TaskResult.Result
}

export interface PlanState {
  /** `pending` while the run is still going. */
  readonly state: "pending" | "completed" | "failed" | "cancelled"
  readonly planID: TaskPlan.ID
  readonly tasks: readonly TaskState[]
  /**
   * Overlapping changes across the run. A `completed` plan with conflicts is not safe to
   * integrate without checking the files named here.
   */
  readonly conflicts: readonly {
    readonly task: TaskPlan.TaskID
    readonly file: string
    readonly other: TaskPlan.TaskID
  }[]
  readonly startedAt: number
  readonly completedAt?: number
  /** Whether a person paused the plan, so nothing new is admitted. */
  readonly paused: boolean
}

export interface WaitOptions {
  /** Milliseconds. A wait that exceeds it fails instead of hanging forever. */
  readonly timeout?: number
}

export class InvalidPlan extends Data.TaggedError("TaskScheduler.InvalidPlan")<{
  readonly planID: TaskPlan.ID
  readonly issues: readonly TaskPlan.Issue[]
}> {}

export class UnknownTask extends Data.TaggedError("TaskScheduler.UnknownTask")<{
  readonly planID: TaskPlan.ID
  readonly task: TaskPlan.TaskID
}> {}

export class WaitTimeout extends Data.TaggedError("TaskScheduler.WaitTimeout")<{
  readonly planID: TaskPlan.ID
  /** Tasks that had not settled when the wait expired. */
  readonly waiting: readonly TaskPlan.TaskID[]
}> {}

export class ControlRejected extends Data.TaggedError("TaskScheduler.ControlRejected")<{
  readonly planID: TaskPlan.ID
  readonly task?: TaskPlan.TaskID
  readonly action: TaskPlan.Control
  readonly status?: TaskPlan.Status
  readonly message: string
}> {}

export class RevisionRejected extends Data.TaggedError("TaskScheduler.RevisionRejected")<{
  readonly planID: TaskPlan.ID
  /** Tasks the edit would touch while they are running or already finished. */
  readonly tasks?: readonly TaskPlan.TaskID[]
  readonly issues?: readonly TaskPlan.Issue[]
  readonly message: string
}> {}

export interface Run {
  readonly planID: TaskPlan.ID
  /** Current graph state; never fails and never waits. */
  readonly snapshot: Effect.Effect<PlanState>
  /** Settles when one task reaches a terminal status. */
  readonly awaitTask: (
    task: TaskPlan.TaskID,
    options?: WaitOptions,
  ) => Effect.Effect<TaskState, UnknownTask | WaitTimeout>
  /** Settles when every listed task is terminal. */
  readonly awaitTasks: (
    tasks: readonly TaskPlan.TaskID[],
    options?: WaitOptions,
  ) => Effect.Effect<readonly TaskState[], UnknownTask | WaitTimeout>
  /** Settles when a task and every task it depends on, directly or transitively, are terminal. */
  readonly awaitGroup: (
    task: TaskPlan.TaskID,
    options?: WaitOptions,
  ) => Effect.Effect<readonly TaskState[], UnknownTask | WaitTimeout>
  readonly awaitAll: (options?: WaitOptions) => Effect.Effect<PlanState, WaitTimeout>
  /** Cancels a task that has not settled, and skips whatever depended on it. Returns whether it changed. */
  readonly cancel: (task: TaskPlan.TaskID) => Effect.Effect<boolean, UnknownTask>
  /** Cancels every running and queued task assigned to one agent. Returns how many it stopped. */
  readonly cancelAgent: (agent: Agent.ID) => Effect.Effect<number>
  /** Cancels the whole plan: every task that has not settled becomes cancelled. */
  readonly cancelAll: Effect.Effect<boolean>
  /** The final plan state, once every task has settled. Never fails. */
  readonly result: Effect.Effect<PlanState>
  /** Every settled task folded into one answer, for the main agent to repeat. */
  readonly report: Effect.Effect<TaskReport.Report>
  /**
   * Applies one person control. Omitting `task` controls the whole plan. The scheduler is the
   * only authority on whether an action applies; a rejected action changes nothing.
   */
  readonly control: (input: ControlInput) => Effect.Effect<ControlResult, UnknownTask | ControlRejected>
  /**
   * Applies a plan revision. Every operation is checked against the live graph first: work that
   * is running or already finished cannot have its instructions rewritten, and a graph that
   * fails validation changes nothing.
   */
  readonly revise: (
    operations: readonly TaskPlanRevision.Operation[],
  ) => Effect.Effect<{ readonly changed: boolean }, RevisionRejected>
}

/** One control request, as a person or the server sent it. */
export interface ControlInput {
  readonly planID: TaskPlan.ID
  readonly task?: TaskPlan.TaskID
  readonly action: TaskPlan.Control
  /** Who asked, kept in the audit trail. */
  readonly actor: string
  readonly reason?: string
  /** An approved investigation correction for this one retry; never applied to another action. */
  readonly correction?: string
}

export interface ControlResult {
  readonly changed: boolean
  /** The status the task is in after the action, when it named a task. */
  readonly status?: TaskPlan.Status
}

/** One recorded task state change, handed to `StartInput.record`. */
export interface Recorded {
  readonly task: TaskPlan.TaskID
  readonly status: TaskPlan.Status
  /** Why the task is where it is, such as the dependency that blocked it. */
  readonly reason?: string
  readonly error?: string
  /** The child Session running the task, when the runner created one. */
  readonly sessionID?: Session.ID
  readonly attempts?: number
  readonly startedAt?: number
  readonly completedAt?: number
  readonly result?: TaskResult.Result
}

export interface StartInput<R> {
  readonly plan: TaskPlan.Plan
  readonly parentSessionID: Session.ID
  /**
   * The workspace the plan's tasks read and change. Mutating tasks hold it exclusively for
   * the duration of their run, so two of them never write the same tree at once.
   */
  readonly workspace: string
  readonly spawn: (input: SpawnInput) => Effect.Effect<Spawned, unknown, R>
  /** Rejects plans above this task count before anything is dispatched. */
  readonly maxTasks?: number
  /**
   * Limits for work that may legitimately be long, so nothing is cut short by a default.
   *
   * `task` is how long one attempt may run before it is stopped and settled as failed.
   * `wait` is the default for barriers that collect results, so a caller that does not pass
   * its own deadline still cannot wait forever. Omitted means no limit.
   */
  readonly timeout?: { readonly task?: number; readonly wait?: number }
  /**
   * What a previous process already knew about this plan, as returned by `snapshot` before it
   * stopped. A task that finished is never run again; a task that had started is settled as
   * `interrupted` rather than repeated, because nobody verified what it left behind. Only
   * tasks that never started are dispatched, which is what makes a restart safe.
   */
  readonly resume?: readonly TaskState[]
  /**
   * Persists each task state change. The scheduler owns ordering and lifecycle, never storage:
   * the caller decides how a change is recorded, and a recording failure is logged rather than
   * allowed to stop work that already happened.
   */
  readonly record?: (change: Recorded) => Effect.Effect<void>
  /**
   * Total attempts for a read-only task whose run failed, including the first. Tasks that
   * write, build, run Git, or call outside the workspace are never retried: their first
   * attempt may already have had an effect nobody verified.
   */
  readonly retry?: { readonly attempts?: number }
}

type Settlement = Extract<TaskPlan.Status, "completed" | "failed" | "cancelled" | "skipped" | "interrupted">

type Detail = {
  readonly sessionID?: Session.ID
  readonly projectID?: Project.ID
  readonly output?: string
  readonly error?: string
  readonly reason?: string
  readonly evidence?: readonly TaskResult.Evidence[]
  readonly changedFiles?: readonly string[]
  readonly warnings?: readonly string[]
  readonly conflicts?: readonly TaskResult.Conflict[]
  readonly attempts?: number
  readonly startedAt?: number
  readonly completedAt?: number
  /** Position in the run's total order, so overlap never depends on clock resolution. */
  readonly startedOrder?: number
  readonly completedOrder?: number
  readonly result?: TaskResult.Result
}

type Entry = {
  readonly task: TaskPlan.Task
  readonly status: TaskPlan.Status
  /** Completed when the task reaches a terminal status, so barriers never poll. */
  readonly settled: Deferred.Deferred<void>
  readonly detail: Detail
}

type Handle = {
  cancel?: Effect.Effect<void>
  fiber?: Fiber.Fiber<void>
}

/**
 * Starts a plan and returns a handle immediately. The run proceeds in the caller's scope:
 * closing it interrupts the scheduler and stops the tasks it started.
 */
export const start = <R>(
  input: StartInput<R>,
): Effect.Effect<Run, InvalidPlan, Scope.Scope | R | WorkspaceGate.Service> =>
  Effect.gen(function* () {
    const issues = TaskPlan.validate(input.plan, { maxTasks: input.maxTasks })
    if (issues.length > 0) return yield* new InvalidPlan({ planID: input.plan.id, issues })

    const gate = yield* WorkspaceGate.Service
    const holder = (task: TaskPlan.TaskID) => `${input.plan.id}:${task}`
    const order = yield* Ref.make(0)
    const nextOrder = Ref.updateAndGet(order, (value) => value + 1)
    const startedAt = yield* Clock.currentTimeMillis
    const entries = yield* Ref.make(
      new Map<TaskPlan.TaskID, Entry>(
        input.plan.tasks.map((task) => [
          task.id,
          { task, status: "pending" as const, settled: Deferred.makeUnsafe<void>(), detail: {} },
        ]),
      ),
    )
    // The graph a revision can change. Everything that decides readiness or ordering reads it,
    // so applying an edit and starting work cannot disagree about which tasks exist.
    const graph = yield* Ref.make<readonly TaskPlan.Task[]>(input.plan.tasks)
    const handles = yield* Ref.make(new Map<TaskPlan.TaskID, Handle>())
    /** Approved corrections waiting for their one retry attempt. */
    const corrections = yield* Ref.make(new Map<TaskPlan.TaskID, string>())
    /** Whether a person paused the plan; no new task is admitted while it is set. */
    const planPaused = yield* Ref.make(false)
    /** Tasks a control released, waiting for the supervisor to claim and dispatch them. */
    const released = yield* Ref.make<readonly TaskPlan.TaskID[]>([])
    const ticks = yield* Queue.unbounded<void>()
    const finished = yield* Deferred.make<void>()

    const read = (task: TaskPlan.TaskID) => Ref.get(entries).pipe(Effect.map((current) => current.get(task)))

    /**
     * Hands one recorded change to the caller's writer. Recording is advisory: a failure is
     * logged and never stops or re-settles a task, because the work has already happened.
     */
    const publish = (task: TaskPlan.TaskID, status: TaskPlan.Status, detail: Detail = {}) =>
      Effect.gen(function* () {
        if (input.record === undefined) return
        const entry = yield* read(task)
        if (entry === undefined) return
        yield* input
          .record({
            task,
            status,
            ...(entry.detail.reason === undefined ? {} : { reason: entry.detail.reason }),
            ...(detail.reason === undefined ? {} : { reason: detail.reason }),
            ...(entry.detail.error === undefined ? {} : { error: entry.detail.error }),
            ...(entry.detail.sessionID === undefined ? {} : { sessionID: entry.detail.sessionID }),
            ...(entry.detail.attempts === undefined ? {} : { attempts: entry.detail.attempts }),
            ...(entry.detail.startedAt === undefined ? {} : { startedAt: entry.detail.startedAt }),
            ...(entry.detail.completedAt === undefined ? {} : { completedAt: entry.detail.completedAt }),
            ...(entry.detail.result === undefined ? {} : { result: entry.detail.result }),
          })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("task state was not recorded", { planID: input.plan.id, task, status, cause }),
            ),
          )
      })

    // Everything a previous process settled is seeded before the first dispatch, so a
    // restarted run continues the graph instead of repeating work that already happened.
    for (const previous of input.resume ?? []) {
      const entry = (yield* Ref.get(entries)).get(previous.task.id)
      if (entry === undefined) continue
      const status = resumed(previous.status)
      if (status === "pending") continue
      const detail = carried(input.plan, previous, status)
      yield* Ref.update(entries, (current) => new Map(current).set(previous.task.id, { ...entry, status, detail }))
      // A task that came back in a different state is a new durable fact too, so the store ends
      // up agreeing with what the resumed run reports instead of keeping a stale "running" row.
      if (status !== previous.status) yield* publish(previous.task.id, status, detail)
      // A seeded task is already terminal, so no barrier waits on work nobody will do.
      Deferred.doneUnsafe(entry.settled, Effect.void)
    }

    const write = (
      task: TaskPlan.TaskID,
      transition: (entry: Entry, all: ReadonlyMap<TaskPlan.TaskID, Entry>) => Entry | undefined,
    ) =>
      Ref.modify(entries, (current) => {
        const entry = current.get(task)
        if (entry === undefined) return [false, current]
        const next = transition(entry, current)
        if (next === undefined) return [false, current]
        return [true, new Map(current).set(task, next)]
      })

    /** A terminal status is final: a late or duplicated completion can never move a task again. */
    const settle = (task: TaskPlan.TaskID, status: Settlement, detail: Detail = {}) =>
      Effect.gen(function* () {
        const completedAt = yield* Clock.currentTimeMillis
        const completedOrder = yield* nextOrder
        const settled = yield* write(task, (entry, all) => {
          if (TaskPlan.Terminal.has(entry.status)) return undefined
          const merged: Detail = { ...entry.detail, ...detail, completedAt, completedOrder }
          const conflicts = overlapping(task, merged, all)
          return {
            ...entry,
            status,
            detail: {
              ...merged,
              conflicts,
              result: exchange(input.plan.id, entry.task, status, { ...merged, conflicts }),
            },
          }
        })
        if (!settled) return false
        // Hand the workspace back before anything else can observe the settlement, so a task
        // that becomes ready now is not held up by work that already finished.
        yield* gate.release({ workspace: input.workspace, owner: holder(task) }).pipe(Effect.asVoid)
        // Record before waking barriers, so a resumed run and anyone who saw the task settle
        // agree on the state that survived.
        yield* publish(task, status, detail)
        const entry = yield* read(task)
        if (entry !== undefined) Deferred.doneUnsafe(entry.settled, Effect.void)
        yield* Queue.offer(ticks, undefined)
        return true
      })

    const move = (task: TaskPlan.TaskID, status: TaskPlan.Status, detail: Detail = {}) =>
      Effect.gen(function* () {
        const changed = yield* write(task, (entry) =>
          TaskPlan.Terminal.has(entry.status)
            ? undefined
            : { ...entry, status, detail: { ...entry.detail, ...detail } },
        )
        if (changed) yield* publish(task, status, detail)
        return changed
      })

    /**
     * Parks a task in a hold a person caused. The workspace is handed back and the runner is
     * asked to stop, but the task does not settle: it is still owed work, and only an explicit
     * release puts it back into the graph.
     */
    const hold = (task: TaskPlan.TaskID, status: "paused" | "waiting_for_approval", detail: Detail = {}) =>
      Effect.gen(function* () {
        const changed = yield* write(task, (entry) =>
          TaskPlan.Terminal.has(entry.status) ? undefined : { ...entry, status, detail: { ...entry.detail, ...detail } },
        )
        if (!changed) return false
        yield* gate.release({ workspace: input.workspace, owner: holder(task) }).pipe(Effect.asVoid)
        yield* publish(task, status, detail)
        // A pause is confirmed only after the attempt is actually stopped, so the persisted hold
        // never describes a process that is still running.
        const handle = (yield* Ref.get(handles)).get(task)
        if (handle?.cancel !== undefined) yield* handle.cancel.pipe(Effect.ignore)
        if (handle?.fiber !== undefined) yield* Fiber.interrupt(handle.fiber).pipe(Effect.asVoid)
        yield* Queue.offer(ticks, undefined)
        return true
      })

    /**
     * Puts a held or settled task back into work as a fresh attempt. Only an accepted control
     * calls this; the previous attempt's error, result and session are dropped, so a retry can
     * never inherit an older attempt's outcome or approval.
     */
    const reopen = (task: TaskPlan.TaskID, status: "ready" | "waiting_for_approval", detail: Detail = {}) =>
      Effect.gen(function* () {
        const changed = yield* write(task, (entry) => ({ ...entry, status, detail }))
        if (changed) yield* publish(task, status, detail)
        return changed
      })

    /**
     * Lifts the skips this task caused, transitively.
     *
     * A retried prerequisite gets another chance, so everything that was skipped solely because
     * it waited on that task goes back to `pending`; the supervisor promotes it again once the
     * dependency really completes.
     */
    const reopenDependents = (task: TaskPlan.TaskID) =>
      Effect.gen(function* () {
        const reason = `Waiting for ${task} again.`
        const lifted = yield* Ref.modify(entries, (current) => {
          const unlocked = new Set<TaskPlan.TaskID>([task])
          const next = new Map(current)
          const reopened: TaskPlan.TaskID[] = []
          let grew = true
          while (grew) {
            grew = false
            for (const entry of current.values()) {
              if (entry.status !== "skipped") continue
              if (!entry.task.dependencies.some((dependency) => unlocked.has(dependency))) continue
              next.set(entry.task.id, { ...entry, status: "pending", detail: { ...entry.detail, reason } })
              unlocked.add(entry.task.id)
              reopened.push(entry.task.id)
              grew = true
            }
          }
          return [reopened, next]
        })
        yield* Effect.forEach(lifted, (id) => publish(id, "pending", { reason }), { discard: true })
      })

    // Teardown stops the whole graph: the scope interrupts the running fibers, then every task
    // that never reached a terminal status is marked interrupted, because nobody asked it to
    // stop and its work may be half done. A barrier never waits on a run nobody advances.
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const current = yield* Ref.get(entries)
        const open = [...current.values()].filter((entry) => !TaskPlan.Terminal.has(entry.status))
        const registered = yield* Ref.get(handles)
        yield* Effect.forEach(
          open,
          (entry) => registered.get(entry.task.id)?.cancel?.pipe(Effect.ignore) ?? Effect.void,
          { discard: true },
        )
        yield* Effect.forEach(
          open,
          (entry) => settle(entry.task.id, "interrupted", { error: "The plan stopped before the task finished." }),
          { discard: true },
        )
      }),
    )

    /** After waiting for the workspace, the task may have been cancelled; never start it then. */
    const stillOpen = (task: TaskPlan.TaskID) =>
      Effect.gen(function* () {
        const latest = yield* read(task)
        if (latest !== undefined && latest.status === "ready") return
        yield* Effect.interrupt
      })

    /**
     * Settles the attempt only while the task still owns its own outcome. A pause or an approval
     * hold stops the attempt, so the stop it produces must not overwrite the hold with a
     * cancellation: the held task is resumed by a control, not settled by the work it stopped.
     */
    const settleAttempt = (task: TaskPlan.TaskID, status: Settlement, detail: Detail) =>
      Effect.gen(function* () {
        const latest = yield* read(task)
        if (latest === undefined || (latest.status !== "running" && latest.status !== "waiting")) return false
        return yield* settle(task, status, detail)
      })

    /**
     * Watches one attempt. A configured deadline stops the runner and fails the task; a failed
     * read-only task may be repeated, because repeating it cannot have made anything worse.
     */
    const watch = (spawned: Spawned, attempt: number, attemptInput: SpawnInput): Effect.Effect<void, never, R> =>
      Effect.gen(function* () {
        const deadline = input.timeout?.task
        const watched = yield* (deadline === undefined
          ? spawned.outcome.pipe(Effect.map((value) => ({ value, timedOut: false })))
          : spawned.outcome.pipe(
              Effect.timeoutOption(deadline),
              Effect.map((value) =>
                Option.isSome(value)
                  ? { value: value.value, timedOut: false }
                  : {
                      value: { state: "failed" as const, error: `The task timed out after ${deadline} ms.` },
                      timedOut: true,
                    },
              ),
            )
        ).pipe(Effect.exit)
        if (Exit.isFailure(watched)) {
          yield* settleAttempt(attemptInput.task.id, "failed", {
            error: Cause.pretty(watched.cause),
            attempts: attempt,
          })
          return
        }
        const { value, timedOut } = watched.value
        if (timedOut) {
          // Stop what is still running before reporting, so no work outlives its deadline.
          yield* spawned.cancel.pipe(Effect.ignore)
          yield* settleAttempt(attemptInput.task.id, "failed", {
            error: value.state === "failed" ? value.error : "The task timed out.",
            attempts: attempt,
          })
          return
        }
        const total = TaskPlan.retryable(attemptInput.task) ? Math.max(1, input.retry?.attempts ?? 1) : 1
        const current = yield* read(attemptInput.task.id)
        if (value.state === "failed" && attempt < total && current?.status === "running") {
          // The failed attempt's session is abandoned, not resumed: a retry starts clean. An
          // approved correction is never reused by this automatic retry.
          const retried = yield* input
            .spawn({
              plan: attemptInput.plan,
              task: attemptInput.task,
              parentSessionID: attemptInput.parentSessionID,
              dependencies: attemptInput.dependencies,
              owner: attemptInput.owner,
            })
            .pipe(Effect.exit)
          if (Exit.isFailure(retried)) {
            yield* settle(attemptInput.task.id, "failed", { error: Cause.pretty(retried.cause), attempts: attempt })
            return
          }
          yield* Ref.update(
            handles,
            (state) => new Map(state).set(attemptInput.task.id, { cancel: retried.value.cancel }),
          )
          yield* move(attemptInput.task.id, "running", {
            attempts: attempt + 1,
            ...(retried.value.sessionID === undefined ? {} : { sessionID: retried.value.sessionID }),
          })
          return yield* watch(retried.value, attempt + 1, attemptInput)
        }
        const next = settlement(value)
        yield* settleAttempt(attemptInput.task.id, next.status, { ...next.detail, attempts: attempt })
      })

    const dispatch = (task: TaskPlan.TaskID) =>
      Effect.gen(function* () {
        const entry = yield* read(task)
        if (entry === undefined || entry.status !== "ready") return
        // A dependency is completed only after its result was recorded in the same update,
        // so what is read here is exactly what that task reported.
        const graph = yield* Ref.get(entries)
        const dependencies = entry.task.dependencies.flatMap((dependency) => {
          const result = graph.get(dependency)?.detail.result
          return result === undefined ? [] : [result]
        })
        // The correction belongs to this attempt. Taking it here means a failed automatic retry
        // cannot silently repeat an instruction that was approved only once.
        const correction = yield* Ref.modify(corrections, (current) => {
          const value = current.get(task)
          if (value === undefined) return [undefined, current]
          const next = new Map(current)
          next.delete(task)
          return [value, next]
        })
        const attemptInput: SpawnInput = {
          plan: input.plan,
          task: entry.task,
          parentSessionID: input.parentSessionID,
          dependencies,
          owner: holder(task),
          ...(correction === undefined ? {} : { correction }),
        }
        // Every task holds the workspace while it runs. A reader's hold never waits, so reads
        // overlap freely. A writer's hold waits for the readers already inside and for the
        // previous writer, so it always starts from the tree that was actually left behind.
        const release = gate.release({ workspace: input.workspace, owner: holder(task) }).pipe(Effect.asVoid)
        const hold = gate.acquire({
          workspace: input.workspace,
          owner: holder(task),
          exclusive: TaskPlan.exclusive(entry.task),
        })
        // Creating a runner is interruptible, attaching its cancel handler is not: a teardown
        // that lands between the two must not leave work nobody owns.
        yield* Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            const spawned = yield* restore(
              hold.pipe(
                Effect.andThen(Effect.suspend(() => stillOpen(task))),
                Effect.andThen(input.spawn(attemptInput)),
                // Interrupted between taking the workspace and owning a runner: hand the
                // workspace back instead of leaving it held by work that never started.
                Effect.onInterrupt(() => release),
              ),
            ).pipe(Effect.exit)
            if (Exit.isFailure(spawned)) {
              // An interrupted runner never produced work to report on; a failed one keeps its
              // error as evidence.
              const stopped = Cause.hasInterruptsOnly(spawned.cause)
              yield* release
              yield* settle(task, stopped ? "cancelled" : "failed", { error: Cause.pretty(spawned.cause) })
              return
            }
            yield* move(task, "waiting", {
              sessionID: spawned.value.sessionID,
              ...(spawned.value.projectID === undefined ? {} : { projectID: spawned.value.projectID }),
            })
            const started = yield* Clock.currentTimeMillis
            const attempt = ((yield* read(task))?.detail.attempts ?? 0) + 1
            yield* move(task, "running", { startedAt: started, startedOrder: yield* nextOrder, attempts: attempt })
            const handle: Handle = { cancel: spawned.value.cancel }
            yield* Ref.update(handles, (current) => new Map(current).set(task, handle))
            const current = yield* read(task)
            if (current === undefined || TaskPlan.Terminal.has(current.status)) {
              // Cancelled while its runner was being created: stop the work that just appeared.
              yield* spawned.value.cancel.pipe(Effect.ignore)
              yield* release
              return
            }
            // The workspace stays held until the task settles, which is where it is handed
            // back, so the next writer starts from what this one actually left behind.
            handle.fiber = yield* watch(spawned.value, attempt, attemptInput).pipe(Effect.forkScoped)
          }),
        )
      })

    /** Skips pending tasks whose dependency can never complete, cascading through the graph. */
    const skipBlocked = Effect.gen(function* () {
      const current = yield* Ref.get(entries)
      const blocked = [...current.values()].flatMap((entry) => {
        if (entry.status !== "pending") return []
        const unmet = entry.task.dependencies.find((dependency) => {
          const status = current.get(dependency)?.status
          return status !== undefined && TaskPlan.Terminal.has(status) && status !== "completed"
        })
        return unmet === undefined ? [] : [[entry.task.id, unmet] as const]
      })
      yield* Effect.forEach(
        blocked,
        ([task, dependency]) =>
          settle(task, "skipped", {
            error: `Dependency ${dependency} did not complete.`,
            // Blocked is a reason a task never ran, not a status competing with `skipped`.
            reason: `Waiting for ${dependency}, which did not complete.`,
          }),
        { discard: true },
      )
      return blocked.length
    })

    /** Claims every task whose dependencies completed, so one dispatch pass starts each at most once. */
    const takeReady = Effect.gen(function* () {
      // A control that released a held task already recorded its `ready`; it is claimed here so
      // the supervisor remains the only thing that starts work.
      const releasedNow = yield* Ref.getAndSet(released, [])
      const planning = yield* Ref.get(graph)
      const promoted = yield* Ref.modify(entries, (current) => {
        const ready = planning
          .filter((task) => {
            const entry = current.get(task.id)
            if (entry === undefined || entry.status !== "pending") return false
            return task.dependencies.every((dependency) => current.get(dependency)?.status === "completed")
          })
          // Priority orders work that becomes ready together; plan order breaks ties.
          .toSorted((left, right) => (left.priority ?? 0) - (right.priority ?? 0))
        if (ready.length === 0) return [[] as TaskPlan.TaskID[], current]
        const next = new Map(current)
        for (const task of ready) next.set(task.id, { ...next.get(task.id)!, status: "ready" })
        return [ready.map((task): TaskPlan.TaskID => task.id), next]
      })
      // Becoming ready is a durable fact too, recorded before the task is dispatched.
      yield* Effect.forEach(promoted, (task) => publish(task, "ready"), { discard: true })
      return [...promoted, ...releasedNow.filter((task) => !promoted.includes(task))]
    })

    const unsettled = Ref.get(entries).pipe(
      Effect.map((current) => [...current.values()].filter((entry) => !TaskPlan.Terminal.has(entry.status)).length),
    )
    const inFlight = Ref.get(entries).pipe(
      Effect.map(
        (current) =>
          [...current.values()].filter((entry) => entry.status === "ready" || entry.status === "running").length,
      ),
    )

    const held = Ref.get(entries).pipe(
      Effect.map(
        (current) =>
          [...current.values()].filter(
            (entry) => entry.status === "paused" || entry.status === "waiting_for_approval",
          ).length,
      ),
    )

    const supervise = Effect.gen(function* () {
      for (;;) {
        // A paused plan admits nothing new; its running work was held when the pause landed.
        if (yield* Ref.get(planPaused)) {
          yield* Queue.take(ticks)
          continue
        }
        while ((yield* skipBlocked) > 0) {}
        const ready = yield* takeReady
        // Every ready task enters the governor in the same pass; waiting for one task's Session and
        // job bookkeeping before starting the next would delay the queue and leak concurrency.
        yield* Effect.forEach(ready, dispatch, { discard: true, concurrency: "unbounded" })
        if ((yield* unsettled) === 0) break
        // Nothing runs and nothing can become ready: stop instead of waiting out a broken graph.
        // A held task is still owed work, so it keeps the plan open until a person releases it.
        if (ready.length === 0 && (yield* inFlight) === 0 && (yield* held) === 0) break
        yield* Queue.take(ticks)
      }
      Deferred.doneUnsafe(finished, Effect.void)
    })

    const state = Effect.gen(function* () {
      const current = yield* Ref.get(entries)
      const tasks = (yield* Ref.get(graph)).map((task) => toState(current.get(task.id)!))
      const done = tasks.every((task) => TaskPlan.Terminal.has(task.status))
      const completedAt = done ? tasks.reduce<number | undefined>(maxCompletedAt, undefined) : undefined
      return {
        state: done ? verdict(tasks) : ("pending" as const),
        planID: input.plan.id,
        paused: yield* Ref.get(planPaused),
        tasks,
        conflicts: tasks.flatMap((task) =>
          (task.conflicts ?? []).map((conflict) => ({ task: task.task.id, file: conflict.file, other: conflict.task })),
        ),
        startedAt,
        ...(completedAt === undefined ? {} : { completedAt }),
      }
    })

    /** Waits for known tasks; a caller-supplied ID is validated by `waitKnown` first. */
    const waitFor = (tasks: readonly TaskPlan.TaskID[], options?: WaitOptions) =>
      Effect.gen(function* () {
        const current = yield* Ref.get(entries)
        const pending = tasks.filter((task) => {
          const entry = current.get(task)
          return entry !== undefined && !TaskPlan.Terminal.has(entry.status)
        })
        const wait = Effect.forEach(pending, (task) => Deferred.await(current.get(task)!.settled), { discard: true })
        const limit = options?.timeout ?? input.timeout?.wait
        if (limit === undefined) {
          yield* wait
          return
        }
        const outcome = yield* wait.pipe(Effect.timeoutOption(limit))
        if (Option.isSome(outcome)) return
        const overdue = yield* Ref.get(entries)
        return yield* new WaitTimeout({
          planID: input.plan.id,
          waiting: pending.filter((task) => {
            const entry = overdue.get(task)
            return entry !== undefined && !TaskPlan.Terminal.has(entry.status)
          }),
        })
      })

    const waitKnown = (tasks: readonly TaskPlan.TaskID[], options?: WaitOptions) =>
      Effect.gen(function* () {
        const current = yield* Ref.get(entries)
        const missing = tasks.filter((task) => !current.has(task))
        if (missing.length > 0) return yield* new UnknownTask({ planID: input.plan.id, task: missing[0]! })
        yield* waitFor(tasks, options)
      })

    const group = (planning: readonly TaskPlan.Task[], task: TaskPlan.TaskID): readonly TaskPlan.TaskID[] => {
      const members = new Set<TaskPlan.TaskID>([task])
      const queue: TaskPlan.TaskID[] = [task]
      while (queue.length > 0) {
        const next = queue.pop()!
        const entry = planning.find((candidate) => candidate.id === next)
        for (const dependency of entry?.dependencies ?? []) {
          if (members.has(dependency)) continue
          members.add(dependency)
          queue.push(dependency)
        }
      }
      return planning.flatMap((candidate) => (members.has(candidate.id) ? [candidate.id] : []))
    }

    const cancel = (task: TaskPlan.TaskID) =>
      Effect.gen(function* () {
        if (!(yield* Ref.get(entries)).has(task)) return yield* new UnknownTask({ planID: input.plan.id, task })
        // Settle first, so dependents are skipped even if stopping the task is slow.
        if (!(yield* settle(task, "cancelled", { error: "Task cancelled." }))) return false
        const handle = (yield* Ref.get(handles)).get(task)
        if (handle?.cancel !== undefined) yield* handle.cancel.pipe(Effect.ignore)
        if (handle?.fiber !== undefined) yield* Fiber.interrupt(handle.fiber).pipe(Effect.asVoid)
        return true
      })

    const cancelAgent = (agent: Agent.ID) =>
      Effect.gen(function* () {
        const current = yield* Ref.get(entries)
        const targets = [...current.values()].filter(
          (entry) => !TaskPlan.Terminal.has(entry.status) && entry.task.agent === agent,
        )
        const changed = yield* Effect.forEach(targets, (entry) => cancel(entry.task.id).pipe(Effect.orElseSucceed(() => false)), {
          concurrency: 1,
        })
        return changed.filter(Boolean).length
      })

    /** Stops the whole plan: running work is cancelled, queued work is dropped, and every
     * dependent is skipped by the usual rule that an unsettled dependency never completes. */
    const cancelAll = Effect.gen(function* () {
      const current = yield* Ref.get(entries)
      const open = [...current.values()].filter((entry) => !TaskPlan.Terminal.has(entry.status))
      // Settle before stopping anything, so a runner that exits on its own cannot claim the
      // settlement first and leave the caller unsure whether the plan was actually stopped.
      const settled = yield* Effect.forEach(
        open,
        (entry) => settle(entry.task.id, "cancelled", { error: "The plan was cancelled." }),
        { concurrency: 1 },
      )
      const registered = yield* Ref.get(handles)
      yield* Effect.forEach(
        open,
        (entry) => registered.get(entry.task.id)?.cancel?.pipe(Effect.ignore) ?? Effect.void,
        { discard: true },
      )
      yield* Queue.offer(ticks, undefined)
      return settled.some(Boolean)
    })

    /** Releases one paused task into a fresh attempt and dispatches it. */
    const release = (task: TaskPlan.TaskID, actor: string) =>
      Effect.gen(function* () {
        const entry = yield* read(task)
        if (entry === undefined || entry.status !== "paused") return false
        const reopened = yield* reopen(task, "ready", {
          attempts: entry.detail.attempts ?? 0,
          reason: `Resumed by ${actor}.`,
        })
        if (reopened) {
          yield* Ref.update(released, (list) => [...list, task])
          yield* Queue.offer(ticks, undefined)
        }
        return reopened
      })

    /** Applies one control, validating the transition before it changes anything. */
    const control = (request: ControlInput) =>
      Effect.gen(function* () {
        const current = yield* Ref.get(entries)
        if (request.task === undefined) {
          if (request.action === "pause") {
            yield* Ref.set(planPaused, true)
            const open = [...current.values()].filter(
              (entry) => !TaskPlan.Terminal.has(entry.status) && entry.status !== "paused",
            )
            yield* Effect.forEach(
              open,
              (entry) =>
                hold(entry.task.id, "paused", { reason: request.reason ?? `Plan paused by ${request.actor}.` }),
              { discard: true },
            )
            return { changed: open.length > 0 }
          }
          if (request.action === "resume") {
            yield* Ref.set(planPaused, false)
            const paused = [...current.values()].filter((entry) => entry.status === "paused")
            yield* Effect.forEach(paused, (entry) => release(entry.task.id, request.actor), { discard: true })
            yield* Queue.offer(ticks, undefined)
            return { changed: paused.length > 0 }
          }
          if (request.action === "cancel") return { changed: yield* cancelAll }
          return yield* new ControlRejected({
            planID: request.planID,
            action: request.action,
            message: `${request.action} needs a task, or is not a plan action.`,
          })
        }
        const entry = current.get(request.task)
        if (entry === undefined) return yield* new UnknownTask({ planID: request.planID, task: request.task })
        if (!TaskPlan.controlAllowed(entry.status, request.action))
          return yield* new ControlRejected({
            planID: request.planID,
            task: request.task,
            action: request.action,
            status: entry.status,
            message: `${request.action} does not apply while the task is ${entry.status}.`,
          })
        const reason = request.reason ?? `${request.action} by ${request.actor}.`
        switch (request.action) {
          case "pause": {
            const changed = yield* hold(entry.task.id, "paused", { reason })
            return changed ? { changed, status: "paused" as const } : { changed }
          }
          case "resume": {
            // Resuming one task also releases the plan, otherwise nothing would dispatch it.
            yield* Ref.set(planPaused, false)
            const changed = yield* release(entry.task.id, request.actor)
            return changed ? { changed, status: "ready" as const } : { changed }
          }
          case "retry": {
            const changed = yield* reopen(entry.task.id, "ready", {
              attempts: entry.detail.attempts ?? 0,
              reason: `Retry by ${request.actor} after ${entry.status}.`,
            })
            const correction = request.correction
            if (changed && correction !== undefined)
              yield* Ref.update(corrections, (current) => new Map(current).set(entry.task.id, correction))
            // A retry is a fresh chance for everything that was blocked by this task, so the
            // skip it caused is lifted instead of freezing the rest of the graph.
            if (changed) yield* reopenDependents(entry.task.id)
            if (changed) {
              yield* Ref.update(released, (list) => [...list, entry.task.id])
              yield* Queue.offer(ticks, undefined)
            }
            return changed ? { changed, status: "ready" as const } : { changed }
          }
          case "approve": {
            const changed = yield* reopen(entry.task.id, "ready", {
              attempts: entry.detail.attempts ?? 0,
              reason: `Approved by ${request.actor}.`,
            })
            if (changed) {
              yield* Ref.update(released, (list) => [...list, entry.task.id])
              yield* Queue.offer(ticks, undefined)
            }
            return changed ? { changed, status: "ready" as const } : { changed }
          }
          case "deny": {
            const changed = yield* settle(entry.task.id, "cancelled", { reason: `Denied by ${request.actor}.` })
            return changed ? { changed, status: "cancelled" as const } : { changed }
          }
          case "skip": {
            const changed = yield* settle(entry.task.id, "skipped", { reason })
            return changed ? { changed, status: "skipped" as const } : { changed }
          }
          case "cancel": {
            const changed = yield* cancel(entry.task.id)
            return changed ? { changed, status: "cancelled" as const } : { changed }
          }
        }
      })

    /**
     * Applies a revision to the live graph.
     *
     * A running task keeps the instructions its attempt started with, and a finished task keeps
     * the record it produced; both are refused here, so the caller has to pause or cancel first.
     * A removal still named by another task is refused too, instead of orphaning a dependency.
     */
    const revise = (operations: readonly TaskPlanRevision.Operation[]) =>
      Effect.gen(function* () {
        const before = yield* Ref.get(graph)
        const after = TaskPlanRevision.apply(before, operations)
        // Checked before validation, so removing a task another task still names reads as the
        // dependency problem it is instead of a vague unknown-task error.
        const orphaned = operations.flatMap((operation) => {
          if (operation.type !== "remove") return []
          const dependents = after.filter((task) => task.dependencies.includes(operation.taskID))
          return dependents.length === 0
            ? []
            : [`${operation.taskID} is still required by ${dependents.map((task) => task.id).join(", ")}`]
        })
        if (orphaned.length > 0)
          return yield* new RevisionRejected({
            planID: input.plan.id,
            message: `${orphaned[0]!}. Remove or re-point those dependencies first.`,
          })

        const issues = TaskPlan.validate({ id: input.plan.id, request: input.plan.request, tasks: after })
        if (issues.length > 0)
          return yield* new RevisionRejected({
            planID: input.plan.id,
            issues,
            message: issues[0]!.message,
          })

        const current = yield* Ref.get(entries)
        const busy = operations.flatMap((operation) => {
          if (operation.type === "add" || operation.type === "reorder") return []
          const entry = current.get(operation.taskID)
          if (entry === undefined) return []
          if (operation.type === "priority") return TaskPlan.Terminal.has(entry.status) ? [operation.taskID] : []
          if (entry.status === "running" || entry.status === "waiting" || entry.status === "waiting_for_approval")
            return [operation.taskID]
          // History is immutable: a finished task is changed by a follow-up task, not an edit.
          if (TaskPlan.Terminal.has(entry.status)) return [operation.taskID]
          return []
        })
        const affected = [...new Set(busy)]
        if (affected.length > 0)
          return yield* new RevisionRejected({
            planID: input.plan.id,
            tasks: affected,
            message: `These tasks are running or already finished, so their instructions cannot change: ${affected.join(", ")}. Pause or cancel a running task first.`,
          })

        yield* Ref.set(graph, after)
        yield* Ref.modify(entries, (existing) => {
          const next = new Map<TaskPlan.TaskID, Entry>()
          for (const task of after) {
            const entry = existing.get(task.id)
            next.set(
              task.id,
              entry === undefined
                ? { task, status: "pending" as const, settled: Deferred.makeUnsafe<void>(), detail: {} }
                : { ...entry, task },
            )
          }
          // A removed task is gone from the graph, so nobody may keep waiting on its settle.
          for (const [id, entry] of existing) if (!next.has(id)) Deferred.doneUnsafe(entry.settled, Effect.void)
          return [undefined, next]
        })
        yield* Effect.forEach(
          operations.flatMap((operation) => (operation.type === "skip" ? [operation.taskID] : [])),
          (task) => settle(task, "skipped", { reason: "Skipped by a plan revision." }),
          { discard: true },
        )
        yield* Queue.offer(ticks, undefined)
        return { changed: true }
      })

    yield* supervise.pipe(Effect.forkScoped)

    return {
      planID: input.plan.id,
      snapshot: state,
      awaitTask: (task, options) =>
        waitKnown([task], options).pipe(
          Effect.andThen(read(task)),
          Effect.flatMap((entry) =>
            entry === undefined
              ? Effect.fail(new UnknownTask({ planID: input.plan.id, task }))
              : Effect.succeed(toState(entry)),
          ),
        ),
      awaitTasks: (tasks, options) =>
        waitKnown(tasks, options).pipe(
          Effect.andThen(
            Effect.gen(function* () {
              const current = yield* Ref.get(entries)
              return tasks.flatMap((task) => {
                const entry = current.get(task)
                return entry === undefined ? [] : [toState(entry)]
              })
            }),
          ),
        ),
      awaitGroup: (task, options) =>
        Effect.gen(function* () {
          const tasks = group(yield* Ref.get(graph), task)
          return yield* waitKnown(tasks, options).pipe(
            Effect.andThen(
              Effect.gen(function* () {
                const current = yield* Ref.get(entries)
                return tasks.flatMap((candidate) => {
                  const entry = current.get(candidate)
                  return entry === undefined ? [] : [toState(entry)]
                })
              }),
            ),
          )
        }),
      awaitAll: (options) =>
        Effect.gen(function* () {
          const tasks = yield* Ref.get(graph)
          return yield* waitFor(
            tasks.map((task) => task.id),
            options,
          )
        }).pipe(Effect.andThen(state)),
      cancel,
      cancelAgent,
      cancelAll,
      result: Deferred.await(finished).pipe(Effect.andThen(state)),
      control,
      revise,
      report: Deferred.await(finished).pipe(
        Effect.andThen(state),
        Effect.map((planState) => PlanSummary.aggregate({ plan: input.plan, state: planState })),
      ),
    }
  })

/**
 * What a restart may keep from a previous snapshot. Finished work stays finished; work that
 * had started is never repeated, so it is reported as interrupted; a task that never started
 * has no effects to preserve and is still safe to run. A task held for approval or paused by a
 * person is not "never started" either: it comes back interrupted, so only authorization can
 * put it back into work.
 */
function resumed(status: TaskPlan.Status): Settlement | "pending" {
  if (status === "pending") return "pending"
  if (status === "completed" || status === "failed" || status === "cancelled" || status === "skipped")
    return status
  return "interrupted"
}

/** The evidence a carried-over task keeps, with its result rebuilt when it had none. */
function carried(plan: TaskPlan.Plan, previous: TaskState, status: Settlement): Detail {
  const error =
    status === "interrupted"
      ? "The process stopped before the task finished, so its work was not repeated."
      : previous.error
  const detail: Detail = {
    ...(previous.sessionID === undefined ? {} : { sessionID: previous.sessionID }),
    ...(previous.output === undefined ? {} : { output: previous.output }),
    ...(error === undefined ? {} : { error }),
    ...(previous.reason === undefined ? {} : { reason: previous.reason }),
    ...(previous.attempts === undefined ? {} : { attempts: previous.attempts }),
    ...(previous.startedAt === undefined ? {} : { startedAt: previous.startedAt }),
    ...(previous.completedAt === undefined ? {} : { completedAt: previous.completedAt }),
    ...(previous.conflicts === undefined ? {} : { conflicts: previous.conflicts }),
  }
  return { ...detail, result: previous.result ?? exchange(plan.id, previous.task, status, detail) }
}

/** Maps one runner outcome onto a task settlement, keeping its evidence. */
function settlement(outcome: Outcome): { readonly status: Settlement; readonly detail: Detail } {
  const report: Detail = {
    ...(outcome.evidence === undefined ? {} : { evidence: outcome.evidence }),
    ...(outcome.changedFiles === undefined ? {} : { changedFiles: outcome.changedFiles }),
    ...(outcome.warnings === undefined ? {} : { warnings: outcome.warnings }),
  }
  if (outcome.state === "completed")
    return {
      status: "completed",
      detail: { ...report, ...(outcome.output === undefined ? {} : { output: outcome.output }) },
    }
  if (outcome.state === "failed") return { status: "failed", detail: { ...report, error: outcome.error } }
  return {
    status: "cancelled",
    detail: { ...report, ...(outcome.error === undefined ? {} : { error: outcome.error }) },
  }
}

function toState(entry: Entry): TaskState {
  return {
    task: entry.task,
    status: entry.status,
    mutation: TaskPlan.mutation(entry.task),
    ...(entry.detail.conflicts === undefined ? {} : { conflicts: entry.detail.conflicts }),
    ...(entry.detail.sessionID === undefined ? {} : { sessionID: entry.detail.sessionID }),
    ...(entry.detail.output === undefined ? {} : { output: entry.detail.output }),
    ...(entry.detail.error === undefined ? {} : { error: entry.detail.error }),
    ...(entry.detail.reason === undefined ? {} : { reason: entry.detail.reason }),
    ...(entry.detail.startedAt === undefined ? {} : { startedAt: entry.detail.startedAt }),
    ...(entry.detail.attempts === undefined ? {} : { attempts: entry.detail.attempts }),
    ...(entry.detail.completedAt === undefined ? {} : { completedAt: entry.detail.completedAt }),
    ...(entry.detail.result === undefined ? {} : { result: entry.detail.result }),
  }
}

/**
 * The envelope a dependent task reads. Bounds and redaction happen here, so a result is
 * safe to hand to another agent no matter what the runner reported.
 */
function exchange(planID: TaskPlan.ID, task: TaskPlan.Task, status: Settlement, detail: Detail): TaskResult.Result {
  const evidence = detail.evidence ?? []
  const session = detail.sessionID
  return TaskResult.normalize({
    planID,
    taskID: task.id,
    agent: task.agent,
    status,
    summary: detail.output ?? "",
    evidence:
      session === undefined || evidence.some((item) => item.kind === "session" && item.reference === session)
        ? evidence
        : [{ kind: "session", reference: session, note: "The task's child session." }, ...evidence],
    changedFiles: detail.changedFiles ?? [],
    warnings: detail.warnings ?? [],
    conflicts: detail.conflicts ?? [],
    ...(detail.error === undefined ? {} : { error: detail.error }),
    ...(session === undefined ? {} : { sessionID: session }),
    ...(detail.projectID === undefined ? {} : { projectID: detail.projectID }),
  })
}

/**
 * Files another task changed while this one was running. Mutating tasks hold the workspace
 * alone, so this only fires when a task changed files it did not declare: a read-only task
 * that wrote, which is exactly the case the classification must not hide.
 */
function overlapping(
  task: TaskPlan.TaskID,
  detail: Detail,
  all: ReadonlyMap<TaskPlan.TaskID, Entry>,
): readonly TaskResult.Conflict[] {
  const start = detail.startedOrder
  const end = detail.completedOrder
  const changed = new Set(detail.changedFiles ?? [])
  if (start === undefined || end === undefined || changed.size === 0) return []
  return [...all].flatMap(([other, entry]) => {
    if (other === task) return []
    const otherStart = entry.detail.startedOrder
    if (otherStart === undefined) return []
    // Overlap in run order: a task that settled before this one started cannot collide with it.
    const otherEnd = entry.detail.completedOrder ?? Number.POSITIVE_INFINITY
    if (!(start < otherEnd && otherStart < end)) return []
    return [...new Set(entry.detail.changedFiles ?? [])].flatMap((file) =>
      changed.has(file) ? [{ file, task: other }] : [],
    )
  })
}

function maxCompletedAt(latest: number | undefined, task: TaskState) {
  if (task.completedAt === undefined) return latest
  return latest === undefined ? task.completedAt : Math.max(latest, task.completedAt)
}

/** A plan succeeded only when every task completed; anything else is a partial run. */
function verdict(tasks: readonly TaskState[]): "completed" | "failed" | "cancelled" {
  if (tasks.some((task) => task.status === "cancelled" || task.status === "interrupted")) return "cancelled"
  return tasks.every((task) => task.status === "completed") ? "completed" : "failed"
}

/**
 * Runs a task as a child Session through the existing subagent path: the child is created
 * under the parent Session, its prompt is admitted without starting it, and SubagentJob
 * owns the durable job record that restart recovery understands. The governor in
 * SessionExecution decides when the child actually gets a slot.
 */
export const spawnSession = (input: SpawnInput) =>
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const jobs = yield* Job.Service
    const subagents = yield* SubagentJob.Service
    const agents = yield* Agent.Service

    // The child inherits this Location, so the task can only read and write the workspace its
    // own plan was created in; there is no parameter that would place it somewhere else.
    const parent = yield* sessions.get(input.parentSessionID)
    const child = yield* sessions.create({
      parentID: input.parentSessionID,
      title: input.task.description,
      agent: input.task.agent,
    })
    // The scheduler already holds the workspace for this task. Mark its child as covered before
    // its prompt can run, so a tool that acquires the same workspace is reentrant, not deadlocked.
    const gate = yield* WorkspaceGate.Service
    yield* gate.attach({ workspace: child.location.directory, owner: input.owner, sessionID: child.id })
    const receiver = yield* agents.resolve(input.task.agent)
    const recovery = {
      kind: "subagent" as const,
      parentSessionID: input.parentSessionID,
      childSessionID: child.id,
      agent: input.task.agent,
      description: input.task.description,
    }
    // Admit the task's prompt without starting it; the job below owns execution, exactly like
    // the background subagent path, so nothing runs before the scheduler is waiting for it.
    yield* sessions.prompt({
      sessionID: child.id,
      text: TaskContext.render({
        plan: input.plan,
        task: input.task,
        workspace: { projectID: child.projectID, directory: parent.location.directory },
        dependencies: input.dependencies,
        ...(receiver === undefined ? {} : { permissions: receiver.permissions }),
        ...(input.correction === undefined ? {} : { correction: input.correction }),
      }),
      resume: false,
    })
    yield* subagents.start(recovery)

    return {
      sessionID: child.id,
      projectID: child.projectID,
      outcome: jobs.wait({ id: child.id }).pipe(
        Effect.flatMap(({ info }) =>
          sessions.messages({ sessionID: child.id, order: "desc", limit: 100 }).pipe(
            Effect.map((messages) => ({
              changedFiles: TaskContext.changes(messages),
              evidence: TaskContext.executions(messages),
            })),
            // Reporting what a task produced is best effort; losing it must not fail the task.
            Effect.orElseSucceed((): Report => ({})),
            Effect.map((report) => ({ ...outcomeOf(child.id, info, report), projectID: child.projectID })),
          ),
        ),
      ),
      cancel: Effect.all([sessions.interrupt(child.id), jobs.cancel(child.id)], { discard: true }).pipe(Effect.ignore),
    } satisfies Spawned
  })

function outcomeOf(sessionID: Session.ID, info: Job.Info | undefined, report: Report): Outcome {
  if (info === undefined) {
    return { state: "failed", error: `The job for task session ${sessionID} disappeared before it finished.` }
  }
  if (info.status === "completed") {
    return { ...report, state: "completed", ...(info.output === undefined ? {} : { output: info.output }) }
  }
  if (info.status === "cancelled") {
    return { ...report, state: "cancelled", error: info.error ?? "The task was cancelled." }
  }
  return { ...report, state: "failed", error: info.error ?? `The task ended with status ${info.status}.` }
}
