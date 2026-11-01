import { expect } from "bun:test"
import { Permission } from "@openbots/schema/permission"
import { PermissionAudit } from "@openbots/schema/permission-audit"
import { Session } from "@openbots/schema/session"
import { Effect, Schema } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const AskResponse = Schema.Struct({ data: Schema.Struct({ id: Permission.ID, effect: Permission.Effect }) })
const AuditResponse = Schema.Array(Schema.toEncoded(PermissionAudit.Info))

it.live("reports a project's permission decisions and how they ended", () =>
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
      (
        yield* request("/api/session", "POST", {
          permissions: [{ action: "edit", resource: "*", effect: "ask" }],
        })
      ).body,
    )
    const auditPath = `/api/project/${session.data.projectID}/permission/audit`
    const ask = (resources: string[]) =>
      Effect.map(
        request(`/api/session/${session.data.id}/permission`, "POST", { action: "edit", resources, save: resources }),
        (response) => Schema.decodeUnknownSync(AskResponse)(response.body).data,
      )

    const first = yield* ask([".env"])
    expect(first.effect).toBe("ask")
    const pending = Schema.decodeUnknownSync(AuditResponse)((yield* request(auditPath, "GET")).body)
    expect(pending).toMatchObject([
      {
        projectID: session.data.projectID,
        sessionID: session.data.id,
        requestID: first.id,
        action: "edit",
        category: "sensitive_overwrite",
        mode: "ask",
        decision: "approval_required",
        execution: "not_started",
        reason: "approval_requested",
      },
    ])
    // The panel shows what was asked and what decided it, never which file it touched.
    expect(JSON.stringify(pending)).not.toContain(".env")

    // A refusal is a decision, not an execution: nothing ran, and the record says so.
    const denied = yield* request(`/api/session/${session.data.id}/permission/${first.id}/reply`, "POST", {
      decision: "reject",
    })
    expect(denied.status).toBe(204)
    expect(Schema.decodeUnknownSync(AuditResponse)((yield* request(auditPath, "GET")).body)).toMatchObject([
      { decision: "denied", execution: "not_started", reason: "user_denied" },
    ])

    const second = yield* ask([".env"])
    const page = (query: string) =>
      Effect.map(request(`${auditPath}?${query}`, "GET"), (response) =>
        Schema.decodeUnknownSync(AuditResponse)(response.body),
      )

    // History is read newest first in bounded pages, so a long-lived project never loads all of it.
    const newest = yield* page("limit=1")
    expect(newest).toHaveLength(1)
    expect(newest[0]?.requestID).toBe(second.id)
    const older = yield* page(`limit=1&before=${newest[0]!.time.created}&beforeID=${newest[0]!.id}`)
    expect(older[0]?.requestID).toBe(first.id)

    // One project's activity is never readable through another project's ID.
    expect((yield* request("/api/project/prj_missing/permission/audit", "GET")).status).toBe(404)
  }),
)
