import { expect } from "bun:test"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { Effect, Schema } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const PromptResponse = Schema.Struct({ data: Schema.Struct({ id: SessionMessage.ID }) })
const InboxResponse = Schema.Struct({ data: Schema.Array(Schema.Struct({ id: SessionMessage.ID })) })
const ErrorResponse = Schema.Struct({ message: Schema.optional(Schema.String) })

it.live("reorders the queued prompts a session will run", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped("openbots-inbox-reorder-")
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
      config: { directory: directory.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const request = (path: string, method: string, body?: unknown) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${path}`, {
            method,
            headers: { "content-type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        )
        return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
      })

    const session = Schema.decodeUnknownSync(SessionResponse)((yield* request("/api/session", "POST", { location: { directory: directory.path } })).body)
    const inboxPath = `/api/session/${session.data.id}/inbox`
    const admit = (text: string) =>
      Effect.gen(function* () {
        const response = yield* request(`/api/session/${session.data.id}/prompt`, "POST", {
          text,
          delivery: "queue",
          resume: false,
        })
        expect(response.status).toBe(200)
        return Schema.decodeUnknownSync(PromptResponse)(response.body).data.id
      })
    const order = () =>
      Effect.map(request(inboxPath, "GET"), (response) =>
        Schema.decodeUnknownSync(InboxResponse)(response.body).data.map((item) => item.id),
      )

    const first = yield* admit("first")
    const second = yield* admit("second")
    const third = yield* admit("third")

    // The stored order, not the submitted one, is what the caller renders afterwards.
    const reordered = yield* request(inboxPath, "PUT", { ids: [third, first, second] })
    expect(reordered.status).toBe(200)
    expect(Schema.decodeUnknownSync(InboxResponse)(reordered.body).data.map((item) => item.id)).toEqual([
      third,
      first,
      second,
    ])
    expect(yield* order()).toEqual([third, first, second])

    // A prompt admitted after the caller built its order makes that order stale.
    const late = yield* admit("late")
    const stale = yield* request(inboxPath, "PUT", { ids: [third, first, second] })
    expect(stale.status).toBe(409)
    expect(Schema.decodeUnknownSync(ErrorResponse)(stale.body).message).toContain("changed")
    expect(yield* order()).toEqual([third, first, second, late])

    // A repeated ID cannot describe an order either.
    const duplicate = yield* request(inboxPath, "PUT", { ids: [third, third] })
    expect(duplicate.status).toBe(409)

    // Another conversation's prompt cannot be pulled into this one.
    const other = Schema.decodeUnknownSync(SessionResponse)((yield* request("/api/session", "POST", { location: { directory: directory.path } })).body)
    const foreign = yield* request(`/api/session/${other.data.id}/prompt`, "POST", {
      text: "elsewhere",
      delivery: "queue",
      resume: false,
    })
    const foreignID = Schema.decodeUnknownSync(PromptResponse)(foreign.body).data.id
    expect((yield* request(inboxPath, "PUT", { ids: [foreignID] })).status).toBe(409)
    expect(yield* order()).toEqual([third, first, second, late])

    expect((yield* request("/api/session/ses_missing/inbox", "PUT", { ids: [third] })).status).toBe(404)
  }),
  // A real location boots CLI detection and the queue's execution scope, about 7s on Windows.
  20000,
)
