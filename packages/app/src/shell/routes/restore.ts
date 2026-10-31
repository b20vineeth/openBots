import { base64Encode } from "@openbots/util/encode"
import { decode64 } from "@/runtime/persistence/base64"
import { createApiForServer } from "@/runtime/server/api"
import { ServerConnection } from "@/runtime/server/registry"

/**
 * Startup restoration of a persisted conversation.
 *
 * A saved workspace URL is only a memory of where the window used to be: the server may be gone, the
 * session may have been deleted, or the value may have been edited. Restoring it blindly turns a
 * stale string into an error screen, so the route is parsed, the server it names is looked up, and
 * the session is read back before the router mounts. Anything that cannot be verified falls back to
 * the workspace home, which is a usable destination rather than a failure.
 *
 * The check deliberately stops at "this session exists on this server and reports the workspace it
 * belongs to". It never creates a conversation, and it never decides the workspace for the session:
 * the session's own location is what the route opens it in.
 */

const sessionRoute = /^\/server\/([^/?#]+)\/session\/([^/?#]+)$/
const workspaceRoute = /^\/server\/([^/?#]+)\/(?:tasks|project\/[^/?#]+)$/
const malformedEscape = /%(?![0-9A-Fa-f]{2})/
// The identifier shape the server issues. Checking it here keeps a hand-edited URL from reaching the
// session endpoint as an arbitrary path segment.
const sessionIDPattern = /^ses_[A-Za-z0-9]{1,80}$/

export type RestoreTarget =
  | { type: "session"; server: ServerConnection.Key; sessionID: string; url: string }
  | { type: "route"; url: string }
  | { type: "invalid"; url: string }

/** A session as restoration needs it: its identity and the workspace it belongs to. */
export type RestoredSession = { location?: { directory?: string } }

export type SessionLookup = (input: {
  server: ServerConnection.HttpBase
  sessionID: string
  signal: AbortSignal
}) => Promise<RestoredSession>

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

// Concurrent restorations of the same session (several windows reopening at once) share one read
// instead of asking the server once per window. The entry lives only while the request is in
// flight, so a session deleted later is not resurrected from a stale result.
const inflight = new Map<string, Promise<RestoredSession>>()

function readSession(key: string, run: () => Promise<RestoredSession>) {
  const existing = inflight.get(key)
  if (existing) return existing

  const pending = run().finally(() => inflight.delete(key))
  inflight.set(key, pending)

  return pending
}

/**
 * Returns the URL the window should open. A session route survives only when its server is one the
 * app currently exposes, the session can be read without error, and the session reports the
 * workspace it belongs to. Every other outcome falls back to the workspace home.
 */
export async function restoreStartupRoute(input: {
  url: string
  servers: readonly ServerConnection.Any[]
  timeoutMs?: number
  lookup?: SessionLookup
  signal?: AbortSignal
}): Promise<string> {
  const target = parseRestoreTarget(input.url)

  if (target.type !== "session") return target.type === "invalid" ? "/" : target.url

  const server = input.servers.find((candidate) => ServerConnection.key(candidate) === target.server)
  if (!server) return "/"

  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, input.timeoutMs ?? RESTORE_TIMEOUT_MS)

  input.signal?.addEventListener("abort", abort, { once: true })

  const session = await readSession(`${target.server}\n${target.sessionID}`, () =>
    (input.lookup ?? defaultLookup)({ server: server.http, sessionID: target.sessionID, signal: controller.signal }),
  )
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(timer)
      input.signal?.removeEventListener("abort", abort)
    })

  // A session with no workspace cannot be opened as a workspace destination; restoring it would
  // leave the route waiting for a directory that never arrives.
  if (!session?.location?.directory) return "/"

  return target.url
}
