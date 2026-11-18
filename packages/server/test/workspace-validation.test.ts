import { expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Schema } from "effect"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { Session } from "@openbots/schema/session"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const options = {
  app: { version: "test-version" },
  database: { path: ":memory:" },
  config: { project: false },
  models: { fetch: false },
  fs: { filewatcher: false },
} as const

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
})

it.live("refuses a chat in a project that has no workspace folder", () =>
  Effect.gen(function* () {
    const handler = yield* ServerFetch.make(options)
    const created = yield* Effect.promise(() =>
      handler(new Request("http://opencode.local/api/project-v2", json({ name: "No Folder" }))),
    )
    expect(created.status).toBe(200)
    const project = Schema.decodeUnknownSync(ProjectV2.Info)(yield* Effect.promise(() => created.json()))

    // The project exists but names no folder, so there is no directory a chat could safely run in.
    const response = yield* Effect.promise(() =>
      handler(
        new Request("http://opencode.local/api/session", json({ projectV2ID: project.id })),
      ),
    )

    expect(response.status).toBe(400)
    expect(yield* Effect.promise(() => response.json())).toMatchObject({
      _tag: "ProjectV2ValidationError",
      kind: "PROJECT_WORKSPACE_NOT_CONFIGURED",
    })
  }),
)

it.live("creates the chat in the folder the project configured", () =>
  Effect.gen(function* () {
    const workspace = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openbots-workspace-")))
    const handler = yield* ServerFetch.make(options)
    const created = yield* Effect.promise(() =>
      handler(
        new Request(
          "http://opencode.local/api/project-v2",
          json({ name: "Has Folder", roots: [workspace.path], defaultRoot: workspace.path }),
        ),
      ),
    )
    expect(created.status).toBe(200)
    const project = Schema.decodeUnknownSync(ProjectV2.Info)(yield* Effect.promise(() => created.json()))

    const response = yield* Effect.promise(() =>
      handler(new Request("http://opencode.local/api/session", json({ projectV2ID: project.id }))),
    )

    expect(response.status).toBe(200)
    const session = Schema.decodeUnknownSync(Schema.Struct({ data: Session.Info }))(
      yield* Effect.promise(() => response.json()),
    ).data
    expect(path.resolve(session.location.directory)).toBe(path.resolve(workspace.path))
  }),
  // A created chat boots its location graph, which inspects the hosting tools on this machine.
  { timeout: 30_000 },
)

it.live("refuses a chat once the project's folder is gone", () =>
  Effect.gen(function* () {
    const workspace = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openbots-gone-workspace-")))
    const directory = path.join(workspace.path, "project")
    yield* Effect.promise(() => fs.mkdir(directory))
    const handler = yield* ServerFetch.make(options)
    const created = yield* Effect.promise(() =>
      handler(
        new Request(
          "http://opencode.local/api/project-v2",
          json({ name: "Gone Folder", roots: [directory], defaultRoot: directory }),
        ),
      ),
    )
    expect(created.status).toBe(200)
    const project = Schema.decodeUnknownSync(ProjectV2.Info)(yield* Effect.promise(() => created.json()))

    // The folder was configured while it existed, so only the server can prove it is unusable now.
    yield* Effect.promise(() => fs.rm(directory, { recursive: true, force: true }))
    const response = yield* Effect.promise(() =>
      handler(new Request("http://opencode.local/api/session", json({ projectV2ID: project.id }))),
    )

    expect(response.status).toBe(400)
    expect(yield* Effect.promise(() => response.json())).toMatchObject({
      _tag: "InvalidRequestError",
      kind: "PROJECT_WORKSPACE_INVALID",
    })
  }),
)
