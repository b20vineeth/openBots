import { Location } from "@openbots/schema/location"
import { Task } from "@openbots/schema/task"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

export const TaskGroup = HttpApiGroup.make("server.task").add(
  HttpApiEndpoint.get("task.list", "/api/task", {
    query: LocationQuery,
    success: Location.response(Task.Snapshot),
  })
    .annotateMerge(locationQueryOpenApi)
    .annotateMerge(
      OpenApi.annotations({
        identifier: "task.list",
        summary: "List projected tasks",
        description:
          "Read-only Task Center snapshot for a location: active, failed, cancelled and recently completed work projected from sessions, background shells and terminals. Nothing here starts, cancels or retries work.",
      }),
    ),
)
