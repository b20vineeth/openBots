export * as ConversationNavStorage from "./conversation-nav-storage.js"

import { decode, encode, type Annotation } from "./conversation-nav.js"

/**
 * Per-session annotation storage. A desktop restart restores bookmarks and pins from here; an
 * unavailable or full storage degrades to no persistence instead of breaking the chat.
 */
const PREFIX = "openbots:conversation-nav:"

const key = (sessionID: string) => `${PREFIX}${sessionID}`

function store(): Storage | undefined {
  if (typeof localStorage === "undefined") return undefined
  return localStorage
}

export function load(sessionID: string): readonly Annotation[] {
  const value = store()
  if (value === undefined) return []
  try {
    return decode(value.getItem(key(sessionID)))
  } catch {
    return []
  }
}

export function save(sessionID: string, annotations: readonly Annotation[]) {
  const value = store()
  if (value === undefined) return
  try {
    value.setItem(key(sessionID), encode(annotations))
  } catch {
    // Quota or privacy mode: the conversation keeps working without persisted annotations.
  }
}

export function clear(sessionID: string) {
  const value = store()
  if (value === undefined) return
  try {
    value.removeItem(key(sessionID))
  } catch {
    // Nothing to clean up when storage is unavailable.
  }
}
