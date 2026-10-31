import { describe, expect, test } from "bun:test"
import { base64Encode } from "@openbots/util/encode"
import { ServerConnection } from "@/runtime/server/registry"
import { parseRestoreTarget, restoreStartupRoute, type SessionLookup } from "./restore"

const local = "http://127.0.0.1:4096"
const remote = "http://studio.test"

const connection = (url: string): ServerConnection.Any => ({ type: "http", http: { url } })

const href = (server: string, sessionID: string, suffix = "") =>
  `/server/${base64Encode(server)}/session/${sessionID}${suffix}`

const session = (directory?: string) => ({ location: directory === undefined ? {} : { directory } })

const lookup =
  (detail: ReturnType<typeof session>): SessionLookup =>
  async () =>
    detail

describe("parseRestoreTarget", () => {
  test("reads the server and session out of a saved conversation route", () => {
    const url = href(local, "ses_abc123", "?view=review#file")

    expect(parseRestoreTarget(url)).toEqual({
      type: "session",
      server: ServerConnection.Key.make(local),
      sessionID: "ses_abc123",
      url,
    })
  })

  test("rejects a server segment that is not canonical base64 of a key", () => {
    expect(parseRestoreTarget("/server/not-base64/session/ses_abc").type).toBe("invalid")
    expect(parseRestoreTarget(`/server/${base64Encode(local)}/session/ses_abc#x`).type).toBe("session")
    // A re-encoded segment that does not round-trip would name a different server.
    expect(parseRestoreTarget(`/server/${base64Encode(local)}x/session/ses_abc`).type).toBe("invalid")
  })

  test("rejects an identifier the server never issues", () => {
    for (const id of ["nope", "ses", "", "ses_abc/extra", "%zz"]) {
      expect(parseRestoreTarget(href(local, id)).type).toBe("invalid")
    }
  })

  test("keeps routes that need no session validation", () => {
    for (const url of ["/", "/new-session?draftId=1", "/new-session", `/server/${base64Encode(local)}/tasks?tab=1`]) {
      expect(parseRestoreTarget(url)).toEqual({ type: "route", url })
    }
  })

  test("rejects lookalike and traversal routes", () => {
    for (const url of [
      `/server/${base64Encode(local)}/session/ses_abc/extra`,
      `/server/${base64Encode(local)}/tasks/../settings`,
      "/server//session/ses_abc",
    ]) {
      expect(parseRestoreTarget(url).type).toBe("invalid")
    }
  })
})

describe("restoreStartupRoute", () => {
  test("keeps a valid saved session, including its query and fragment", async () => {
    const url = href(local, "ses_abc123", "?view=review#file")

    expect(
      await restoreStartupRoute({
        url,
        servers: [connection(local)],
        lookup: lookup(session("/work/project")),
      }),
    ).toBe(url)
  })

  test("falls back when the session no longer exists", async () => {
    expect(
      await restoreStartupRoute({
        url: href(local, "ses_gone"),
        servers: [connection(local)],
        lookup: async () => {
          throw new Error("Session not found")
        },
      }),
    ).toBe("/")
  })

  test("falls back without a request when the server is not available", async () => {
    let calls = 0

    const result = await restoreStartupRoute({
      url: href(remote, "ses_abc"),
      servers: [connection(local)],
      lookup: async () => {
        calls++
        return session("/work")
      },
    })

    expect(result).toBe("/")
    expect(calls).toBe(0)
  })

  test("falls back without reading an invalid identifier", async () => {
    let calls = 0

    const result = await restoreStartupRoute({
      url: href(local, "not-a-session"),
      servers: [connection(local)],
      lookup: async () => {
        calls++
        return session("/work")
      },
    })

    expect(result).toBe("/")
    expect(calls).toBe(0)
  })

  test("a session that reports no workspace is not restored", async () => {
    expect(
      await restoreStartupRoute({
        url: href(local, "ses_abc"),
        servers: [connection(local)],
        lookup: lookup(session(undefined)),
      }),
    ).toBe("/")
  })

  test("a slow server cannot hold startup open", async () => {
    const slow: SessionLookup = ({ signal }) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(session("/work")), 200)
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer)
            reject(new Error("aborted"))
          },
          { once: true },
        )
      })

    const started = Date.now()

    expect(
      await restoreStartupRoute({
        url: href(local, "ses_slow"),
        servers: [connection(local)],
        lookup: slow,
        timeoutMs: 25,
      }),
    ).toBe("/")
    expect(Date.now() - started).toBeLessThan(150)
  })

  test("windows reopening the same session share one request", async () => {
    let calls = 0
    const shared: SessionLookup = async () => {
      calls++
      await Bun.sleep(10)
      return session("/work")
    }

    const url = href(local, "ses_shared")
    const results = await Promise.all([
      restoreStartupRoute({ url, servers: [connection(local)], lookup: shared }),
      restoreStartupRoute({ url, servers: [connection(local)], lookup: shared }),
    ])

    expect(results).toEqual([url, url])
    expect(calls).toBe(1)
  })

  test("different windows keep their own destinations", async () => {
    const first = href(local, "ses_first")
    const second = href(remote, "ses_second")
    const servers = [connection(local), connection(remote)]
    const seen: string[] = []

    const read: SessionLookup = async ({ sessionID }) => {
      seen.push(sessionID)
      return session("/work")
    }

    expect(await restoreStartupRoute({ url: first, servers, lookup: read })).toBe(first)
    expect(await restoreStartupRoute({ url: second, servers, lookup: read })).toBe(second)
    expect(seen).toEqual(["ses_first", "ses_second"])
  })

  test("routes that are not conversations are left alone", async () => {
    let calls = 0
    const read: SessionLookup = async () => {
      calls++
      return session("/work")
    }

    expect(await restoreStartupRoute({ url: "/", servers: [connection(local)], lookup: read })).toBe("/")
    expect(
      await restoreStartupRoute({
        url: `/server/${base64Encode(local)}/tasks?tab=1`,
        servers: [connection(local)],
        lookup: read,
      }),
    ).toBe(`/server/${base64Encode(local)}/tasks?tab=1`)
    expect(calls).toBe(0)
  })
})
