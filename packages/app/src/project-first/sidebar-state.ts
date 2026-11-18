import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { SessionTitleFallback } from "@openbots/util/session-title-fallback"

export const PROJECT_EXPANDED_KEY = "project-first.expanded"
export const UNASSIGNED_KEY = "project-first.unassigned"
export const UNASSIGNED_SEE_ALL_KEY = "project-first.unassigned.seeAll"
export const SIDEBAR_COLLAPSED_KEY = "openbots.sidebar.collapsed"

export function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true"
  } catch {
    return false
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "true" : "false")
  } catch {}
}

export type ExpandedMap = Record<string, boolean>

export function readSidebarMap(key: string) {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "{}") as ExpandedMap
  } catch {
    return {}
  }
}

export function writeSidebarMap(key: string, value: ExpandedMap) {
  window.localStorage.setItem(key, JSON.stringify(value))
}

export function isProjectExpanded(value: ExpandedMap, projectID: string) {
  return value[projectID] !== false
}

export function toggleProjectExpanded(value: ExpandedMap, projectID: string): ExpandedMap {
  return { ...value, [projectID]: value[projectID] === false }
}

/** Conversations a project shows before "See all" loads the rest on demand. */
export const PREVIEW_LIMIT = 6

/** Sessions fetched per page while a project's full conversation list loads under "See all". */
export const PAGE_LIMIT = 50

export function visibleSessions(sessions: readonly SessionInfo[], key: string, seeAll: readonly string[]) {
  return isSeeAll(seeAll, key) ? sessions : sessions.slice(0, PREVIEW_LIMIT)
}

/**
 * Whether the project has conversations beyond the loaded page. Servers that predate the total field
 * report only a cursor, and a server with no next cursor has nothing left to load.
 */
export function hasMoreSessions(loaded: number, total: number | undefined, cursor: string | undefined) {
  return total !== undefined ? loaded < total : cursor !== undefined
}

/** "Show all" carries the server total when the server reports one, and never invents a count. */
export function showAllLabel(total: number | undefined) {
  return total === undefined ? "Show all" : `Show all (${total})`
}

/** Appends one page of conversations, dropping any the sidebar already shows. */
export function appendSessions(current: readonly SessionInfo[], page: readonly SessionInfo[]) {
  const known = new Set(current.map((session) => session.id))
  return [...current, ...page.filter((session) => !known.has(session.id))]
}

export function isSeeAll(seeAll: readonly string[], key: string) {
  return seeAll.includes(key)
}

export function conversationTitle(session: Pick<SessionInfo, "title">) {
  const title = session.title?.trim()
  return !title || title === "Untitled conversation" || SessionTitleFallback.isFallbackTitle(title)
    ? "New Chat"
    : title
}

export function matchesConversationFilter(session: Pick<SessionInfo, "title">, query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return conversationTitle(session).toLowerCase().includes(normalized)
}

export function projectNameFromDirectory(directory: string) {
  const parts = directory.split(/[\\/]/).filter(Boolean)
  return parts.length ? (parts[parts.length - 1]! ?? directory) : directory
}

/** Whether a directory sits inside a project root. Both sides come from the server as absolute paths, so the
 * comparison is path-boundary aware and tolerates either separator. */
export function containsDirectory(root: string, directory: string) {
  const trim = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "")
  const base = trim(root)
  const target = trim(directory)
  return target === base || target.startsWith(`${base}/`)
}

/**
 * The project folder a new conversation runs in. The stored primary folder answers, and a single folder
 * is unambiguous on its own. Anything else has no safe default: a chat must never be created in the
 * server's own working directory because the project could not name a folder.
 */
export function newConversationDirectory(project: Pick<ProjectV2Info, "roots" | "defaultRoot">) {
  const primary = project.defaultRoot?.trim()
  if (primary && project.roots.some((root) => containsDirectory(root, primary))) return primary
  return project.roots.length === 1 ? project.roots[0] : undefined
}

/** The create-session request for a new chat, or undefined when the project has no unambiguous folder. */
export function buildNewConversationInput(project: Pick<ProjectV2Info, "id" | "roots" | "defaultRoot">) {
  const directory = newConversationDirectory(project)
  return directory === undefined ? undefined : { projectV2ID: project.id, location: { directory } }
}

/**
 * The project update that makes `directory` the folder new chats run in. The project record stays the only
 * place a folder is stored, so the chosen directory becomes its primary root; a folder already covered by a
 * root is selected instead of being recorded twice.
 */
export function conversationFolderUpdate(
  project: Pick<ProjectV2Info, "id" | "roots" | "defaultRoot">,
  directory: string,
) {
  const covered = project.roots.some((root) => containsDirectory(root, directory))
  return {
    projectID: project.id,
    roots: covered ? project.roots : [...project.roots, directory],
    defaultRoot: directory,
  }
}
