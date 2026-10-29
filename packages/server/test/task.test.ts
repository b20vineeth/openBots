import { describe, expect } from "bun:test"
import { Location } from "@openbots/core/location"
import { Project } from "@openbots/core/project"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionStore } from "@openbots/core/session/store"
import { Money } from "@openbots/schema/money"
import { Task } from "@openbots/schema/task"
import { DateTime, Effect, Layer, Schema } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

/**
 * The Task Center endpoint is served by a handler that used to resolve its services per request and
 * answered 500 on every call (M-10). These cases go through the registered HTTP api, not the
 * projection functions, so a service that is not wired into the handler context fails the suite.
 */

const Snapshot = Schema.Struct({ data: Schema.toEncoded(Task.Snapshot) })

const boot = (overrides: ServerFetch.BootOptions = {}) =>
  ServerFetch.make(
    {
      app: { version: "test" },
      database: { path: ":memory:" },
      fs: { filewatcher: false },
      models: { fetch: false },
    },
    overrides,
  )

type Fetch = (request: Request) => Promise<Response>

const get = (fetch: Fetch, path: string) =>
  Effect.promise(async () => {
    const response = await fetch(new Request(`http://opencode.local${path}`))
    return { status: response.status, body: await response.text() }
  })

const snapshot = (body: string) => Schema.decodeUnknownSync(Snapshot)(JSON.parse(body)).data

const completed = Session.Info.make({
  id: Session.ID.make("ses_task_http"),
  projectID: Project.ID.global,
  title: "Fix the parser",
  outcome: "succeeded",
  cost: Money.USD.zero,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: DateTime.makeUnsafe(1_000), updated: DateTime.makeUnsafe(2_000), idle: DateTime.makeUnsafe(2_000) },
  location: Location.Ref.make({ directory: AbsolutePath.make("/task") }),
})

/** A session that never reached an outcome and holds no execution claim is not work. */
const idle = Session.Info.make({
  id: Session.ID.make("ses_task_idle"),
  projectID: Project.ID.global,
  cost: Money.USD.zero,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: DateTime.makeUnsafe(1_000), updated: DateTime.makeUnsafe(1_000) },
  location: Location.Ref.make({ directory: AbsolutePath.make("/task") }),
})

const store = (sessions: ReadonlyArray<Session.Info>) =>
  Layer.mock(SessionStore.Service, {
    list: () => Effect.succeed([...sessions]),
    listSuspended: () => Effect.succeed([]),
  })

describe("GET /api/task", () => {
  it.live("serves a valid empty snapshot on an empty database", () =>
    Effect.gen(function* () {
      const fetch = yield* boot()
      const first = yield* get(fetch, "/api/task")

      expect(first.status).toBe(200)

      const body = snapshot(first.body)

      expect(body.rows).toEqual([])
      expect(body.truncated).toBe(false)
      expect(body.at).toBeGreaterThan(0)
    }),
  )

  it.live("answers repeated requests without duplicating rows", () =>
    Effect.gen(function* () {
      const fetch = yield* boot()
      const first = snapshot((yield* get(fetch, "/api/task")).body)
      const second = snapshot((yield* get(fetch, "/api/task")).body)
      const third = snapshot((yield* get(fetch, "/api/task")).body)

      expect(second.rows).toEqual(first.rows)
      expect(third.rows).toEqual(first.rows)
      expect(third.rows).toHaveLength(0)
    }),
  )

  it.live("projects a stored session that reached an outcome", () =>
    Effect.gen(function* () {
      const fetch = yield* boot({ overrides: [SessionStore.node.replace(store([completed, idle]))] })
      const first = yield* get(fetch, "/api/task")

      expect(first.status).toBe(200)

      const rows = snapshot(first.body).rows

      // The idle session has no outcome and no claim, so only the completed one is a task.
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        id: "ses_task_http",
        type: "conversation",
        title: "Fix the parser",
        state: "completed",
        completedAt: 2_000,
        target: { kind: "session", sessionID: "ses_task_http" },
      })
      // No start time was recorded, so the contract leaves it absent rather than estimating one.
      expect(rows[0].startedAt).toBeUndefined()

      const again = snapshot((yield* get(fetch, "/api/task")).body)

      expect(again.rows).toHaveLength(1)
      expect(again.rows[0]).toEqual(rows[0])
    }),
  )

  it.live("rejects an unknown location instead of failing the projection", () =>
    Effect.gen(function* () {
      const fetch = yield* boot()
      const response = yield* get(fetch, "/api/task?location%5Bdirectory%5D=C%3A%2Fno-such-task-center-location")

      expect(response.status).toBe(404)
      expect(response.body).toContain("LocationNotFoundError")
    }),
  )
})
