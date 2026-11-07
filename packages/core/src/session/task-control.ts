export * as TaskControl from "./task-control.js"

import { Data, Effect } from "effect"
import type { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import type { TaskScheduler } from "./task-scheduler.js"

/**
 * Routes a control to the run that owns a plan in this process.
 *
 * The scheduler owns the plan's lifecycle; this is only the address book the server needs to
 * find it. It is process-global on purpose, exactly like `SessionExecution`: a run is local, and
 * a plan this process is not running has nothing to pause or retry here. A control for such a
 * plan fails rather than being written as if it had happened.
 */

export class NotActive extends Data.TaggedError("TaskControl.NotActive")<{
  readonly planID: TaskPlan.ID
}> {}

const runs = new Map<TaskPlan.ID, TaskScheduler.Run>()

/**
 * Publishes a run until the returned unregister effect runs. Registering a newer run for the
 * same plan replaces the older one, so a resumed plan routes to the process that is running it
 * now instead of an abandoned handle.
 */
export const register = (run: TaskScheduler.Run) =>
  Effect.sync(() => {
    runs.set(run.planID, run)
    return Effect.sync(() => {
      if (runs.get(run.planID) === run) runs.delete(run.planID)
    })
  })

export const revise = (planID: TaskPlan.ID, operations: readonly TaskPlanRevision.Operation[]) =>
  Effect.gen(function* () {
    const run = runs.get(planID)
    if (run === undefined) return yield* new NotActive({ planID })
    return yield* run.revise(operations)
  })

export const control = (planID: TaskPlan.ID, input: Omit<TaskScheduler.ControlInput, "planID">) =>
  Effect.gen(function* () {
    const run = runs.get(planID)
    if (run === undefined) return yield* new NotActive({ planID })
    return yield* run.control({ ...input, planID })
  })

export const active = (planID: TaskPlan.ID) => runs.has(planID)
