/**
 * Startup route persistence. Only workspace destinations are stored, so opening Settings or another
 * utility route leaves the saved destination alone and the next launch returns to the same place.
 * Routes that a launch should not restore (Settings, unknown paths) are never written or accepted.
 */
const sessionRoute = /^\/server\/[^/]+\/session\/[^/]+$/
const tasksRoute = /^\/server\/[^/]+\/tasks$/

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">

export function getLastActiveWorkspaceUrl(windowID: string, storage = windowStorage()) {
  try {
    const stored =
      storage?.getItem(workspaceUrlKey(windowID)) ?? storage?.getItem(legacyUrlKey(windowID)) ?? undefined

    return acceptedWorkspaceUrl(stored) ?? "/"
  } catch {
    return "/"
  }
}

export function setLastActiveWorkspaceUrl(windowID: string, value: string, storage = windowStorage()) {
  const url = acceptedWorkspaceUrl(value)

  if (!storage || url === undefined) return

  try {
    storage.setItem(workspaceUrlKey(windowID), url)
  } catch {}
}

/**
 * Returns the value when a launch may restore it, otherwise `undefined`. The value keeps its query
 * and fragment, which session routes use for view state.
 */
export function acceptedWorkspaceUrl(value: string | null | undefined) {
  if (value === "/") return value
  const path = value?.split(/[?#]/, 1)[0]

  if (path === "/new-session") return value ?? "/"

  if (sessionRoute.test(path ?? "") || tasksRoute.test(path ?? "")) return value ?? "/"

  return undefined
}

function windowStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function workspaceUrlKey(windowID: string) {
  return `opencode.desktop.window.${windowID}.last-active-workspace-url`
}

// Written by earlier versions for every route, including Settings. Read once as a fallback so an
// existing install keeps its workspace destination; Settings values are rejected on the way in.
function legacyUrlKey(windowID: string) {
  return `opencode.desktop.window.${windowID}.last-active-url`
}
