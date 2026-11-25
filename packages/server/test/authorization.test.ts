import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "@openbots/server/auth"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const PASSWORD = "synthetic-test-password"
const config = { password: Option.some(PASSWORD), username: "openbots" }
const basic = (secret: string) => `Basic ${Buffer.from(`openbots:${secret}`).toString("base64")}`
const options = {
  app: { version: "test" },
  database: { path: ":memory:" },
  fs: { filewatcher: false },
  models: { fetch: false },
  password: PASSWORD,
} as const

function credential(scope: ServerAuth.IssueInput["scope"], ttlSeconds?: number) {
  const token = ServerAuth.issue({ scope, ttlSeconds }, config)
  if (token === undefined) throw new Error("expected a credential")
  return token
}

const owner = credential({ type: "owner" })
const project = credential({ type: "project", projectID: "prj_synthetic", credentialId: "cred_synthetic" })

function harness() {
  return Effect.gen(function* () {
    const handler = yield* ServerFetch.make(options)
    const call = (input: { target?: string; method?: string; headers?: Record<string, string> } = {}) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://opencode.local${input.target ?? "/api/session"}`, {
            method: input.method ?? "GET",
            // A synthetic Request does not derive `host`, and the cookie name and same-origin rule both read it.
            headers: { host: "opencode.local", ...input.headers },
          }),
        )
        const body = response.headers.get("content-type")?.includes("json")
          ? await response.json()
          : await response.text()
        return { status: response.status, body, setCookie: response.headers.get("set-cookie") }
      })
    return { call }
  })
}

it.live("requests without a verified credential are refused", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    const refused: Record<string, string>[] = [
      {},
      { authorization: basic("wrong-password") },
      // A version 1 token is an expiry and a signature: it carries no scope, so it authenticates nobody.
      { authorization: basic(`${Math.floor(Date.now() / 1000) + 600}.${"a".repeat(43)}`) },
      { authorization: basic(`${owner}x`) },
      { authorization: basic(owner.replace("v2.", "v3.")) },
      { authorization: basic(credential({ type: "owner" }, -5)) },
      { authorization: `Basic ${Buffer.from("custom:secret").toString("base64")}` },
      { authorization: `Bearer ${owner}` },
    ]
    for (const headers of refused) {
      const response = yield* call({ headers })
      expect(response.status).toBe(401)
      expect((response.body as { _tag: string })._tag).toBe("UnauthorizedError")
    }
  }),
)

it.live("the owner password and a signed credential both authenticate the caller", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    expect((yield* call({ headers: { authorization: basic(PASSWORD) } })).status).toBe(200)
    expect((yield* call({ headers: { authorization: basic(owner) } })).status).toBe(200)
    // Phase A establishes who the caller is; it does not yet restrict what that caller may reach. The project
    // credential therefore authenticates here, and Phases B and C are what turn its scope into a boundary.
    expect((yield* call({ headers: { authorization: basic(project) } })).status).toBe(200)
    // `/api/session` is an unfiltered store read today, so this asserts nothing about isolation.
    expect((yield* call({ headers: { authorization: basic(PASSWORD) } })).body).toMatchObject({ data: [], total: 0 })
  }),
)

it.live("concurrent requests never share a caller", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    const cases: { headers: Record<string, string>; status: number }[] = [
      { headers: { authorization: basic(PASSWORD) }, status: 200 },
      { headers: { authorization: basic(project) }, status: 200 },
      { headers: { authorization: basic("wrong-password") }, status: 401 },
      { headers: {}, status: 401 },
      { headers: { authorization: basic(`${owner}x`) }, status: 401 },
    ]
    const requests = Array.from({ length: 40 }, (_, index) => cases[index % cases.length])
    const responses = yield* Effect.promise(() =>
      Promise.all(requests.map((request) => Effect.runPromise(call({ headers: request.headers })))),
    )
    expect(responses.map((response) => response.status)).toEqual(requests.map((request) => request.status))
  }),
)

it.live("the session cookie is honored only for same-origin requests", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    const cookie = `openbots_session=${owner}`
    expect((yield* call({ headers: { cookie } })).status).toBe(200)
    expect((yield* call({ headers: { cookie, origin: "http://opencode.local" } })).status).toBe(200)
    // A sibling port on the same host still receives the cookie, so a foreign origin must not be able to use it.
    expect((yield* call({ headers: { cookie, origin: "http://opencode.local:1" } })).status).toBe(401)
    expect((yield* call({ headers: { cookie: `${cookie}x` } })).status).toBe(401)
  }),
)

it.live("pairing redeems no credential while per-device revocation is undecided", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    const pair = yield* call({ target: "/api/pair", method: "POST", headers: { authorization: basic(PASSWORD) } })
    expect(pair.status).toBe(200)
    const { code } = pair.body as { code: string }

    // The browser path issues no cookie, and the API path issues no token, because neither could be revoked on its own.
    const browser = yield* call({ target: `/auth/connect/${code}`, headers: { accept: "text/html" } })
    expect(browser.status).toBe(401)
    expect(browser.setCookie).toBeNull()
    expect(browser.body).toContain("revocation")

    // The code was consumed, so a retry cannot produce a credential either.
    const client = yield* call({ target: `/auth/connect/${code}` })
    expect(client.status).toBe(401)
    expect((client.body as { _tag: string })._tag).toBe("UnauthorizedError")
    expect((yield* call({ target: "/auth/connect/unknown" })).status).toBe(401)
  }),
)

it.live("serves the read-only marketplace catalog only to a credentialed caller", () =>
  Effect.gen(function* () {
    const { call } = yield* harness()
    expect((yield* call({ target: "/api/catalog" })).status).toBe(401)

    const allowed = yield* call({ target: "/api/catalog", headers: { authorization: basic(PASSWORD) } })
    expect(allowed.status).toBe(200)
    const view = allowed.body as {
      trust: string
      entries: unknown[]
      source: { official: boolean }
      state: { present: boolean }
    }
    // The route reads the snapshot only: whether one exists depends on the host, but it never fetches.
    expect(view.trust).toBe("schema-only")
    expect(Array.isArray(view.entries)).toBe(true)
    expect(view.source.official).toBe(true)
    expect(typeof view.state.present).toBe("boolean")
  }),
)
