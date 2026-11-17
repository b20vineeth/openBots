import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Schema } from "effect"
import { Session } from "@openbots/schema/session"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })
const SessionList = Schema.Struct({
  data: Schema.Array(Schema.toEncoded(Session.Info)),
  total: Schema.Number,
})
const decodeSession = Schema.decodeUnknownSync(SessionResponse)
const decodeList = Schema.decodeUnknownSync(SessionList)

const handlerOptions = {
  app: { version: "test" },
  database: { path: ":memory:" },
  fs: { filewatcher: false },
  models: { fetch: false },
} as const

const basic = (password: string) => `Basic ${Buffer.from(`openbots:${password}`).toString("base64")}`

function harness(options: typeof handlerOptions & { password?: string } = handlerOptions) {
  return Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-isolation-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const alpha = path.join(root, "alpha")
    const beta = path.join(root, "beta")
    yield* Effect.promise(() => Promise.all([fs.mkdir(alpha), fs.mkdir(beta)]))
    const handler = yield* ServerFetch.make(options)
    const call = (input: {
      target: string
      method?: string
      directory?: string
      body?: unknown
      authorization?: string
    }) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${input.target}`, {
            method: input.method ?? "GET",
            headers: {
              "content-type": "application/json",
              ...(input.directory ? { "x-opencode-directory": encodeURIComponent(input.directory) } : {}),
              ...(input.authorization ? { authorization: input.authorization } : {}),
            },
            body: input.body === undefined ? undefined : JSON.stringify(input.body),
          }),
        )
        return {
          status: response.status,
          body: response.status === 204 ? undefined : await response.json(),
        }
      })
    const create = (directory: string, title: string) =>
      Effect.gen(function* () {
        const response = yield* call({
          target: "/api/session",
          method: "POST",
          directory,
          body: { title, location: { directory } },
        })
        expect(response.status).toBe(200)
        return decodeSession(response.body).data
      })
    return { root, alpha, beta, call, create }
  })
}

it.live(
  "an unauthenticated client is refused and creates no session",
  Effect.gen(function* () {
    const { alpha, call } = yield* harness({ ...handlerOptions, password: "synthetic-test-password" })

    expect((yield* call({ target: "/api/session" })).status).toBe(401)
    expect((yield* call({ target: "/api/session", method: "POST", directory: alpha, body: { title: "x" } })).status).toBe(
      401,
    )
    expect(
      (
        yield* call({
          target: "/api/session",
          authorization: basic("wrong-password"),
        })
      ).status,
    ).toBe(401)

    const authorized = yield* call({
      target: "/api/session",
      authorization: basic("synthetic-test-password"),
    })
    expect(authorized.status).toBe(200)
    // The rejected POST left no row behind, so the gate is not merely a response filter.
    expect(decodeList(authorized.body)).toMatchObject({ data: [], total: 0 })

    const created = yield* call({
      target: "/api/session",
      method: "POST",
      directory: alpha,
      authorization: basic("synthetic-test-password"),
      body: { title: "authorized", location: { directory: alpha } },
    })
    expect(created.status).toBe(200)
    expect(decodeSession(created.body).data.location?.directory).toBe(alpha)
  }),
)

it.live(
  "a session keeps the placement it was created with, whatever location asks",
  Effect.gen(function* () {
    const { alpha, beta, call, create } = yield* harness()
    const inAlpha = yield* create(alpha, "alpha session")
    const inBeta = yield* create(beta, "beta session")

    // Placement is recorded at creation and the two projects stay distinct.
    expect(inAlpha.location?.directory).toBe(alpha)
    expect(inBeta.location?.directory).toBe(beta)
    expect(inAlpha.projectID).not.toBe(inBeta.projectID)

    // A session route resolves the session's own location, so a request that names another
    // directory cannot re-home it: the response still reports the session's placement.
    const foreignRead = yield* call({ target: `/api/session/${inAlpha.id}`, directory: beta })
    expect(foreignRead.status).toBe(200)
    expect(decodeSession(foreignRead.body).data.location?.directory).toBe(alpha)

    // The same holds for a mutation: it applies to the session's own location, not the requester's.
    const patched = yield* call({
      target: `/api/session/${inAlpha.id}`,
      method: "PATCH",
      directory: beta,
      body: { title: "renamed" },
    })
    expect(patched.status).toBe(204)
    const reread = decodeSession((yield* call({ target: `/api/session/${inAlpha.id}`, directory: alpha })).body).data
    expect(reread).toMatchObject({ title: "renamed", location: { directory: alpha } })

    // The neighbouring session was never touched by that request.
    const betaSession = decodeSession((yield* call({ target: `/api/session/${inBeta.id}`, directory: beta })).body).data
    expect(betaSession).toMatchObject({ title: "beta session", location: { directory: beta } })
  }),
  // Two harnesses plus the reads and the PATCH take about 4s alone and pass 5s under suite load.
  20000,
)

it.live(
  "listing is scoped by the filter, not by the requesting location",
  Effect.gen(function* () {
    const { alpha, beta, call, create } = yield* harness()
    const inAlpha = yield* create(alpha, "alpha session")
    const inBeta = yield* create(beta, "beta session")

    const byBetaDirectory = decodeList(
      (yield* call({ target: `/api/session?directory=${encodeURIComponent(beta)}`, directory: alpha })).body,
    )
    expect(byBetaDirectory.data.map((session) => session.id)).toEqual([inBeta.id])
    expect(byBetaDirectory.total).toBe(1)

    const byAlphaDirectory = decodeList(
      (yield* call({ target: `/api/session?directory=${encodeURIComponent(alpha)}`, directory: beta })).body,
    )
    expect(byAlphaDirectory.data.map((session) => session.id)).toEqual([inAlpha.id])

    const byProject = decodeList(
      (yield* call({ target: `/api/session?project=${inAlpha.projectID}`, directory: beta })).body,
    )
    expect(byProject.data.map((session) => session.id)).toEqual([inAlpha.id])

    const byUnknownProject = decodeList(
      (yield* call({ target: `/api/session?project=${"f".repeat(40)}`, directory: alpha })).body,
    )
    expect(byUnknownProject).toMatchObject({ data: [], total: 0 })

    // Recorded contract: an unfiltered list spans the server's whole store, so scoping is the
    // caller's filter and not an implicit location boundary. A change here should be deliberate.
    const unfiltered = decodeList((yield* call({ target: "/api/session", directory: alpha })).body)
    expect(new Set(unfiltered.data.map((session) => session.id))).toEqual(new Set([inAlpha.id, inBeta.id]))
  }),
)

it.live(
  "an unknown session is refused and changes nothing",
  Effect.gen(function* () {
    const { alpha, call, create } = yield* harness()
    const existing = yield* create(alpha, "untouched")
    const missing = "ses_00000000000000000000000000"

    expect((yield* call({ target: `/api/session/${missing}`, directory: alpha })).status).toBe(404)
    expect(
      (
        yield* call({
          target: `/api/session/${missing}`,
          method: "PATCH",
          directory: alpha,
          body: { title: "hijacked" },
        })
      ).status,
    ).toBe(404)
    expect((yield* call({ target: `/api/session/${missing}/message`, directory: alpha })).status).toBe(404)

    const list = decodeList((yield* call({ target: "/api/session", directory: alpha })).body)
    expect(list.data.map((session) => session.id)).toEqual([existing.id])
    expect(list.data[0]).toMatchObject({ title: "untouched", location: { directory: alpha } })
  }),
)

it.live(
  "a location that cannot be resolved is refused and leaves no session behind",
  Effect.gen(function* () {
    const { root, call, create } = yield* harness()
    const missing = path.join(root, "missing")
    const refused = yield* call({ target: "/api/model", directory: missing })
    expect(refused.status).toBe(404)
    expect(refused.body).toEqual({
      _tag: "LocationNotFoundError",
      location: { directory: missing },
      message: `Location not found: ${missing}`,
    })

    // Nothing was placed: the store is still empty for a location that does resolve.
    expect(decodeList((yield* call({ target: "/api/session" })).body)).toMatchObject({ data: [], total: 0 })
    const created = yield* create(root, "after refusal")
    expect(created.location?.directory).toBe(root)
  }),
)
