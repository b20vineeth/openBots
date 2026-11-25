export * as TaskStore from "./task-store.js"

import { and, asc, desc, eq } from "drizzle-orm"
import { Context, Effect, Layer } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { TaskPlanView } from "@openbots/schema/task-plan-view"
import type { TaskHistory } from "@openbots/schema/task-history"
import type { TaskResult } from "@openbots/schema/task-result"
import type { TaskVerification } from "@openbots/schema/task-verification"
import type { Investigation } from "@openbots/schema/investigation"
import { Replay } from "@openbots/schema/replay"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { SessionEvent } from "./event.js"
import type { SessionSchema } from "./schema.js"
import {
  SessionTaskAttemptTable,
  SessionTaskEdgeTable,
  SessionTaskEvidenceTable,
  SessionTaskPlanTable,
  SessionTaskRevisionTable,
  SessionTaskTable,
  SessionTaskTimelineTable,
} from "./sql.js"
import type { TaskScheduler } from "./task-scheduler.js"
import { TaskHistoryReport } from "./task-history.js"
import { VerificationReport } from "./verification.js"
import { InvestigationReport } from "./investigation.js"
import { CorrectionReport } from "./correction.js"
import { ReviewReport } from "./review.js"
import { ReplayHistory } from "./replay.js"
import { ReplayTimeline } from "./replay-timeline.js"

/**
 * The durable side of a task plan.
 *
 * This service only publishes durable events; `SessionProjector` is the single writer of the
 * task tables. Reads reconstruct a plan and its graph from those rows, which is what makes a
 * restarted process able to continue a graph instead of starting it again: a task that settled
 * is never repeated, and a task that had started comes back as interrupted rather than running
 * twice.
 */

/** One task state change, exactly as the scheduler observed it. */
export interface Change {
  readonly planID: TaskPlan.ID
  readonly taskID: TaskPlan.TaskID
  readonly status: TaskPlan.Status
  /** Why the task is where it is, such as the dependency that blocked it. */
  readonly reason?: string
  readonly error?: string
  readonly attempts?: number
  readonly startedAt?: number
  readonly completedAt?: number
  /** The child Session that ran the task. */
  readonly taskSessionID?: SessionSchema.ID
  readonly result?: TaskResult.Result
}

/** One applied revision, with the operations that produced it. */
export interface RevisionRecord {
  readonly planID: TaskPlan.ID
  readonly revision: number
  readonly previousRevision: number
  readonly actor: string
  readonly reason?: string
  readonly operations: readonly TaskPlanRevision.Operation[]
}

/** One control as it happened, accepted or refused. */
export interface ControlRecord {
  readonly planID: TaskPlan.ID
  readonly taskID?: TaskPlan.TaskID
  readonly action: TaskPlan.Control
  readonly actor: string
  readonly reason?: string
  /** The attempt the decision was bound to, so a stale approval cannot authorize a new one. */
  readonly attempt?: number
  readonly accepted: boolean
}

/** A plan as stored, folded back into the shapes the scheduler already understands. */
export interface Stored {
  readonly plan: TaskPlan.Plan
  readonly status: TaskPlan.PlanStatus
  readonly paused: boolean
  /** The latest applied revision; 0 means the plan as first planned. */
  readonly revision: number
  readonly tasks: readonly TaskScheduler.TaskState[]
  readonly timeCreated: number
}

