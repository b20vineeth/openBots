import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"

export const PROJECT_EXPANDED_KEY = "project-first.expanded"
export const PROJECT_SECTIONS_KEY = "project-first.sections"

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

export function sectionKey(projectID: string, section: "conversations" | "files") {
  return `${projectID}:${section}`
}

export function isSectionOpen(value: ExpandedMap, key: string) {
  return value[key] !== false
}

export function toggleSection(value: ExpandedMap, key: string): ExpandedMap {
  return { ...value, [key]: value[key] === false }
}

export function conversationTitle(session: Pick<SessionInfo, "title">) {
  return session.title || "Untitled conversation"
}

export function matchesConversationFilter(session: Pick<SessionInfo, "title">, query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return conversationTitle(session).toLowerCase().includes(normalized)
}

export function buildNewConversationInput(project: Pick<ProjectV2Info, "id" | "defaultRoot">) {
  return {
    projectV2ID: project.id,
    location: project.defaultRoot ? { directory: project.defaultRoot } : undefined,
  }
}
