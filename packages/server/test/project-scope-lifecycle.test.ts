import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "../src/auth"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

// Project lifecycle coverage for a paired device: archive and restore, session ownership, concurrent
// callers and invalid project context. Every surface is the production handler; only the projects,
// sessions and credentials are synthetic.

const PASSWORD = "synthetic-lifecycle-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const owner = basic(PASSWORD)

/** What a paired device would present: the server password signs the claim, the claim decides the scope. */
const scoped = (projectID: string) => {
  const token = ServerAuth.issue({ scope: { type: "project", projectID, credentialId: "cred_lifecycle" } }, config)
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
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-lifecycle-scope-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const frontend = path.join(root, "frontend")
    const backend = path.join(root, "backend")
    yield* Effect.promise(() => Promise.all([fs.mkdir(frontend), fs.mkdir(backend)]))
    const handler = yield* ServerFetch.make(options)
    const call = (input: { target: string; method?: string; body?: unknown; authorization?: string }) =>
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
        return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
      })
    const project = (name: string, roots: string[]) =>
      Effect.gen(function* () {
        const created = yield* call({
          target: "/api/project-v2",
          method: "POST",
          authorization: owner,
          body: { name, roots, defaultRoot: roots[0] },
        })
        expect(created.status).toBe(200)
        return created.body as unknown as { id: string }
      })
    const session = (title: string, projectID: string, directory: string) =>
      Effect.gen(function* () {
        const created = yield* call({
          target: "/api/session",
          method: "POST",
          authorization: owner,
          body: { title, location: { directory }, projectV2ID: projectID },
        })
        expect(created.status).toBe(200)
        return (created.body as { data: { id: string } }).data
      })
    return { frontend, backend, call, project, session }
  })

it.live(
  "a scoped credential archives and restores only its own project",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const alpha = yield* test.project("Alpha", [test.frontend])
      const beta = yield* test.project("Beta", [test.backend])
      const credential = scoped(alpha.id)

      // A foreign project is refused, and refusal matches an unknown project.
      expect(
        (yield* test.call({ target: `/api/project-v2/${beta.id}/archive`, method: "POST", authorization: credential }))
          .status,
      ).toBe(404)
      expect(
        (yield* test.call({ target: `/api/project-v2/${beta.id}/restore`, method: "POST", authorization: credential }))
          .status,
      ).toBe(404)
      // The refused calls changed nothing: the owner still lists Beta as a live project.
      const listed = yield* test.call({ target: "/api/project-v2", authorization: owner })
      expect((listed.body as { id: string }[]).map((project) => project.id)).toContain(beta.id)

      // Its own project stays reachable, so the refusal is the scope and not a broken route.
      expect(
        (yield* test.call({ target: `/api/project-v2/${alpha.id}/archive`, method: "POST", authorization: credential }))
          .status,
      ).toBe(200)
      expect(
        (yield* test.call({ target: `/api/project-v2/${alpha.id}/restore`, method: "POST", authorization: credential }))
          .status,
      ).toBe(200)
    }),
  20000,
)

it.live(
  "a scoped credential cannot attach a new session to another project or another project's folders",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const alpha = yield* test.project("Alpha", [test.frontend])
      const beta = yield* test.project("Beta", [test.backend])
      yield* test.session("theirs", beta.id, test.backend)
      const credential = scoped(alpha.id)

      // Naming the foreign project is refused exactly like an unknown one.
      expect(
        (yield* test.call({
          target: "/api/session",
          method: "POST",
          authorization: credential,
          body: { title: "escalated", location: { directory: test.backend }, projectV2ID: beta.id },
        })).status,
      ).toBe(404)
      // Naming its own project does not make a foreign directory reachable.
      expect(
        (yield* test.call({
          target: "/api/session",
          method: "POST",
          authorization: credential,
          body: { title: "elsewhere", location: { directory: test.backend }, projectV2ID: alpha.id },
        })).status,
      ).not.toBe(200)
      // Its own project and folder still work.
      expect(
        (yield* test.call({
          target: "/api/session",
          method: "POST",
          authorization: credential,
          body: { title: "own", location: { directory: test.frontend }, projectV2ID: alpha.id },
        })).status,
      ).toBe(200)
    }),
  20000,
)

it.live(
  "a scoped credential cannot reassign a session to a project it does not own",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const alpha = yield* test.project("Alpha", [test.frontend])
      const beta = yield* test.project("Beta", [test.backend])
      const mine = yield* test.session("mine", alpha.id, test.frontend)

      const reassign = yield* test.call({
        target: `/api/session/${mine.id}`,
        method: "PATCH",
        authorization: scoped(alpha.id),
        body: { projectV2ID: beta.id },
      })
      expect(reassign.status).not.toBe(204)
      // A refused reassignment leaves the session attributed to its own project.
      const after = yield* test.call({ target: `/api/session/${mine.id}`, authorization: owner })
      expect((after.body as { data: { projectV2ID?: string } }).data.projectV2ID).toBe(alpha.id)
    }),
  20000,
)

it.live(
  "a scoped credential cannot create a child session under another project's parent",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const alpha = yield* test.project("Alpha", [test.frontend])
      const beta = yield* test.project("Beta", [test.backend])
      const theirs = yield* test.session("theirs", beta.id, test.backend)
      const mine = yield* test.session("mine", alpha.id, test.frontend)

      // A child inherits its parent's project, so naming a foreign parent is a request to write into
      // that project. It has to be refused exactly like an unknown parent.
      expect(
        (yield* test.call({
          target: "/api/session",
          method: "POST",
          authorization: scoped(alpha.id),
          body: { title: "child", parentID: theirs.id },
        })).status,
      ).toBe(404)
      // A child under its own project's parent still works, so the refusal is the scope.
      expect(
        (yield* test.call({
          target: "/api/session",
          method: "POST",
          authorization: scoped(alpha.id),
          body: { title: "own child", parentID: mine.id },
        })).status,
      ).toBe(200)
    }),
  20000,
)

it.live(
  "concurrent callers on different projects never see each other's sessions",
  () =>
    Effect.gen(function* () {
      const test = yield* harness()
      const alpha = yield* test.project("Alpha", [test.frontend])
      const beta = yield* test.project("Beta", [test.backend])
      const mine = yield* test.session("mine", alpha.id, test.frontend)
      const theirs = yield* test.session("theirs", beta.id, test.backend)

      // Three interleaved rounds, each issuing four requests at once, so an authorization cached per
      // process or per connection would show up as another project's session answering 200.
      const rounds = yield* Effect.forEach(
        Array.from({ length: 3 }, (_, round) => round),
        () =>
          Effect.all(
            [
              test.call({ target: `/api/session/${mine.id}`, authorization: scoped(alpha.id) }),
              test.call({ target: `/api/session/${theirs.id}`, authorization: scoped(alpha.id) }),
              test.call({ target: `/api/session/${mine.id}`, authorization: scoped(beta.id) }),
              test.call({ target: `/api/session/${theirs.id}`, authorization: scoped(beta.id) }),
            ],
            { concurrency: 4 },
          ).pipe(Effect.map((responses) => responses.map((response) => response.status))),
        { concurrency: 3 },
      )
      expect(rounds).toEqual([
        [200, 404, 404, 200],
        [200, 404, 404, 200],
        [200, 404, 404, 200],
      ])
    }),
  20000,
)