export interface Interface {
  /**
   * Persists a plan and its graph before anything runs. Repeating it for the same plan writes
   * nothing, because a plan ID is derived from the request it answers.
   */
  readonly create: (input: { readonly sessionID: SessionSchema.ID; readonly plan: TaskPlan.Plan }) => Effect.Effect<void>
  /** Records one task state change through the durable event log. */
  readonly record: (input: { readonly sessionID: SessionSchema.ID; readonly change: Change }) => Effect.Effect<void>
  /** Records one control, whether the scheduler accepted it. */
  readonly control: (input: { readonly sessionID: SessionSchema.ID; readonly control: ControlRecord }) => Effect.Effect<void>
  /** Records one applied plan revision; the projector rewrites the task rows from its operations. */
  readonly revise: (input: { readonly sessionID: SessionSchema.ID; readonly revise: RevisionRecord }) => Effect.Effect<void>
  /** One stored plan with its tasks and dependencies, or nothing when it was never persisted. */
  readonly stored: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
  }) => Effect.Effect<Stored | undefined>
  /** Plans of this Session that still have unsettled tasks, newest first. */
  readonly unfinished: (sessionID: SessionSchema.ID) => Effect.Effect<readonly Stored[]>
  /** Every plan of this Session as a client reads it, newest first. */
  readonly plans: (sessionID: SessionSchema.ID) => Effect.Effect<readonly TaskPlanView.Plan[]>
  /**
   * Durable attempts, timeline, evidence and the evidence-based decision for one plan.
   *
   * Verification is derived here rather than stored: it is a function of the task rows and the
   * evidence a task left, so two stores can never disagree about whether something was proven.
   */
  readonly history: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
  }) => Effect.Effect<TaskHistory.History | undefined>
  /**
   * Requirement coverage, checks, findings and the verification decision for one plan.
   *
   * Derived from the persisted tasks and evidence, exactly like the history: no reviewer claim is
   * stored, so a restart cannot turn an unproven requirement into a passed one.
   */
  readonly verification: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
  }) => Effect.Effect<TaskVerification.Report | undefined>
  /**
   * Investigations derived from the plan's failed tasks, failed checks and recorded commands.
   *
   * Nothing is executed: the report is read-only and recomputed from durable rows, so a restart
   * cannot reopen the same signature or lose the evidence that produced it.
   */
  readonly investigations: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
  }) => Effect.Effect<Investigation.Report | undefined>
  /**
   * Checkpoints derived from the plan's durable rows, plus what a restart from each would preserve.
   *
   * The current workspace fingerprint is supplied by the caller, because only it knows the
   * directory; the store never reads the workspace itself and never starts an attempt.
   */
  readonly replay: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
    readonly projectID: string
    readonly current?: Replay.Fingerprint
    /** A bounded window is selected here so a reader never fetches an entire large history. */
    readonly cursor?: string
    readonly direction?: Replay.Direction
    readonly limit?: number
    /** Two event IDs to compare reconstructed state between. */
    readonly left?: string
    readonly right?: string
  }) => Effect.Effect<Replay.Snapshot | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/TaskStore") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const db = (yield* Database.Service).db

    const stored: Interface["stored"] = Effect.fn("TaskStore.stored")(function* (input) {
      const plan = yield* db
        .select()
        .from(SessionTaskPlanTable)
        .where(and(eq(SessionTaskPlanTable.id, input.planID), eq(SessionTaskPlanTable.session_id, input.sessionID)))
        .get()
        .pipe(Effect.orDie)
      if (!plan) return undefined

      const rows = yield* db
        .select()
        .from(SessionTaskTable)
        .where(eq(SessionTaskTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskTable.position))
        .all()
        .pipe(Effect.orDie)
      const edges = yield* db
        .select({ taskID: SessionTaskEdgeTable.task_id, dependsOn: SessionTaskEdgeTable.depends_on })
        .from(SessionTaskEdgeTable)
        .where(eq(SessionTaskEdgeTable.plan_id, input.planID))
        .all()
        .pipe(Effect.orDie)

      const dependencies = new Map<TaskPlan.TaskID, TaskPlan.TaskID[]>()
      for (const edge of edges)
        dependencies.set(edge.taskID, [...(dependencies.get(edge.taskID) ?? []), edge.dependsOn])

      const tasks = rows.map((row): TaskScheduler.TaskState => {
        const task: TaskPlan.Task = {
          id: row.id,
          ...(row.parent_id === null ? {} : { parent: row.parent_id }),
          description: row.description,
          objective: row.objective,
          type: row.type,
          agent: row.agent,
          capabilities: row.capabilities,
          dependencies: dependencies.get(row.id) ?? [],
          expectedOutput: row.expected_output,
          ...(row.acceptance === null ? {} : { acceptance: row.acceptance }),
          status: row.status,
          access: row.access,
          ...(row.cost === null ? {} : { cost: row.cost }),
        }
        return {
          task,
          status: row.status,
          mutation: row.mutation,
          ...(row.task_session_id === null ? {} : { sessionID: row.task_session_id }),
          ...(row.reason === null ? {} : { reason: row.reason }),
          ...(row.error === null ? {} : { error: row.error }),
          ...(row.attempts === 0 ? {} : { attempts: row.attempts }),
          ...(row.time_started === null ? {} : { startedAt: row.time_started }),
          ...(row.time_completed === null ? {} : { completedAt: row.time_completed }),
          ...(row.result === null ? {} : { result: row.result }),
        }
      })

      const revision = yield* db
        .select({ revision: SessionTaskRevisionTable.revision })
        .from(SessionTaskRevisionTable)
        .where(eq(SessionTaskRevisionTable.plan_id, input.planID))
        .orderBy(desc(SessionTaskRevisionTable.revision))
        .limit(1)
        .get()
        .pipe(Effect.orDie)

      return {
        plan: { id: plan.id, request: plan.request, tasks: tasks.map((task) => task.task) },
        status: plan.status,
        paused: plan.paused,
        revision: revision?.revision ?? 0,
        tasks,
        timeCreated: plan.time_created,
      }
    })

    const unfinished: Interface["unfinished"] = Effect.fn("TaskStore.unfinished")(function* (sessionID) {
      const plans = yield* db
        .select({ id: SessionTaskPlanTable.id, timeCreated: SessionTaskPlanTable.time_created })
        .from(SessionTaskPlanTable)
        .where(
          and(
            eq(SessionTaskPlanTable.session_id, sessionID),
            eq(SessionTaskPlanTable.status, "pending"),
          ),
        )
        .orderBy(asc(SessionTaskPlanTable.time_created))
        .all()
        .pipe(Effect.orDie)
      const found: Stored[] = []
      for (const plan of plans) {
        const value = yield* stored({ sessionID, planID: plan.id })
        if (value !== undefined) found.push(value)
      }
      return found.toReversed()
    })

    /** Applied revisions of one plan, newest first, so the panel can show and undo history. */
    const revisions = (planID: TaskPlan.ID) =>
      db
        .select()
        .from(SessionTaskRevisionTable)
        .where(eq(SessionTaskRevisionTable.plan_id, planID))
        .orderBy(desc(SessionTaskRevisionTable.revision))
        .all()
        .pipe(Effect.orDie)

    const plans: Interface["plans"] = Effect.fn("TaskStore.plans")(function* (sessionID) {
      const rows = yield* db
        .select({ id: SessionTaskPlanTable.id })
        .from(SessionTaskPlanTable)
        .where(eq(SessionTaskPlanTable.session_id, sessionID))
        .orderBy(desc(SessionTaskPlanTable.time_created))
        .all()
        .pipe(Effect.orDie)
      const found: TaskPlanView.Plan[] = []
      for (const row of rows) {
        const value = yield* stored({ sessionID, planID: row.id })
        if (value === undefined) continue
        const history = yield* revisions(row.id)
        found.push({
          ...view(value),
          revisions: history.map((entry) => ({
            planID: entry.plan_id,
            revision: entry.revision,
            previousRevision: entry.previous_revision,
            actor: entry.actor,
            ...(entry.reason === null ? {} : { reason: entry.reason }),
            changes: [],
            timeCreated: entry.time_created,
          })),
        })
      }
      return found
    })

    const history: Interface["history"] = Effect.fn("TaskStore.history")(function* (input) {
      const value = yield* stored(input)
      if (value === undefined) return undefined
      const attempts = yield* db
        .select()
        .from(SessionTaskAttemptTable)
        .where(eq(SessionTaskAttemptTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskAttemptTable.task_id), asc(SessionTaskAttemptTable.attempt))
        .all()
        .pipe(Effect.orDie)
      const timeline = yield* db
        .select()
        .from(SessionTaskTimelineTable)
        .where(eq(SessionTaskTimelineTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskTimelineTable.at), asc(SessionTaskTimelineTable.id))
        .all()
        .pipe(Effect.orDie)
      const evidence: TaskHistory.Evidence[] = yield* db
        .select()
        .from(SessionTaskEvidenceTable)
        .where(eq(SessionTaskEvidenceTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskEvidenceTable.time_created), asc(SessionTaskEvidenceTable.id))
        .all()
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              planID: row.plan_id,
              taskID: row.task_id,
              ...(row.attempt === null ? {} : { attempt: row.attempt }),
              type: row.type,
              source: row.source,
              reference: row.reference,
              status: row.status,
              timeCreated: row.time_created,
            })),
          ),
          Effect.orDie,
        )

      const report = { plan: value.plan, state: { tasks: value.tasks }, evidence }
      const verification = value.plan.tasks.map((task) =>
        TaskHistoryReport.verificationOf(value.plan.id, task, value.tasks.find((entry) => entry.task.id === task.id), evidence),
      )
      return {
        planID: value.plan.id,
        attempts: attempts.map((row) => ({
          planID: row.plan_id,
          taskID: row.task_id,
          attempt: row.attempt,
          agent: row.agent,
          status: row.status,
          ...(row.time_started === null ? {} : { startedAt: row.time_started }),
          ...(row.time_completed === null ? {} : { completedAt: row.time_completed }),
          ...(row.error === null ? {} : { error: row.error }),
          verification: verification.find((entry) => entry.taskID === row.task_id)?.status ?? "not_run",
        })),
        timeline: timeline.map((row) => ({
          id: row.id,
          planID: row.plan_id,
          ...(row.task_id === null ? {} : { taskID: row.task_id }),
          ...(row.attempt === null ? {} : { attempt: row.attempt }),
          kind: row.kind,
          at: row.at,
          initiator: row.initiator,
          ...(row.detail === null ? {} : { detail: row.detail }),
        })),
        evidence,
        verification,
        completion: TaskHistoryReport.completion(report),
      }
    })

    const verification: Interface["verification"] = Effect.fn("TaskStore.verification")(function* (input) {
      const value = yield* stored(input)
      if (value === undefined) return undefined
      const evidence: TaskHistory.Evidence[] = yield* db
        .select()
        .from(SessionTaskEvidenceTable)
        .where(eq(SessionTaskEvidenceTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskEvidenceTable.time_created), asc(SessionTaskEvidenceTable.id))
        .all()
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              planID: row.plan_id,
              taskID: row.task_id,
              ...(row.attempt === null ? {} : { attempt: row.attempt }),
              type: row.type,
              source: row.source,
              reference: row.reference,
              status: row.status,
              timeCreated: row.time_created,
            })),
          ),
          Effect.orDie,
        )
      // The measured report is derived first, then the investigation, the bounded correction state and
      // the independent review are derived from it, and the final report is gated by all three. The
      // same durable rows produce the same answer, so a restart cannot upgrade an unverified claim.
      const measured = VerificationReport.report({ plan: value.plan, tasks: value.tasks, evidence })
      const investigated = InvestigationReport.detect({
        sessionID: input.sessionID,
        plan: value.plan,
        tasks: value.tasks,
        evidence,
        verification: measured,
      })
      const attempts = CorrectionReport.attempts({ evidence, investigations: investigated.investigations })
      const review = ReviewReport.assess({
        plan: value.plan,
        verification: measured,
        attempts,
        investigations: investigated.investigations,
      })
      const correction = CorrectionReport.state({
        planID: input.planID,
        verification: measured,
        attempts,
        investigations: investigated.investigations,
        review,
      })
      return VerificationReport.report({ plan: value.plan, tasks: value.tasks, evidence, correction, review })
    })

    const investigations: Interface["investigations"] = Effect.fn("TaskStore.investigations")(function* (input) {
      const value = yield* stored(input)
      if (value === undefined) return undefined
      const evidence: TaskHistory.Evidence[] = yield* db
        .select()
        .from(SessionTaskEvidenceTable)
        .where(eq(SessionTaskEvidenceTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskEvidenceTable.time_created), asc(SessionTaskEvidenceTable.id))
        .all()
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              planID: row.plan_id,
              taskID: row.task_id,
              ...(row.attempt === null ? {} : { attempt: row.attempt }),
              type: row.type,
              source: row.source,
              reference: row.reference,
              status: row.status,
              timeCreated: row.time_created,
            })),
          ),
          Effect.orDie,
        )
      const report = yield* verification(input)
      return InvestigationReport.detect({
        sessionID: input.sessionID,
        plan: value.plan,
        tasks: value.tasks,
        evidence,
        ...(report === undefined ? {} : { verification: report }),
      })
    })

    const replay: Interface["replay"] = Effect.fn("TaskStore.replay")(function* (input) {
      const value = yield* stored({ sessionID: input.sessionID, planID: input.planID })
      if (value === undefined) return undefined
      const timeline = yield* db
        .select()
        .from(SessionTaskTimelineTable)
        .where(eq(SessionTaskTimelineTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskTimelineTable.at), asc(SessionTaskTimelineTable.id))
        .all()
        .pipe(Effect.orDie)
      const evidence: TaskHistory.Evidence[] = yield* db
        .select()
        .from(SessionTaskEvidenceTable)
        .where(eq(SessionTaskEvidenceTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskEvidenceTable.time_created), asc(SessionTaskEvidenceTable.id))
        .all()
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              planID: row.plan_id,
              taskID: row.task_id,
              ...(row.attempt === null ? {} : { attempt: row.attempt }),
              type: row.type,
              source: row.source,
              reference: row.reference,
              status: row.status,
              timeCreated: row.time_created,
            })),
          ),
          Effect.orDie,
        )
      const tasks = value.tasks.map(
        (state): ReplayHistory.TaskState => ({
          taskID: state.task.id,
          status: state.status,
          ...(state.attempts === undefined ? {} : { attempt: state.attempts }),
          agent: state.task.agent,
          ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt }),
          ...(state.completedAt === undefined ? {} : { completedAt: state.completedAt }),
          ...(state.error === undefined ? {} : { error: state.error }),
        }),
      )
      const replayPlan = {
        id: value.plan.id,
        tasks: value.plan.tasks.map((task) => task.id),
        entries: value.plan.tasks.map((task) => ({
          id: task.id,
          ...(task.parent === undefined ? {} : { parent: task.parent }),
        })),
      }
      const timelineEntries = timeline.map((row) => ({
        id: String(row.id),
        ...(row.task_id === null ? {} : { taskID: row.task_id }),
        ...(row.attempt === null ? {} : { attempt: row.attempt }),
        kind: row.kind,
        at: row.at,
        initiator: row.initiator,
        ...(row.detail === null ? {} : { detail: row.detail }),
      }))
      const checkpoints = ReplayHistory.checkpoints({
        sessionID: input.sessionID,
        projectID: input.projectID,
        plan: replayPlan,
        tasks,
        evidence,
        timeline: timelineEntries,
        ...(input.current === undefined ? {} : { fingerprint: input.current }),
      })
      const investigation = yield* investigations({ sessionID: input.sessionID, planID: input.planID })
      const events = ReplayTimeline.events({
        sessionID: input.sessionID,
        projectID: input.projectID,
        plan: replayPlan,
        tasks,
        evidence,
        timeline: timelineEntries,
        checkpoints,
        verification: value.plan.tasks.map((task) => ({
          taskID: task.id,
          ...(value.tasks.find((state) => state.task.id === task.id)?.attempts === undefined
            ? {}
            : { attempt: value.tasks.find((state) => state.task.id === task.id)!.attempts }),
          status: TaskHistoryReport.verificationOf(
            value.plan.id,
            task,
            value.tasks.find((state) => state.task.id === task.id),
            evidence,
          ).status,
          evidence: evidence
            .filter((item) => item.taskID === task.id)
            .map((item) => `${item.type}:${item.reference}`),
        })),
        investigations: (investigation?.investigations ?? []).flatMap((entry) =>
          entry.taskID === undefined
            ? []
            : [
                {
                  taskID: entry.taskID,
                  signature: entry.signature,
                  findings: [entry.snapshot.error, ...entry.hypotheses.flatMap((item) => item.supporting)].slice(0, 8),
                },
              ],
        ),
      })
      const attempts = yield* db
        .select()
        .from(SessionTaskAttemptTable)
        .where(eq(SessionTaskAttemptTable.plan_id, input.planID))
        .orderBy(asc(SessionTaskAttemptTable.attempt))
        .all()
        .pipe(Effect.orDie)
      const selected = ReplayTimeline.windowOf(events, {
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        ...(input.direction === undefined ? {} : { direction: input.direction }),
        ...(input.limit === undefined ? {} : { limit: input.limit }),
      })
      return {
        planID: value.plan.id,
        projectID: input.projectID,
        checkpoints,
        previews: checkpoints.map((checkpoint) =>
          ReplayHistory.preview({
            checkpoint,
            plan: replayPlan,
            tasks,
            ...(input.current === undefined ? {} : { current: input.current }),
          }),
        ),
        ...(input.current === undefined ? {} : { current: input.current }),
        schemaVersion: Replay.SCHEMA_VERSION,
        executionID: value.plan.id,
        lineage: ReplayTimeline.lineage({
          planID: value.plan.id,
          attempts: attempts.map((row) => ({
            attempt: row.attempt,
            status: row.status,
            ...(row.time_started === null ? {} : { startedAt: row.time_started }),
            ...(checkpoints.find(
              (checkpoint) => checkpoint.taskID === row.task_id && checkpoint.attempt === row.attempt,
            ) === undefined
              ? {}
              : {
                  checkpointID: checkpoints.find(
                    (checkpoint) => checkpoint.taskID === row.task_id && checkpoint.attempt === row.attempt,
                  )!.id,
                }),
          })),
        }),
        events: selected.events,
        window: selected.window,
        integrity: ReplayTimeline.integrity(events, {
          projectID: input.projectID,
          sessionID: input.sessionID,
          planID: value.plan.id,
        }),
        ...(input.left === undefined || input.right === undefined
          ? {}
          : { comparison: ReplayTimeline.compare(events, value.plan.id, input.left, input.right) }),
      }
    })

    return Service.of({
      create: Effect.fn("TaskStore.create")(function* (input) {
        const existing = yield* db
          .select({ id: SessionTaskPlanTable.id })
          .from(SessionTaskPlanTable)
          .where(eq(SessionTaskPlanTable.id, input.plan.id))
          .get()
          .pipe(Effect.orDie)
        if (existing) return
        yield* bus.publish(SessionEvent.TaskPlanEvent.Created, {
          sessionID: input.sessionID,
          planID: input.plan.id,
          request: input.plan.request,
          tasks: input.plan.tasks,
        })
      }),
      record: Effect.fn("TaskStore.record")(function* (input) {
        const change = input.change
        yield* bus.publish(SessionEvent.TaskPlanEvent.TaskChanged, {
          sessionID: input.sessionID,
          planID: change.planID,
          taskID: change.taskID,
          status: change.status,
          ...(change.reason === undefined ? {} : { reason: change.reason }),
          ...(change.error === undefined ? {} : { error: change.error }),
          ...(change.attempts === undefined ? {} : { attempts: change.attempts }),
          ...(change.startedAt === undefined ? {} : { startedAt: change.startedAt }),
          ...(change.completedAt === undefined ? {} : { completedAt: change.completedAt }),
          ...(change.taskSessionID === undefined ? {} : { taskSessionID: change.taskSessionID }),
          ...(change.result === undefined ? {} : { result: change.result }),
        })
      }),
      revise: Effect.fn("TaskStore.revise")(function* (input) {
        const revise = input.revise
        yield* bus.publish(SessionEvent.TaskPlanEvent.Revised, {
          sessionID: input.sessionID,
          planID: revise.planID,
          revision: revise.revision,
          previousRevision: revise.previousRevision,
          actor: revise.actor,
          ...(revise.reason === undefined ? {} : { reason: revise.reason }),
          operations: revise.operations,
        })
      }),
      control: Effect.fn("TaskStore.control")(function* (input) {
        const control = input.control
        yield* bus.publish(SessionEvent.TaskPlanEvent.TaskControlled, {
          sessionID: input.sessionID,
          planID: control.planID,
          ...(control.taskID === undefined ? {} : { taskID: control.taskID }),
          action: control.action,
          actor: control.actor,
          ...(control.reason === undefined ? {} : { reason: control.reason }),
          ...(control.attempt === undefined ? {} : { attempt: control.attempt }),
          accepted: control.accepted,
        })
      }),
      stored,
      unfinished,
      plans,
      history,
      verification,
      investigations,
      replay,
    })
  }),
)

