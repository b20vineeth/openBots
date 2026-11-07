export * as TaskStore from "./task-store.js"

import { and, asc, eq } from "drizzle-orm"
import { Context, Effect, Layer } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskResult } from "@openbots/schema/task-result"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { SessionEvent } from "./event.js"
import type { SessionSchema } from "./schema.js"
import { SessionTaskEdgeTable, SessionTaskPlanTable, SessionTaskTable } from "./sql.js"
import type { TaskScheduler } from "./task-scheduler.js"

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

/** A plan as stored, folded back into the shapes the scheduler already understands. */
export interface Stored {
  readonly plan: TaskPlan.Plan
  readonly status: TaskPlan.PlanStatus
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
  /** One stored plan with its tasks and dependencies, or nothing when it was never persisted. */
  readonly stored: (input: {
    readonly sessionID: SessionSchema.ID
    readonly planID: TaskPlan.ID
  }) => Effect.Effect<Stored | undefined>
  /** Plans of this Session that still have unsettled tasks, newest first. */
  readonly unfinished: (sessionID: SessionSchema.ID) => Effect.Effect<readonly Stored[]>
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

      return {
        plan: { id: plan.id, request: plan.request, tasks: tasks.map((task) => task.task) },
        status: plan.status,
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
      stored,
      unfinished,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Bus.node, Database.node] })
