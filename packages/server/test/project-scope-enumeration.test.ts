import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, setDefaultTimeout } from "bun:test"
import { Session } from "@openbots/core/session"
import { SessionExecution } from "@openbots/core/session/execution"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Effect, Layer, Option } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerAuth } from "../src/auth"
import { ServerFetch } from "../src/fetch"

setDefaultTimeout(60_000)

const PASSWORD = "synthetic-enumeration-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const owner = basic(PASSWORD)

/** A paired device presents a claim the server password signed; the claim decides its scope. */
const scoped = (projectID: string, ttlSeconds?: number) => {
  const token = ServerAuth.issue(
    { scope: { type: "project", projectID, credentialId: "cred_synthetic_enumeration" }, ttlSeconds },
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
  events: { persist: true },
  password: PASSWORD,
} as const

type SessionRow = { id: string; title: string; projectV2ID?: string }
type ListRow = { data: SessionRow[]; total: number; cursor: { previous?: string; next?: string } }

/**
 * A real server over a temporary database with its own credentials and authentication middleware. Only
 * the execution coordinator is replaced, because that service owns the meaning of "active" and a test
 * cannot start real model turns; every surface under test is the production one.
 */
function harness(active: string[] = []) {
  return Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "opencode-enumeration-"))),
      (directory) => Effect.promise(() => fs.rm(directory, { recursive: true, force: true })),
    )
    const frontend = path.join(root, "frontend")
    const backend = path.join(root, "backend")
    yield* Effect.promise(() => Promise.all([fs.mkdir(frontend), fs.mkdir(backend)]))
    const execution = Layer.effect(
      SessionExecution.Service,
      Effect.succeed(
        SessionExecution.Service.of({
          active: Effect.sync(() => new Set(active.map((sessionID) => Session.ID.make(sessionID)))),
          isActive: (sessionID) => Effect.sync(() => active.includes(sessionID)),
          resume: () => Effect.void,
          wake: () => Effect.void,
          interrupt: () => Effect.succeed(false),
          awaitIdle: () => Effect.void,
        }),
      ),
    )
    const handler = yield* ServerFetch.make(options, {
      overrides: [
        SessionExecution.node.replace(
          makeGlobalNode({ service: SessionExecution.Service, layer: execution, deps: [] }),
        ),
      ],
    })
    const call = (input: { target: string; method?: string; body?: unknown; authorization?: string }) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          handler(
            new Request(`http://opencode.local${input.target}`, {
              method: input.method ?? "GET",
              headers: {
                host: "opencode.local",
                "content-type": "application/json",
                ...(input.authorization ? { authorization: input.authorization } : {}),
              },
              body: input.body === undefined ? undefined : JSON.stringify(input.body),
            }),
          ),
        )
        const streaming = response.headers.get("content-type")?.includes("event-stream") ?? false
        const body =
          response.status === 204 || streaming
            ? undefined
            : ((yield* Effect.promise(() => response.json())) as Record<string, unknown>)
        return { status: response.status, body, response, streaming }
      })
    const createProject = (name: string, directory: string) =>
      Effect.gen(function* () {
        const created = yield* call({
          target: "/api/project-v2",
          method: "POST",
          authorization: owner,
          body: { name, roots: [directory], defaultRoot: directory },
        })
        expect(created.status).toBe(200)
        return created.body as unknown as { id: string }
      })
    const createSession = (projectID: string, directory: string, title: string) =>
      Effect.gen(function* () {
        const created = yield* call({
          target: "/api/session",
          method: "POST",
          authorization: owner,
          body: { title, location: { directory }, projectV2ID: projectID },
        })
        expect(created.status).toBe(200)
        return (created.body as { data: SessionRow }).data
      })
    const list = (authorization: string, query = "") =>
      Effect.gen(function* () {
        const listed = yield* call({ target: `/api/session${query}`, authorization })
        expect(listed.status).toBe(200)
        return listed.body as unknown as ListRow
      })
    return { frontend, backend, active, call, createProject, createSession, list }
  })
}

