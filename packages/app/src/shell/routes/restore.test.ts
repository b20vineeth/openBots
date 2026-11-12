import { describe, expect, test } from "bun:test"
import { base64Encode } from "@openbots/util/encode"
import { ServerConnection } from "@/runtime/server/registry"
import {
  parseRestoreTarget,
  restoreStartupRoute,
  type RestoreOutcome,
  type SessionHistory,
  type SessionLookup,
} from "./restore"

const local = "http://127.0.0.1:4096"
const remote = "http://studio.test"

const connection = (url: string): ServerConnection.Any => ({ type: "http", http: { url } })

const href = (server: string, sessionID: string, suffix = "") =>
  `/server/${base64Encode(server)}/session/${sessionID}${suffix}`

const session = (directory?: string, archived?: number) => ({
  location: directory === undefined ? {} : { directory },
  time: archived === undefined ? {} : { archived },
})

const candidate = (id: string, directory?: string, archived?: number) => ({ id, ...session(directory, archived) })

const lookup =
  (detail: ReturnType<typeof session>): SessionLookup =>
  async () =>
    detail

const missing: SessionLookup = async () => {
  throw Object.assign(new Error("Session not found"), { name: "SessionNotFoundError" })
}

const history =
  (list: readonly ReturnType<typeof candidate>[]): SessionHistory =>
  async () =>
    list

const restore = (input: {
  url: string
  servers?: readonly ServerConnection.Any[]
  lookup?: SessionLookup
  history?: SessionHistory
  timeoutMs?: number
}): Promise<RestoreOutcome> =>
  restoreStartupRoute({
    servers: [connection(local)],
    ...input,
  })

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
    for (const url of [
      "/",
      "/new-session?draftId=1",
      "/new-session",
      `/server/${base64Encode(local)}/tasks?tab=1`,
      `/server/${base64Encode(local)}/scheduler?schedule=sch_1`,
      `/server/${base64Encode(local)}/knowledge?view=notes`,
    ]) {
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
  test("keeps a valid saved conversation, including its query and fragment", async () => {
    const url = href(local, "ses_abc123", "?view=review#file")

    expect(await restore({ url, lookup: lookup(session("/work/project")), history: history([]) })).toEqual({
      url,
      source: "saved",
    })
  })

  test("a deleted conversation is replaced by the newest conversation the server still lists", async () => {
    const saved = href(local, "ses_gone")

    expect(
      await restore({
        url: saved,
        lookup: missing,
        history: history([candidate("ses_gone", "/work"), candidate("ses_newest", "/work")]),
      }),
    ).toEqual({ url: href(local, "ses_newest"), source: "recent", reason: "deleted" })
  })

  test("an archived conversation is replaced instead of opened", async () => {
    expect(
      await restore({
        url: href(local, "ses_archived"),
        lookup: lookup(session("/work", 1)),
        history: history([candidate("ses_archived", "/work", 1), candidate("ses_open", "/work")]),
      }),
    ).toEqual({ url: href(local, "ses_open"), source: "recent", reason: "archived" })
  })

  test("history rows that cannot be opened are skipped", async () => {
    expect(
      await restore({
        url: href(local, "ses_gone"),
        lookup: missing,
        history: history([
          candidate("ses_archived", "/work", 9),
          candidate("not-a-session", "/work"),
          candidate("ses_no_workspace"),
          candidate("ses_usable", "/work"),
          candidate("ses_later", "/work"),
        ]),
      }),
    ).toEqual({ url: href(local, "ses_usable"), source: "recent", reason: "deleted" })
  })

  test("a deleted conversation with no other history opens the workspace home", async () => {
    expect(await restore({ url: href(local, "ses_gone"), lookup: missing, history: history([]) })).toEqual({
      url: "/",
      source: "home",
      reason: "deleted",
    })
  })

  test("an archived conversation with no other history opens the workspace home", async () => {
    expect(
      await restore({
        url: href(local, "ses_archived"),
        lookup: lookup(session("/work", 1)),
        history: history([candidate("ses_archived", "/work", 1)]),
      }),
    ).toEqual({ url: "/", source: "home", reason: "archived" })
  })

  test("an unreachable server is not a deletion and is not probed for history", async () => {
    let historyCalls = 0

    const outcome = await restore({
      url: href(local, "ses_abc"),
      lookup: async () => {
        throw new Error("Transport: fetch failed")
      },
      history: async () => {
        historyCalls++
        return [candidate("ses_other", "/work")]
      },
    })

    expect(outcome).toEqual({ url: "/", source: "home", reason: "unavailable" })
    expect(historyCalls).toBe(0)
  })

  test("a slow server cannot hold startup open", async () => {
    let historyCalls = 0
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
    const outcome = await restore({
      url: href(local, "ses_slow"),
      lookup: slow,
      history: async () => {
        historyCalls++
        return []
      },
      timeoutMs: 25,
    })

    expect(outcome).toEqual({ url: "/", source: "home", reason: "unavailable" })
    expect(Date.now() - started).toBeLessThan(150)
    expect(historyCalls).toBe(0)
  })

  test("a history request that fails still falls back to the workspace home", async () => {
    expect(
      await restore({
        url: href(local, "ses_gone"),
        lookup: missing,
        history: async () => {
          throw new Error("Transport: fetch failed")
        },
      }),
    ).toEqual({ url: "/", source: "home", reason: "deleted" })
  })

  test("falls back without a request when the server is not available", async () => {
    let calls = 0

    const outcome = await restore({
      url: href(remote, "ses_abc"),
      lookup: async () => {
        calls++
        return session("/work")
      },
    })

    expect(outcome).toEqual({ url: "/", source: "home", reason: "server" })
    expect(calls).toBe(0)
  })

  test("falls back without reading an invalid identifier", async () => {
    let calls = 0

    const outcome = await restore({
      url: href(local, "not-a-session"),
      lookup: async () => {
        calls++
        return session("/work")
      },
    })

    expect(outcome).toEqual({ url: "/", source: "home", reason: "invalid" })
    expect(calls).toBe(0)
  })

  test("a conversation that reports no workspace is not restored", async () => {
    expect(
      await restore({ url: href(local, "ses_abc"), lookup: lookup(session(undefined)), history: history([]) }),
    ).toEqual({ url: "/", source: "home", reason: "workspace" })
  })

  test("windows reopening the same conversation share one read", async () => {
    let calls = 0
    const sharedLookup: SessionLookup = async () => {
      calls++
      await Bun.sleep(10)
      return session("/work")
    }

    const url = href(local, "ses_shared")
    const results = await Promise.all([
      restore({ url, lookup: sharedLookup, history: history([]) }),
      restore({ url, lookup: sharedLookup, history: history([]) }),
    ])

    expect(results).toEqual([
      { url, source: "saved" },
      { url, source: "saved" },
    ])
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

    expect(await restore({ url: first, servers, lookup: read })).toEqual({ url: first, source: "saved" })
    expect(await restore({ url: second, servers, lookup: read })).toEqual({ url: second, source: "saved" })
    expect(seen).toEqual(["ses_first", "ses_second"])
  })

  test("routes that are not conversations are left alone", async () => {
    let calls = 0
    const read: SessionLookup = async () => {
      calls++
      return session("/work")
    }

    expect(await restore({ url: "/", lookup: read })).toEqual({ url: "/", source: "saved" })
    expect(await restore({ url: `/server/${base64Encode(local)}/tasks?tab=1`, lookup: read })).toEqual({
      url: `/server/${base64Encode(local)}/tasks?tab=1`,
      source: "saved",
    })
    expect(calls).toBe(0)
  })
})
