import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "../src/auth"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const PASSWORD = "synthetic-removal-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const owner = basic(PASSWORD)

/** What a paired device would present: the server password signs the claim, the claim decides the scope. */
const scoped = (projectID: string) => {
  const token = ServerAuth.issue(
    { scope: { type: "project", projectID, credentialId: "cred_synthetic_removal" } },
    config,
  )
  if (token === undefined) throw new Error("expected a scoped credential")
  return basic(token)
}

const options = {
  app: { version: "test" },
  database: { path: ":memory:" },
  fs: { filewatcher: false },
  models: { fetch: false },
  password: PASSWORD,
} as const

const harness = () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-project-removal-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const workspace = path.join(root, "workspace")
    const other = path.join(root, "other")
    yield* Effect.promise(() => Promise.all([fs.mkdir(workspace), fs.mkdir(other)]))
    const handler = yield* ServerFetch.make(options)
    const call = (input: {
      readonly target: string
      readonly method?: string
      readonly body?: unknown
      readonly authorization?: string
    }) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${input.target}`, {
            method: input.method ?? "GET",
            headers: {
              host: "opencode.local",
              "content-type": "application/json",
              authorization: input.authorization ?? owner,
            },
            body: input.body === undefined ? undefined : JSON.stringify(input.body),
          }),
        )
        return {
          status: response.status,
          body: response.status === 204 ? undefined : ((await response.json()) as Record<string, unknown>),
        }
      })
    const createProject = (name: string, directory: string) =>
      Effect.gen(function* () {
        const response = yield* call({
          target: "/api/project-v2",
          method: "POST",
          body: { name, roots: [directory], defaultRoot: directory },
        })
        expect(response.status).toBe(200)
        // SAFETY: projectV2.create returns ProjectV2.Info itself, which the status assertion above proves decoded.
        return (response.body as unknown as { id: string }).id
      })
    const createSession = (projectV2ID: string, authorization?: string) =>
      Effect.gen(function* () {
        const response = yield* call({ target: "/api/session", method: "POST", body: { projectV2ID }, authorization })
        expect(response.status).toBe(200)
        // SAFETY: session.create answers with a `data` envelope holding PublicSessionInfo.
        return (response.body as unknown as { data: { id: string } }).data.id
      })
    const archive = (projectID: string) => call({ target: `/api/project-v2/${projectID}/archive`, method: "POST" })
    return { workspace, other, call, createProject, createSession, archive }
  })

it.live(
  "a removed project keeps its history but refuses prompts, shell, commands and compaction",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const removed = yield* test.createProject("removed", test.workspace)
      const kept = yield* test.createProject("kept", test.other)
      const stale = yield* test.createSession(removed)
      const active = yield* test.createSession(kept)

      // Authorized while the project is registered.
      const allowed = yield* test.call({
        target: `/api/session/${stale}/prompt`,
        method: "POST",
        body: { text: "hello" },
      })
      expect(allowed.status).toBe(200)

      expect((yield* test.archive(removed)).status).toBe(200)

      for (const request of [
        { target: `/api/session/${stale}/prompt`, method: "POST", body: { text: "again" } },
        { target: `/api/session/${stale}/shell`, method: "POST", body: { command: "echo blocked" } },
        { target: `/api/session/${stale}/command`, method: "POST", body: { name: "init" } },
        { target: `/api/session/${stale}/compact`, method: "POST", body: {} },
      ]) {
        const response = yield* test.call(request)
        expect({ target: request.target, status: response.status }).toEqual({ target: request.target, status: 400 })
      }

      // No new conversation attaches to the removed project, while its transcript stays readable.
      expect((yield* test.call({ target: "/api/session", method: "POST", body: { projectV2ID: removed } })).status).toBe(
        404,
      )
      expect((yield* test.call({ target: `/api/session/${stale}` })).status).toBe(200)

      // The project that stayed registered is untouched.
      const stillWorking = yield* test.call({
        target: `/api/session/${active}/prompt`,
        method: "POST",
        body: { text: "still here" },
      })
      expect(stillWorking.status).toBe(200)
      // SAFETY: projectV2.list answers with the ProjectV2.Info array itself.
      const listed = (yield* test.call({ target: "/api/project-v2" })).body as unknown as { id: string }[]
      expect(listed.map((project) => project.id)).toEqual([kept])
    }),
  // Booting the harness and running eleven routes takes several seconds on Windows.
  30000,
)

it.live(
  "reopening the removed folder restores that project and its conversations",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const removed = yield* test.createProject("removed", test.workspace)
      const stale = yield* test.createSession(removed)

      expect((yield* test.archive(removed)).status).toBe(200)

      const reopened = yield* test.call({
        target: "/api/project-v2",
        method: "POST",
        body: { name: "removed again", roots: [test.workspace], defaultRoot: test.workspace },
      })
      expect(reopened.status).toBe(200)
      // SAFETY: projectV2.create returns ProjectV2.Info itself; reopening the folder must adopt the same project.
      expect((reopened.body as unknown as { id: string }).id).toBe(removed)

      // SAFETY: projectV2.list answers with the ProjectV2.Info array itself.
      const listed = (yield* test.call({ target: "/api/project-v2" })).body as unknown as { id: string }[]
      expect(listed.map((project) => project.id)).toEqual([removed])

      const prompt = yield* test.call({
        target: `/api/session/${stale}/prompt`,
        method: "POST",
        body: { text: "back again" },
      })
      expect(prompt.status).toBe(200)
    }),
  // Booting the harness and reopening takes several seconds on Windows.
  20000,
)

it.live(
  "a project credential for a removed project is refused on direct backend requests",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const removed = yield* test.createProject("removed", test.workspace)
      const stale = yield* test.createSession(removed)
      const credential = scoped(removed)

      expect((yield* test.archive(removed)).status).toBe(200)

      const prompt = yield* test.call({
        target: `/api/session/${stale}/prompt`,
        method: "POST",
        body: { text: "bypass the ui" },
        authorization: credential,
      })
      expect(prompt.status).toBe(400)

      const created = yield* test.call({
        target: "/api/session",
        method: "POST",
        body: { projectV2ID: removed },
        authorization: credential,
      })
      expect(created.status).toBe(404)
    }),
  // Booting the harness takes several seconds on Windows.
  20000,
)
