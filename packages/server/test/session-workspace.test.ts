import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Session } from "@openbots/schema/session"
import { Effect, Schema } from "effect"
import { sameDirectory } from "@openbots/util/path"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const ProjectResponse = Schema.Struct({
  id: Schema.String,
  roots: Schema.Array(Schema.String),
  defaultRoot: Schema.NullOr(Schema.String),
})

const setup = Effect.gen(function* () {
  const root = yield* Effect.acquireRelease(
    Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-session-workspace-"))),
    (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
  )
  const handler = yield* ServerFetch.make({
    app: { version: "test" },
    database: { path: ":memory:" },
    fs: { filewatcher: false },
    models: { fetch: false },
  })
  const call = (target: string, body?: unknown) =>
    Effect.promise(async () => {
      const response = await handler(
        new Request(`http://opencode.local${target}`, {
          method: body === undefined ? "GET" : "POST",
          headers: { "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      )
      return {
        status: response.status,
        json: response.status === 204 ? undefined : ((await response.json()) as unknown),
      }
    })
  const folder = (name: string) =>
    Effect.gen(function* () {
      const directory = path.join(root, name)
      yield* Effect.promise(() => fs.mkdir(directory, { recursive: true }))
      return directory
    })
  const createProject = (input: { name: string; roots: readonly string[]; defaultRoot: string | null }) =>
    Effect.gen(function* () {
      const response = yield* call("/api/project-v2", { ...input, roots: [...input.roots] })
      expect(response.status).toBe(200)
      return Schema.decodeUnknownSync(ProjectResponse)(response.json)
    })
  const createSession = (body: unknown) => call("/api/session", body)
  return { root, call, folder, createProject, createSession }
})

it.live("a chat created without a location runs in the project's primary folder", () =>
  Effect.gen(function* () {
    const { folder, createProject, createSession } = yield* setup
    const main = yield* folder("proj1")
    const project = yield* createProject({ name: "proj1", roots: [main], defaultRoot: main })

    const response = yield* createSession({ projectV2ID: project.id })
    expect(response.status).toBe(200)
    const session = Schema.decodeUnknownSync(SessionResponse)(response.json)
    expect(sameDirectory(session.data.location.directory, main)).toBe(true)
  }).pipe(Effect.scoped),
)

it.live("an explicit location inside the project is kept", () =>
  Effect.gen(function* () {
    const { folder, createProject, createSession } = yield* setup
    const main = yield* folder("proj1")
    const nested = yield* folder("proj1/src")
    const project = yield* createProject({ name: "proj1", roots: [main], defaultRoot: main })

    const response = yield* createSession({ projectV2ID: project.id, location: { directory: nested } })
    expect(response.status).toBe(200)
    const session = Schema.decodeUnknownSync(SessionResponse)(response.json)
    expect(sameDirectory(session.data.location.directory, nested)).toBe(true)
  }).pipe(Effect.scoped),
)

it.live("an explicit location outside the project is refused", () =>
  Effect.gen(function* () {
    const { folder, createProject, createSession } = yield* setup
    const main = yield* folder("proj1")
    const outside = yield* folder("other")
    const project = yield* createProject({ name: "proj1", roots: [main], defaultRoot: main })

    const response = yield* createSession({ projectV2ID: project.id, location: { directory: outside } })
    expect(response.status).toBe(400)
    expect(response.json).toMatchObject({ _tag: "ProjectV2ValidationError", field: "location" })
  }).pipe(Effect.scoped),
)

it.live("a project without folders cannot start a chat", () =>
  Effect.gen(function* () {
    const { createProject, createSession } = yield* setup
    const project = yield* createProject({ name: "Empty", roots: [], defaultRoot: null })

    const response = yield* createSession({ projectV2ID: project.id })
    expect(response.status).toBe(400)
    expect(response.json).toMatchObject({ _tag: "ProjectV2ValidationError", field: "projectV2ID" })
  }).pipe(Effect.scoped),
)

it.live("several folders without a primary require an explicit choice", () =>
  Effect.gen(function* () {
    const { folder, createProject, createSession } = yield* setup
    const first = yield* folder("multi/first")
    const second = yield* folder("multi/second")
    const project = yield* createProject({ name: "Multi", roots: [first, second], defaultRoot: null })
    expect(project.defaultRoot).toBeNull()

    const refused = yield* createSession({ projectV2ID: project.id })
    expect(refused.status).toBe(400)
    expect(refused.json).toMatchObject({ _tag: "ProjectV2ValidationError", field: "location" })

    const chosen = yield* createSession({ projectV2ID: project.id, location: { directory: second } })
    expect(chosen.status).toBe(200)
    const session = Schema.decodeUnknownSync(SessionResponse)(chosen.json)
    expect(sameDirectory(session.data.location.directory, second)).toBe(true)
  }).pipe(Effect.scoped),
)

it.live("a conversation outside a project needs an explicit, existing location", () =>
  Effect.gen(function* () {
    const { root, folder, createSession } = yield* setup
    const loose = yield* folder("loose")

    const refused = yield* createSession({ title: "No project" })
    expect(refused.status).toBe(400)
    expect(refused.json).toMatchObject({ _tag: "InvalidRequestError", field: "location" })

    const missing = yield* createSession({ title: "Missing", location: { directory: path.join(root, "gone") } })
    expect(missing.status).toBe(400)
    expect(missing.json).toMatchObject({ _tag: "InvalidRequestError", field: "location" })

    const allowed = yield* createSession({ title: "Loose", location: { directory: loose } })
    expect(allowed.status).toBe(200)
    const session = Schema.decodeUnknownSync(SessionResponse)(allowed.json)
    expect(sameDirectory(session.data.location.directory, loose)).toBe(true)
  }).pipe(Effect.scoped),
)

it.live("import resolves the project's primary folder and refuses unowned transcripts without a location", () =>
  Effect.gen(function* () {
    const { folder, call, createProject, createSession } = yield* setup
    const primary = yield* folder("import/primary")
    const secondary = yield* folder("import/secondary")
    const elsewhere = yield* folder("import/elsewhere")
    const project = yield* createProject({ name: "Import", roots: [primary, secondary], defaultRoot: secondary })
    const template = Schema.decodeUnknownSync(
      SessionResponse,
    )(yield* createSession({ location: { directory: primary } }).pipe(Effect.map((response) => response.json)))

    const imported = yield* call("/api/experimental/session/import", {
      info: { ...template.data, id: Session.ID.create(), projectV2ID: project.id },
      messages: [],
    })
    expect(imported.status).toBe(200)
    const placed = Schema.decodeUnknownSync(SessionResponse)(imported.json)
    expect(sameDirectory(placed.data.location.directory, secondary)).toBe(true)

    const unowned = yield* call("/api/experimental/session/import", {
      info: { ...template.data, id: Session.ID.create() },
      messages: [],
    })
    expect(unowned.status).toBe(400)
    expect(unowned.json).toMatchObject({ _tag: "InvalidRequestError", field: "location" })

    const outside = yield* call("/api/experimental/session/import", {
      info: { ...template.data, id: Session.ID.create(), projectV2ID: project.id },
      messages: [],
      location: { directory: elsewhere },
    })
    expect(outside.status).toBe(400)
    expect(outside.json).toMatchObject({ _tag: "ProjectV2ValidationError", field: "location" })
  }).pipe(Effect.scoped),
)
