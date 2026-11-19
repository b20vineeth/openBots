import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "../src/auth"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const PASSWORD = "synthetic-location-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const owner = basic(PASSWORD)

/** What a paired device would present: the server password signs the claim, the claim decides the scope. */
const scoped = (projectID: string) => {
  const token = ServerAuth.issue(
    { scope: { type: "project", projectID, credentialId: "cred_synthetic_location" } },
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

/** A location-scoped request names its directory in the query, exactly as the generated client does. */
const at = (route: string, directory: string) => `${route}?location[directory]=${encodeURIComponent(directory)}`

const harness = () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-location-scope-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const frontend = path.join(root, "frontend")
    const backend = path.join(root, "backend")
    const elsewhere = path.join(root, "elsewhere")
    yield* Effect.promise(() => Promise.all([fs.mkdir(frontend), fs.mkdir(backend), fs.mkdir(elsewhere)]))
    yield* Effect.promise(() => fs.mkdir(path.join(frontend, "src")))
    yield* Effect.promise(() => fs.writeFile(path.join(backend, "only-in-backend.txt"), "backend"))
    const handler = yield* ServerFetch.make(options)
    const call = (input: {
      readonly target: string
      readonly method?: string
      readonly body?: unknown
      readonly raw?: string
      readonly authorization?: string
      readonly directoryHeader?: string
    }) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${input.target}`, {
            method: input.method ?? "GET",
            headers: {
              host: "opencode.local",
              "content-type": input.raw === undefined ? "application/json" : "application/octet-stream",
              ...(input.authorization ? { authorization: input.authorization } : {}),
              ...(input.directoryHeader ? { "x-opencode-directory": encodeURIComponent(input.directoryHeader) } : {}),
            },
            body: input.raw ?? (input.body === undefined ? undefined : JSON.stringify(input.body)),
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
        return response.body as unknown as { id: string }
      })
    return { frontend, backend, elsewhere, call, createProject }
  })

it.live("a scoped credential keeps its own project's folders, including nested ones", () =>
  Effect.gen(function* () {
    const test = yield* harness()
    const project = yield* test.createProject("frontend", [test.frontend])
    const credential = scoped(project.id)

    for (const target of [
      at("/api/location", test.frontend),
      at("/api/config", test.frontend),
      at("/api/config", path.join(test.frontend, "src")),
      at("/api/fs/list", path.join(test.frontend, "src")),
      at("/api/shell", test.frontend),
    ]) {
      const response = yield* test.call({ target, authorization: credential })
      expect({ target, status: response.status }).toEqual({ target, status: 200 })
    }
  }),
  // Booting the harness and creating its projects takes several seconds on Windows.
  20000,
)

it.live("a scoped credential cannot address another project's directory on any location route", () =>
  Effect.gen(function* () {
    const test = yield* harness()
    const frontend = yield* test.createProject("frontend", [test.frontend])
    yield* test.createProject("backend", [test.backend])
    const credential = scoped(frontend.id)
    const written = path.join(test.backend, "written-by-scoped.txt")

    const requests = [
      { target: at("/api/location", test.backend) },
      { target: at("/api/config", test.backend) },
      { target: at("/api/fs/list", test.backend) },
      { target: at("/api/shell", test.backend) },
      {
        target: `${at("/api/experimental/fs/write", test.backend)}&path=${encodeURIComponent(written)}`,
        method: "POST",
        raw: "written",
      },
    ]
    for (const request of requests) {
      const response = yield* test.call({ ...request, authorization: credential })
      expect({ target: request.target, status: response.status }).toEqual({ target: request.target, status: 404 })
    }

    // A refused location must not have run any of the work behind it.
    expect(yield* Effect.promise(() => fs.readdir(test.backend))).toEqual(["only-in-backend.txt"])
  }),
  // Booting the harness twice and driving five routes takes several seconds on Windows.
  20000,
)

it.live("a directory named by header is authorized exactly like one named by query", () =>
  Effect.gen(function* () {
    const test = yield* harness()
    const frontend = yield* test.createProject("frontend", [test.frontend])
    yield* test.createProject("backend", [test.backend])
    const credential = scoped(frontend.id)

    expect((yield* test.call({ target: "/api/config", directoryHeader: test.frontend, authorization: credential })).status).toBe(
      200,
    )
    expect((yield* test.call({ target: "/api/config", directoryHeader: test.backend, authorization: credential })).status).toBe(
      404,
    )
  }),
  // Booting the harness and creating both projects takes several seconds on Windows.
  20000,
)

it.live("a directory outside every project is not a location a scoped credential owns", () =>
  Effect.gen(function* () {
    const test = yield* harness()
    const project = yield* test.createProject("frontend", [test.frontend])
    const response = yield* test.call({ target: at("/api/config", test.elsewhere), authorization: scoped(project.id) })
    expect(response.status).toBe(404)
  }),
  // Booting the harness takes several seconds on Windows.
  20000,
)

it.live("the owner and the open local server still reach every directory", () =>
  Effect.gen(function* () {
    const test = yield* harness()
    yield* test.createProject("backend", [test.backend])

    for (const target of [at("/api/config", test.backend), at("/api/fs/list", test.backend), at("/api/shell", test.backend)]) {
      expect((yield* test.call({ target, authorization: owner })).status).toBe(200)
    }

    const open = yield* ServerFetch.make({ app: { version: "test" }, database: { path: ":memory:" }, fs: { filewatcher: false }, models: { fetch: false } })
    const response = yield* Effect.promise(() =>
      open(
        new Request(`http://opencode.local${at("/api/config", test.backend)}`, {
          headers: { host: "opencode.local" },
        }),
      ),
    )
    expect(response.status).toBe(200)
  }),
  // Reaching every directory through the open server takes about 5.5s on Windows.
  20000,
)
