import { base64Encode } from "@openbots/util/encode"
import { decode64 } from "@/runtime/persistence/base64"
import { createApiForServer } from "@/runtime/server/api"
import { ServerConnection } from "@/runtime/server/registry"
import { sessionHref } from "./session"

/**
 * Startup restoration of a persisted conversation.
 *
 * A saved workspace URL is only a memory of where the window used to be: the server may be gone, the
 * session may have been deleted or archived, or the value may have been edited. Restoring it blindly
 * turns a stale string into an error screen, so the route is parsed, the server it names is looked
 * up, and the session is read back before the router mounts.
 *
 * A conversation that is confirmed gone is replaced by the most recent conversation the server still
 * reports, so a launch lands in usable history instead of an empty workspace. Nothing is created and
 * no identifier is invented: the fallback is a session the server listed, opened at the workspace
 * that session reports.
 *
 * A server that does not answer is not a deleted conversation. That case falls back to the workspace
 * home without probing history, leaves the saved destination untouched, and reports `unavailable`, so
 * the next launch validates the same conversation again instead of losing it to a transient failure.
 */

const sessionRoute = /^\/server\/([^/?#]+)\/session\/([^/?#]+)$/
// Workspace routes survive a relaunch as they are: they name a screen, not a mutable record.
const workspaceRoute = /^\/server\/([^/?#]+)\/(?:tasks|scheduler|knowledge|project\/[^/?#]+)$/
const malformedEscape = /%(?![0-9A-Fa-f]{2})/
// The identifier shape the server issues. Checking it here keeps a hand-edited URL from reaching the
// session endpoint as an arbitrary path segment, and keeps a malformed list row out of a route.
const sessionIDPattern = /^ses_[A-Za-z0-9]{1,80}$/
// Enough history to skip past a deleted row and a couple of archived or unfinished ones. Startup
// should not page through a conversation list.
const RECENT_LIMIT = 5

export type RestoreTarget =
  | { type: "session"; server: ServerConnection.Key; sessionID: string; url: string }
  | { type: "route"; url: string }
  | { type: "invalid"; url: string }

/** A session as restoration needs it: its identity, workspace, and archive state. */
export type RestoredSession = {
  id?: string
  location?: { directory?: string }
  time?: { archived?: number }
}

export type SessionLookup = (input: {
  server: ServerConnection.HttpBase
  sessionID: string
  signal: AbortSignal
}) => Promise<RestoredSession>

export type SessionHistory = (input: {
  server: ServerConnection.HttpBase
  limit: number
  signal: AbortSignal
}) => Promise<readonly RestoredSession[]>

/** Why the saved conversation was not opened. Only `unavailable` is worth retrying. */
export type RestoreReason = "invalid" | "server" | "unavailable" | "deleted" | "archived" | "workspace" | "none"

export type RestoreOutcome = {
  /** The destination the window opens. */
  url: string
  /** Where that destination came from; `home` means nothing restorable was found. */
  source: "saved" | "recent" | "home"
  reason?: RestoreReason
}

/**
 * A server that never answers must not hold the window on its loading screen, so validation is
 * bounded. The value is short because this only reads one already-persisted session; a server that
 * needs longer is treated as unavailable for restoration and the user can open it from the sidebar.
 */
export const RESTORE_TIMEOUT_MS = 4_000

const decodeSegment = (segment: string) => {
  if (malformedEscape.test(segment)) return
  return segment.includes("%") ? decodeURIComponent(segment) : segment
}

/**
 * Splits a saved URL into the session it names, a route that needs no validation, or a value that
 * must not be navigated to. Query parameters and the fragment stay attached to the returned URL so
 * the view state a session route carries survives startup.
 */
export function parseRestoreTarget(value: string): RestoreTarget {
  const url = value.trim()
  const pathname = url.split(/[?#]/, 1)[0] ?? ""

  if (pathname.startsWith("/server/")) {
    const match = sessionRoute.exec(pathname)

    if (!match) return workspaceRoute.test(pathname) ? { type: "route", url } : { type: "invalid", url }

    const server = decode64(match[1])
    const sessionID = decodeSegment(match[2])

    // The server segment must be the canonical base64 of its key, so a hand-edited or truncated
    // value cannot name a different server than the one that wrote it.
    if (!server || base64Encode(server) !== match[1]) return { type: "invalid", url }
    if (!sessionID || !sessionIDPattern.test(sessionID)) return { type: "invalid", url }

    return { type: "session", server: ServerConnection.Key.make(server), sessionID, url }
  }

  return { type: "route", url }
}

const defaultLookup: SessionLookup = ({ server, sessionID, signal }) =>
  createApiForServer({ server }).session.get({ sessionID }, { signal })

const defaultHistory: SessionHistory = async ({ server, limit, signal }) => {
  const page = await createApiForServer({ server }).session.list(
    { limit, order: "desc", parentID: null, archived: false },
    { signal },
  )

  return page.data
}

// Concurrent restorations of the same conversation (several windows reopening at once) share one
// read instead of asking the server once per window. The entry lives only while the request is in
// flight, so a session deleted later is not resurrected from a stale result.
const inflight = new Map<string, Promise<unknown>>()

function shared<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined
  if (existing) return existing

  const pending = run().finally(() => inflight.delete(key))
  inflight.set(key, pending)

  return pending
}

/** Bounds one read and lets the caller's cancellation reach it. */
async function within<T>(timeoutMs: number, outer: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, timeoutMs)

  outer?.addEventListener("abort", abort, { once: true })

  try {
    return await run(controller.signal)
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener("abort", abort)
  }
}

type SavedRead = { type: "session"; session: RestoredSession } | { type: "missing" } | { type: "failed" }

/**
 * The server answers `SessionNotFoundError` for a conversation that no longer exists. Every other
 * failure — a transport error, a timeout, an unexpected status — says nothing about the conversation
 * itself and must not be treated as a deletion.
 */
async function readSaved(input: {
  server: ServerConnection.HttpBase
  sessionID: string
  timeoutMs: number
  lookup: SessionLookup
  signal: AbortSignal | undefined
}): Promise<SavedRead> {
  const key = `session\n${input.server.url}\n${input.sessionID}`

  try {
    const session = await shared(key, () =>
      within(input.timeoutMs, input.signal, (signal) =>
        input.lookup({ server: input.server, sessionID: input.sessionID, signal }),
      ),
    )

    return { type: "session", session }
  } catch (failure) {
    return failure instanceof Error && failure.name === "SessionNotFoundError" ? { type: "missing" } : { type: "failed" }
  }
}

/** The newest root conversation the server still lists, excluding the one that just failed. */
async function readRecent(input: {
  server: ServerConnection.HttpBase
  exclude: string
  timeoutMs: number
  history: SessionHistory
  signal: AbortSignal | undefined
}): Promise<string | undefined> {
  const key = `history\n${input.server.url}`

  const sessions = await shared(key, () =>
    within(input.timeoutMs, input.signal, (signal) =>
      input.history({ server: input.server, limit: RECENT_LIMIT, signal }),
    ),
  ).catch(() => undefined)

  return sessions
    ?.find(
      (session) =>
        session.id !== input.exclude &&
        !!session.id &&
        sessionIDPattern.test(session.id) &&
        !!session.location?.directory &&
        session.time?.archived === undefined,
    )
    ?.id
}

/**
 * Returns the destination the window should open. A saved conversation survives only when its server
 * is one the app currently exposes and the session exists, is not archived, and reports the
 * workspace it belongs to. Otherwise the newest conversation the server still lists is used, and
 * when there is none the window opens the workspace home.
 */
export async function restoreStartupRoute(input: {
  url: string
  servers: readonly ServerConnection.Any[]
  timeoutMs?: number
  lookup?: SessionLookup
  history?: SessionHistory
  signal?: AbortSignal
}): Promise<RestoreOutcome> {
  const target = parseRestoreTarget(input.url)

  if (target.type === "invalid") return { url: "/", source: "home", reason: "invalid" }
  if (target.type === "route") return { url: target.url, source: "saved" }

  const server = input.servers.find((candidate) => ServerConnection.key(candidate) === target.server)
  if (!server) return { url: "/", source: "home", reason: "server" }

  const timeoutMs = input.timeoutMs ?? RESTORE_TIMEOUT_MS
  const saved = await readSaved({
    server: server.http,
    sessionID: target.sessionID,
    timeoutMs,
    lookup: input.lookup ?? defaultLookup,
    signal: input.signal,
  })

  const reason: RestoreReason | undefined =
    saved.type === "missing"
      ? "deleted"
      : saved.type === "failed"
        ? "unavailable"
        : saved.session.time?.archived !== undefined
          ? "archived"
          : !saved.session.location?.directory
            ? "workspace"
            : undefined

  if (reason === undefined) return { url: target.url, source: "saved" }

  // A conversation with no workspace cannot be opened as a workspace destination. Trying history is
  // still worthwhile, but a server that did not answer is a different matter: probing it for history
  // only repeats the same failure and could replace a destination that is still valid.
  if (reason === "unavailable") return { url: "/", source: "home", reason }

  const recent = await readRecent({
    server: server.http,
    exclude: target.sessionID,
    timeoutMs,
    history: input.history ?? defaultHistory,
    signal: input.signal,
  })

  if (recent) return { url: sessionHref(target.server, recent), source: "recent", reason }

  return { url: "/", source: "home", reason }
}
