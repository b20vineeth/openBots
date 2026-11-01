import { expect } from "bun:test"
import { Permission } from "@openbots/schema/permission"
import { Session } from "@openbots/schema/session"
import { Effect, Schema } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const ApprovalResponse = Schema.toEncoded(Permission.ApprovalSettings)
const ErrorResponse = Schema.Struct({ message: Schema.optional(Schema.String) })

it.live("reads and updates project approval settings over HTTP", () =>
  Effect.gen(function* () {
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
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

    const session = Schema.decodeUnknownSync(SessionResponse)(
      (yield* request("/api/session", "POST", {})).body,
    )
    const path = `/api/project/${session.data.projectID}/approval`

    // A project without stored settings asks before critical actions.
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET")).body)).toEqual({
      mode: "ask",
      categories: {},
    })

    const updated = yield* request(path, "PUT", {
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
    })
    expect(updated.status).toBe(200)
    expect(Schema.decodeUnknownSync(ApprovalResponse)(updated.body)).toEqual({
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
    })
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET")).body)).toEqual({
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
    })

    const missing = yield* request("/api/project/prj_missing/approval", "GET")
    expect(missing.status).toBe(404)
    expect(Schema.decodeUnknownSync(ErrorResponse)(missing.body).message).toContain("prj_missing")

    const invalid = yield* request(path, "PUT", { mode: "sometimes", categories: {} })
    expect(invalid.status).toBe(400)
  }),
)
