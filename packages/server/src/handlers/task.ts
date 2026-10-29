import { SessionStore } from "@openbots/core/session/store"
import { TaskProjection } from "@openbots/core/task"
import { Task } from "@openbots/schema/task"
import { Clock, Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

/**
 * Seeds the projection from the stored sessions, then answers from it.
 *
 * A session is a task once it has reached an outcome or holds an execution claim; a session that
 * never ran is not work. Running state, titles, errors and shells arrive through the projection's
 * own bus subscription, so the seed never invents a state it cannot read.
 */
export const TaskHandler = HttpApiBuilder.group(Api, "server.task", (handlers) =>
  Effect.gen(function* () {
    // Resolved once when the group is built, like every other handler group: HttpApiBuilder provides
    // the location's services at construction time, not per request, so a yield inside the handler
    // fails at runtime with "Service not found".
    const store = yield* SessionStore.Service
    const projection = yield* TaskProjection.Service

    return handlers.handle(
      "task.list",
      Effect.fn("TaskHandler.list")(function* () {
        const at = yield* Clock.currentTimeMillis
        const claimed = new Set(yield* store.listSuspended())
        const sessions = yield* store.list({ limit: 100, order: "desc", archived: false })
        const rows = sessions.flatMap((info) => {
          if (info.outcome === undefined && !claimed.has(info.id)) return []
          const row = Task.apply([], Task.fromSession(info, { at }))[0]
          return row === undefined ? [] : [row]
        })
        yield* projection.seed(rows)
        return yield* response(projection.snapshot)
      }),
    )
  }),
)
