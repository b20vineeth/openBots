import { expect } from "bun:test"
import { Permission } from "@openbots/schema/permission"
import { Session } from "@openbots/schema/session"
import { Effect, Option, Schema } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerAuth } from "../src/auth"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const ApprovalResponse = Schema.toEncoded(Permission.ApprovalPolicy)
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

    const directory = yield* tmpdirScoped("openbots-project-approval-")
    const session = Schema.decodeUnknownSync(SessionResponse)(
      (yield* request("/api/session", "POST", { location: { directory: directory.path } })).body,
    )
    const path = `/api/project/${session.data.projectID}/approval`

    // A project without stored settings asks before critical actions, at revision 1.
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET")).body)).toEqual({
      mode: "ask",
      categories: {},
      revision: 1,
    })

    const updated = yield* request(path, "PUT", {
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
    })
    expect(updated.status).toBe(200)
    expect(Schema.decodeUnknownSync(ApprovalResponse)(updated.body)).toEqual({
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
      revision: 2,
    })
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET")).body)).toEqual({
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
      revision: 2,
    })

    // A save that names an older revision is refused, and the stored policy is untouched.
    const stale = yield* request(path, "PUT", { mode: "allow", categories: {}, expectedRevision: 1 })
    expect(stale.status).toBe(409)
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET")).body)).toEqual({
      mode: "custom",
      categories: { file_delete: "allow", destructive_git: "deny" },
      revision: 2,
    })

    const current = yield* request(path, "PUT", { mode: "allow", categories: {}, expectedRevision: 2 })
    expect(current.status).toBe(200)
    expect(Schema.decodeUnknownSync(ApprovalResponse)(current.body)).toEqual({
      mode: "allow",
      categories: {},
      revision: 3,
    })

    const missing = yield* request("/api/project/prj_missing/approval", "GET")
    expect(missing.status).toBe(404)
    expect(Schema.decodeUnknownSync(ErrorResponse)(missing.body).message).toContain("prj_missing")

    const invalid = yield* request(path, "PUT", { mode: "sometimes", categories: {} })
    expect(invalid.status).toBe(400)
    // A rejected payload is not a change: the stored policy keeps its revision.
    expect((yield* request(path, "GET", undefined)).body).toMatchObject({ mode: "allow", revision: 3 })
  }),
)

const PermissionResponse = Schema.Struct({ data: Permission.Request })
const AskResponse = Schema.Struct({ data: Schema.Struct({ id: Permission.ID, effect: Permission.Effect }) })

it.live("answers a critical action once and refuses stale or foreign replies", () =>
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

    const directory = yield* tmpdirScoped("openbots-project-approval-")
    const rules = [{ action: "edit", resource: "*", effect: "ask" }]
    const first = Schema.decodeUnknownSync(SessionResponse)(
      (yield* request("/api/session", "POST", { location: { directory: directory.path }, permissions: rules })).body,
    )
    const second = Schema.decodeUnknownSync(SessionResponse)(
      (yield* request("/api/session", "POST", { location: { directory: directory.path }, permissions: rules })).body,
    )
    const asked = Schema.decodeUnknownSync(AskResponse)(
      (
        yield* request(`/api/session/${first.data.id}/permission`, "POST", {
          action: "edit",
          resources: [".env"],
          save: [".env"],
        })
      ).body,
    )
    // A project without stored settings asks, and the prompt says what it protects.
    expect(asked.data.effect).toBe("ask")
    const pending = Schema.decodeUnknownSync(PermissionResponse)(
      (yield* request(`/api/session/${first.data.id}/permission/${asked.data.id}`, "GET")).body,
    )
    expect(pending.data.metadata?.critical).toContain("sensitive_overwrite")

    // Another conversation in the same project cannot answer this prompt.
    const foreign = yield* request(`/api/session/${second.data.id}/permission/${asked.data.id}/reply`, "POST", {
      decision: "once",
    })
    expect(foreign.status).toBe(404)

    const accepted = yield* request(`/api/session/${first.data.id}/permission/${asked.data.id}/reply`, "POST", {
      decision: "once",
    })
    expect(accepted.status).toBe(204)
    // Replaying the same decision finds nothing left to answer, so it cannot execute twice.
    const replay = yield* request(`/api/session/${first.data.id}/permission/${asked.data.id}/reply`, "POST", {
      decision: "once",
    })
    expect(replay.status).toBe(404)

    const forged = yield* request(`/api/session/${first.data.id}/permission/per_unknown/reply`, "POST", {
      decision: "once",
    })
    expect(forged.status).toBe(404)
    expect(Schema.decodeUnknownSync(ErrorResponse)(forged.body).message).toContain("per_unknown")
  }),
)

