import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "../src/auth"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const PASSWORD = "synthetic-scope-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const owner = basic(PASSWORD)

/** What a paired device would present: the server password signs the claim, the claim decides the scope. */
const scoped = (projectID: string) => {
  const token = ServerAuth.issue(
    { scope: { type: "project", projectID, credentialId: "cred_synthetic_scope" } },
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
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-scope-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const frontend = path.join(root, "frontend")
    const backend = path.join(root, "backend")
    const secret = path.join(root, "secret")
    yield* Effect.promise(() => Promise.all([fs.mkdir(frontend), fs.mkdir(backend), fs.mkdir(secret)]))
    yield* Effect.promise(() => fs.mkdir(path.join(frontend, "src")))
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
              ...(input.authorization ? { authorization: input.authorization } : {}),
            },
            body: input.body === undefined ? undefined : JSON.stringify(input.body),
          }),
        )
        return {
          status: response.status,
          body: response.status === 204 ? undefined : ((await response.json()) as Record<string, unknown>),
        }
      })
    const createProject = (name: string, roots: readonly string[]) =>
      Effect.gen(function* () {
        const response = yield* call({
          target: "/api/project-v2",
          method: "POST",
          authorization: owner,
          body: { name, roots: [...roots], defaultRoot: roots[0] },
        })
        expect(response.status).toBe(200)
        // Project endpoints answer with the record itself; session endpoints wrap it in `data`.
        return response.body as unknown as { id: string }
      })
    const createSession = (projectID: string, directory: string) =>
      Effect.gen(function* () {
        const response = yield* call({
          target: "/api/session",
          method: "POST",
          authorization: owner,
          body: { title: `session in ${directory}`, location: { directory }, projectV2ID: projectID },
        })
        expect(response.status).toBe(200)
        return (response.body as { data: { id: string } }).data
      })
    return { frontend, backend, secret, call, createProject, createSession }
  })

it.live(
  "a scoped credential reaches its own project's sessions and cannot address another project's",
  () =>
    Effect.gen(function* () {
      const { frontend, secret, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", [frontend])
      const beta = yield* createProject("Beta", [secret])
      const mine = yield* createSession(alpha.id, frontend)
      const theirs = yield* createSession(beta.id, secret)
      const credential = scoped(alpha.id)

      expect((yield* call({ target: `/api/session/${mine.id}`, authorization: credential })).status).toBe(200)

      // Refusal is the same answer an unknown session gives, so it cannot confirm the session exists.
      expect((yield* call({ target: `/api/session/${theirs.id}`, authorization: credential })).status).toBe(404)
      expect((yield* call({ target: `/api/session/ses_missing`, authorization: credential })).status).toBe(404)
      expect(
        (yield* call({ target: `/api/session/${theirs.id}`, method: "DELETE", authorization: credential })).status,
      ).toBe(404)
      // The form routes run through their own middleware, which applies the same rule.
      expect(
        (yield* call({ target: `/api/session/${theirs.id}/form`, authorization: credential })).status,
      ).toBe(404)

      // The refused delete left the row intact, so the boundary is not just a response filter.
      expect((yield* call({ target: `/api/session/${theirs.id}`, authorization: owner })).status).toBe(200)
      // The install-wide owner is unchanged: it still reaches every session.
      expect((yield* call({ target: `/api/session/${mine.id}`, authorization: owner })).status).toBe(200)
    }),
  // Booting the server harness and projecting both sessions takes about 5s on Windows.
  20000,
)

it.live(
  "a session outside any project is not reachable by a project credential",
  () =>
    Effect.gen(function* () {
      const { frontend, call, createProject } = yield* harness()
      const alpha = yield* createProject("Alpha", [frontend])
      // The owner can hold a conversation outside a project. That session names no project, and an absent
      // project must not be read as "every project" for a paired credential.
      const created = yield* call({
        target: "/api/session",
        method: "POST",
        authorization: owner,
        body: { title: "no project", location: { directory: frontend } },
      })
      expect(created.status).toBe(200)
      const id = (created.body as { data: { id: string } }).data.id

      expect((yield* call({ target: `/api/session/${id}`, authorization: scoped(alpha.id) })).status).toBe(404)
      // The owner still reaches the session it created.
      expect((yield* call({ target: `/api/session/${id}`, authorization: owner })).status).toBe(200)
    }),
  20000,
)

it.live(
  "a scoped credential cannot read, list or repoint another project",
  () =>
    Effect.gen(function* () {
      const { frontend, secret, call, createProject } = yield* harness()
      const alpha = yield* createProject("Alpha", [frontend])
      const beta = yield* createProject("Beta", [secret])
      const credential = scoped(alpha.id)

      expect((yield* call({ target: `/api/project-v2/${beta.id}`, authorization: credential })).status).toBe(404)
      expect(
        (
          yield* call({
            target: `/api/project-v2/${beta.id}`,
            method: "PATCH",
            authorization: credential,
            body: { name: "hijacked" },
          })
        ).status,
      ).toBe(404)
      // The attempted rename changed nothing.
      const stillBeta = yield* call({ target: `/api/project-v2/${beta.id}`, authorization: owner })
      expect((stillBeta.body as { name: string }).name).toBe("Beta")

      const listed = yield* call({ target: "/api/project-v2", authorization: credential })
      expect((listed.body as unknown as { id: string }[]).map((project) => project.id)).toEqual([alpha.id])

      // Its own project stays usable for everything that is not a folder change.
      expect(
        (
          yield* call({
            target: `/api/project-v2/${alpha.id}`,
            method: "PATCH",
            authorization: credential,
            body: { name: "Alpha renamed" },
          })
        ).status,
      ).toBe(200)
    }),
  // Booting the harness and creating both projects takes several seconds on Windows.
  20000,
)

it.live(
  "source folders can only be changed by the owner",
  () =>
    Effect.gen(function* () {
      const { frontend, secret, call, createProject } = yield* harness()
      const alpha = yield* createProject("Alpha", [frontend])
      const credential = scoped(alpha.id)
      const repoint = {
        target: `/api/project-v2/${alpha.id}`,
        method: "PATCH" as const,
        body: { roots: [frontend, secret], defaultRoot: frontend },
      }

      // Otherwise the project scope would be advisory: a scoped caller could attach any directory.
      expect((yield* call({ ...repoint, authorization: credential })).status).toBe(400)
      const unchanged = yield* call({ target: `/api/project-v2/${alpha.id}`, authorization: owner })
      expect((unchanged.body as { roots: string[] }).roots).toEqual([frontend])

      expect((yield* call({ ...repoint, authorization: owner })).status).toBe(200)
    }),
  // Booting the harness and creating the project takes several seconds on Windows.
  20000,
)

it.live(
  "a scoped credential cannot move its session outside the project's folders",
  () =>
    Effect.gen(function* () {
      const { frontend, secret, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", [frontend])
      const session = yield* createSession(alpha.id, frontend)
      const credential = scoped(alpha.id)
      const move = (directory: string, authorization: string) =>
        call({
          target: `/api/session/${session.id}/move`,
          method: "POST",
          authorization,
          body: { directory },
        })

      // Leaving the project would make the destination the session's location, which the file-access
      // boundary then treats as internal — so it is refused before the destination is even inspected.
      expect((yield* move(secret, credential)).status).toBe(400)
      expect((yield* move(path.join(frontend, "src"), credential)).status).toBe(204)

      // The owner's move remains an explicit user action and is unchanged.
      expect((yield* move(secret, owner)).status).toBe(204)
    }),
  // The scoped move chain boots the harness twice and takes about 7s on Windows.
  20000,
)