/** Read SSE frames until `done` is satisfied; bounded so a withheld event cannot hang the test. */
async function readFrames(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  done: (text: string) => boolean,
  timeoutMs = 10_000,
) {
  const decoder = new TextDecoder()
  let text = ""
  const deadline = Date.now() + timeoutMs
  while (!done(text)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error(`timed out waiting for frames; received ${text}`)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out; received ${text}`)), remaining)
    })
    const chunk = await Promise.race([reader.read(), timedOut]).finally(() => clearTimeout(timer))
    if (chunk.done) return text
    text += decoder.decode(chunk.value, { stream: true })
  }
  return text
}

const frameCount = (text: string) => text.split("\n\n").filter((frame) => frame.startsWith("data: ")).length

it.live(
  "lists only the authorized project's sessions, with authorized totals and pagination",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, createProject, createSession, list } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const beta = yield* createProject("Beta", backend)
      // Interleaved creation: a global ordering that alternates projects cannot leave foreign gaps.
      const a1 = yield* createSession(alpha.id, frontend, "alpha one")
      const b1 = yield* createSession(beta.id, backend, "beta one")
      const a2 = yield* createSession(alpha.id, frontend, "alpha two")
      const b2 = yield* createSession(beta.id, backend, "beta two")
      const a3 = yield* createSession(alpha.id, frontend, "alpha three")
      const b3 = yield* createSession(beta.id, backend, "beta three")
      const credential = scoped(alpha.id)
      const foreignSessions = [b1.id, b2.id, b3.id]

      const all = yield* list(credential)
      expect(all.data.map((session) => session.id).sort()).toEqual([a1.id, a2.id, a3.id].sort())
      expect(all.total).toBe(3)
      // No foreign identifier, title or path survives in the body.
      const serialized = JSON.stringify(all)
      for (const foreign of foreignSessions) expect(serialized).not.toContain(foreign)
      expect(serialized).not.toContain("beta ")
      expect(serialized).not.toContain(backend)

      // Three authorized rows at page size two: 2 + 1, then a valid empty page with the same total.
      const page1 = yield* list(credential, "?limit=2")
      expect(page1.data).toHaveLength(2)
      expect(page1.total).toBe(3)
      expect(page1.cursor.next).toBeDefined()
      const page2 = yield* list(credential, `?limit=2&cursor=${encodeURIComponent(page1.cursor.next!)}`)
      expect(page2.data).toHaveLength(1)
      expect(page2.total).toBe(3)
      expect([...page1.data, ...page2.data].map((session) => session.id).sort()).toEqual(
        [a1.id, a2.id, a3.id].sort(),
      )
      const page3 = yield* list(credential, `?limit=2&cursor=${encodeURIComponent(page2.cursor.next!)}`)
      expect(page3.data).toEqual([])
      expect(page3.total).toBe(3)

      // A cursor minted for the owner cannot widen a scoped caller: scope is re-derived per request.
      const ownerPage = yield* list(owner, "?limit=2")
      expect(ownerPage.total).toBe(6)
      const viaOwnerCursor = yield* list(credential, `?limit=2&cursor=${encodeURIComponent(ownerPage.cursor.next!)}`)
      expect(viaOwnerCursor.total).toBe(3)
      for (const session of viaOwnerCursor.data) expect([a1.id, a2.id, a3.id]).toContain(session.id)

      // The cursor does not carry foreign session identifiers.
      const decoded = Buffer.from(page1.cursor.next!, "base64url").toString("utf8")
      for (const foreign of foreignSessions) expect(decoded).not.toContain(foreign)

      // The owner's unfiltered view is unchanged.
      expect((yield* list(owner)).total).toBe(6)
    }),
)

it.live(
  "a forged project selection cannot widen the authorized scope",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, createProject, createSession, list } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const beta = yield* createProject("Beta", backend)
      yield* createSession(alpha.id, frontend, "alpha one")
      const foreign = yield* createSession(beta.id, backend, "beta one")
      const credential = scoped(alpha.id)

      // The requested filter is intersected with the caller's scope, so it can never widen it.
      const forgedProject = yield* list(credential, `?projectV2=${foreign.projectV2ID}`)
      expect(forgedProject.data).toEqual([])
      expect(forgedProject.total).toBe(0)

      const forgedDirectory = yield* list(credential, `?directory=${encodeURIComponent(backend)}`)
      expect(forgedDirectory.data).toEqual([])
      expect(forgedDirectory.total).toBe(0)

      // The same endpoint still answers normally for a project the caller may read.
      expect((yield* list(credential, `?directory=${encodeURIComponent(frontend)}`)).total).toBe(1)
    }),
)

it.live(
  "reports only the authorized project's active sessions",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, active, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const beta = yield* createProject("Beta", backend)
      const mine = yield* createSession(alpha.id, frontend, "alpha one")
      const theirs = yield* createSession(beta.id, backend, "beta one")
      // The active set is the execution coordinator's; naming both projects proves the filter.
      active.push(mine.id, theirs.id)

      const asAlpha = yield* call({ target: "/api/session/active", authorization: scoped(alpha.id) })
      expect(Object.keys((asAlpha.body as { data: Record<string, unknown> }).data)).toEqual([mine.id])

      const asBeta = yield* call({ target: "/api/session/active", authorization: scoped(beta.id) })
      expect(Object.keys((asBeta.body as { data: Record<string, unknown> }).data)).toEqual([theirs.id])

      const asOwner = yield* call({ target: "/api/session/active", authorization: owner })
      expect(Object.keys((asOwner.body as { data: Record<string, unknown> }).data).sort()).toEqual(
        [mine.id, theirs.id].sort(),
      )
    }),
)

it.live(
  "serves a session's own log and refuses a foreign session's log",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const beta = yield* createProject("Beta", backend)
      const mine = yield* createSession(alpha.id, frontend, "alpha one")
      const theirs = yield* createSession(beta.id, backend, "beta one")
      const credential = scoped(alpha.id)

      const refused = yield* call({
        target: `/api/experimental/session/${theirs.id}/log`,
        authorization: credential,
      })
      expect(refused.status).toBe(404)
      // The refusal is the same answer an unknown session gives, so it cannot confirm existence.
      expect(refused.body).toMatchObject({ _tag: "SessionNotFoundError" })
      expect(
        (yield* call({ target: "/api/experimental/session/ses_unknown/log", authorization: credential })).status,
      ).toBe(404)

      const own = yield* call({ target: `/api/experimental/session/${mine.id}/log`, authorization: credential })
      expect(own.status).toBe(200)
      expect(own.streaming).toBe(true)
      const reader = own.response.body!.getReader()
      const ownText = yield* Effect.promise(() =>
        readFrames(reader, (received) => received.includes(mine.id)).finally(() => reader.cancel()),
      )
      expect(ownText).toContain(mine.id)
      expect(ownText).not.toContain(theirs.id)

      // The owner still reads the foreign log.
      const ownerRead = yield* call({ target: `/api/experimental/session/${theirs.id}/log`, authorization: owner })
      expect(ownerRead.status).toBe(200)
      yield* Effect.promise(async () => {
        await ownerRead.response.body?.cancel()
      })
    }),
)

it.live(
  "delivers only the authorized project's events to a scoped subscriber",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const beta = yield* createProject("Beta", backend)

      const alphaStream = yield* call({ target: "/api/event", authorization: scoped(alpha.id) })
      const betaStream = yield* call({ target: "/api/event", authorization: scoped(beta.id) })
      const ownerStream = yield* call({ target: "/api/event", authorization: owner })
      expect(alphaStream.streaming).toBe(true)
      expect(betaStream.streaming).toBe(true)
      expect(ownerStream.streaming).toBe(true)
      const alphaReader = alphaStream.response.body!.getReader()
      const betaReader = betaStream.response.body!.getReader()
      const ownerReader = ownerStream.response.body!.getReader()
      yield* Effect.acquireRelease(Effect.void, () =>
        Effect.promise(() => Promise.all([alphaReader.cancel(), betaReader.cancel(), ownerReader.cancel()])),
      )

      // Wait for `server.connected` before publishing, so every subscription is live first.
      for (const reader of [alphaReader, betaReader, ownerReader])
        yield* Effect.promise(() => readFrames(reader, (received) => frameCount(received) >= 1))

      const betaSession = yield* createSession(beta.id, backend, "beta one")
      const alphaSession = yield* createSession(alpha.id, frontend, "alpha one")

      const alphaText = yield* Effect.promise(() =>
        readFrames(alphaReader, (received) => received.includes(alphaSession.id)),
      )
      const betaText = yield* Effect.promise(() => readFrames(betaReader, (received) => received.includes(betaSession.id)))
      const ownerText = yield* Effect.promise(() =>
        readFrames(ownerReader, (received) => received.includes(betaSession.id)),
      )

      // The foreign session's event was published first, so its absence upstream is ordering, not luck.
      expect(alphaText).toContain(alphaSession.id)
      expect(alphaText).not.toContain(betaSession.id)
      expect(alphaText).not.toContain(beta.id)
      expect(betaText).toContain(betaSession.id)
      expect(betaText).not.toContain(alphaSession.id)
      expect(ownerText).toContain(betaSession.id)
    }),
)

it.live(
  "refuses a missing, invalid or expired credential on every covered surface",
  () =>
    Effect.gen(function* () {
      const { frontend, call, createProject, createSession } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const session = yield* createSession(alpha.id, frontend, "alpha one")
      const expired = scoped(alpha.id, -60)
      // A correctly shaped version 2 token signed by another secret: the signature is what fails.
      const forged =
        "Basic " +
        Buffer.from(
          `openbots:${ServerAuth.issue(
            { scope: { type: "project", projectID: alpha.id, credentialId: "cred_other" } },
            { password: Option.some("another-password"), username: "openbots" },
          )}`,
        ).toString("base64")

      for (const target of [
        "/api/session",
        "/api/session/active",
        "/api/event",
        `/api/experimental/session/${session.id}/log`,
      ])
        for (const authorization of [undefined, forged, expired, basic("wrong-password")])
          expect((yield* call({ target, authorization })).status).toBe(401)
    }),
)

it.live(
  "a credential whose project holds no sessions sees an empty authorized view",
  () =>
    Effect.gen(function* () {
      const { frontend, backend, call, createProject, createSession, list } = yield* harness()
      const alpha = yield* createProject("Alpha", frontend)
      const empty = yield* createProject("Empty", backend)
      yield* createSession(alpha.id, frontend, "alpha one")
      const credential = scoped(empty.id)

      const listed = yield* list(credential)
      expect(listed.data).toEqual([])
      expect(listed.total).toBe(0)

      const active = yield* call({ target: "/api/session/active", authorization: credential })
      expect(active.body).toEqual({ data: {} })

      const stream = yield* call({ target: "/api/event", authorization: credential })
      expect(stream.streaming).toBe(true)
      const reader = stream.response.body!.getReader()
      yield* Effect.acquireRelease(Effect.void, () => Effect.promise(() => reader.cancel()))
      yield* Effect.promise(() => readFrames(reader, (received) => frameCount(received) >= 1))
    }),
)
