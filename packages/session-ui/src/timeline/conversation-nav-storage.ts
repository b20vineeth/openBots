export * as ConversationNavStorage from "./conversation-nav-storage.js"

import { decode, encode, type Annotation } from "./conversation-nav.js"

/**
 * Per-session annotation and read-mark storage. A desktop restart restores bookmarks, pins,
 * checkpoints and the unread boundary from here; an unavailable or full storage degrades to no
 * persistence instead of breaking the chat.
 */
const PREFIX = "openbots:conversation-nav:"
const READ_PREFIX = "openbots:conversation-read:"

const key = (sessionID: string) => `${PREFIX}${sessionID}`
const readKey = (sessionID: string) => `${READ_PREFIX}${sessionID}`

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

export function loadReadAt(sessionID: string): number {
  const value = store()
  if (value === undefined) return 0
  try {
    const at = Number(value.getItem(readKey(sessionID)))
    return Number.isFinite(at) && at > 0 ? at : 0
  } catch {
    return 0
  }
}

export function saveReadAt(sessionID: string, at: number) {
  const value = store()
  if (value === undefined || !Number.isFinite(at)) return
  try {
    value.setItem(readKey(sessionID), String(at))
  } catch {
    // The unread boundary is advisory; losing it must not interrupt reading.
  }
}