const PASSWORD = "synthetic-approval-owner"
const authConfig = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`

it.live("lets the owner change a policy a paired device may only read", () =>
  Effect.gen(function* () {
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
      fs: { filewatcher: false },
      models: { fetch: false },
      password: PASSWORD,
    })
    const request = (path: string, method: string, body: unknown, authorization: string) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${path}`, {
            method,
            headers: { "content-type": "application/json", authorization },
            body: JSON.stringify(body ?? {}),
          }),
        )
        return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
      })

    const owner = basic(PASSWORD)
    const directory = yield* tmpdirScoped("openbots-project-approval-")
    const session = Schema.decodeUnknownSync(SessionResponse)(
      (yield* request("/api/session", "POST", { location: { directory: directory.path } }, owner)).body,
    )
    const projectID = session.data.projectID
    const token = ServerAuth.issue(
      { scope: { type: "project", projectID, credentialId: "cred_approval" } },
      authConfig,
    )
    if (token === undefined) throw new Error("expected a scoped credential")
    const credential = basic(token)
    const path = `/api/project/${projectID}/approval`

    // A paired device is scoped to this project, so it reads the policy that applies to it.
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path, "GET", undefined, credential)).body)).toEqual({
      mode: "ask",
      categories: {},
      revision: 1,
    })

    // Changing the policy is the owner's decision: a device cannot turn asking into allowing.
    const refused = yield* request(path, "PUT", { mode: "allow", categories: {}, expectedRevision: 1 }, credential)
    expect(refused.status).toBe(404)
    expect((yield* request(path, "GET", undefined, credential)).body).toMatchObject({ mode: "ask", revision: 1 })

    const accepted = yield* request(path, "PUT", { mode: "allow", categories: {}, expectedRevision: 1 }, owner)
    expect(accepted.status).toBe(200)
    expect(accepted.body).toMatchObject({ mode: "allow", revision: 2 })
  }),
)

const ProjectResponse = Schema.Struct({ id: Schema.String })

it.live("scopes a folderless project's policy and activity to that project", () =>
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

    // A project created without a source folder has no directory project to resolve to.
    const create = (name: string) =>
      request("/api/project-v2", "POST", { name, roots: [] }).pipe(
        Effect.map((response) => Schema.decodeUnknownSync(ProjectResponse)(response.body)),
      )
    const first = yield* create("Portable")
    const second = yield* create("Second portable")
    const path = (projectID: string) => `/api/project/${projectID}/approval`

    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path(first.id), "GET")).body)).toEqual({
      mode: "ask",
      categories: {},
      revision: 1,
    })

    const saved = yield* request(path(first.id), "PUT", { mode: "allow", categories: {} })
    expect(saved.status).toBe(200)
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path(first.id), "GET")).body)).toMatchObject({
      mode: "allow",
      revision: 2,
    })
    // The other folderless project keeps its own policy instead of sharing one.
    expect(Schema.decodeUnknownSync(ApprovalResponse)((yield* request(path(second.id), "GET")).body)).toEqual({
      mode: "ask",
      categories: {},
      revision: 1,
    })

    // A project without recorded decisions shows an empty history rather than failing.
    const activity = yield* request(`/api/project/${first.id}/permission/audit`, "GET")
    expect(activity.status).toBe(200)
    expect(activity.body).toEqual([])
  }),
)