/** The panel's read model: persisted state plus the controls each task currently accepts. */
function view(value: Stored): TaskPlanView.Plan {
  return {
    id: value.plan.id,
    request: value.plan.request,
    status: value.status,
    paused: value.paused,
    revision: value.revision,
    createdAt: value.timeCreated,
    revisions: [],
    tasks: value.tasks.map((state) => ({
      id: state.task.id,
      description: state.task.description,
      objective: state.task.objective,
      type: state.task.type,
      agent: state.task.agent,
      access: state.task.access,
      ...(state.task.acceptance === undefined ? {} : { acceptance: state.task.acceptance }),
      priority: state.task.priority ?? 0,
      status: state.status,
      dependencies: state.task.dependencies,
      attempts: state.attempts ?? 0,
      ...(state.reason === undefined ? {} : { reason: state.reason }),
      ...(state.error === undefined ? {} : { error: state.error }),
      ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt }),
      ...(state.completedAt === undefined ? {} : { completedAt: state.completedAt }),
      ...(state.result === undefined || state.result.summary.length === 0 ? {} : { summary: state.result.summary }),
      evidence: state.result?.evidence ?? [],
      revisions: [],
      controls: TaskPlan.controlsFor(state.status),
    })),
  }
}

export const node = makeGlobalNode({ service: Service, layer, deps: [Bus.node, Database.node] })
