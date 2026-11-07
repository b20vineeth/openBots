export * as ConversationNavStore from "./conversation-nav-store.js"

import { createStore } from "solid-js/store"
import {
  checkpoint,
  list,
  reaction,
  toggle,
  type Annotation,
  type AnnotationKind,
  type ToggleKind,
} from "./conversation-nav.js"
import { load, loadReadAt, save, saveReadAt } from "./conversation-nav-storage.js"

/**
 * Shared, reactive conversation navigation state.
 *
 * The header panel and every message action read the same store, so bookmarking from a message
 * updates the panel immediately. State stays keyed by the active session and stable message ID;
 * persistence remains per conversation.
 */
const [state, setState] = createStore<{
  annotations: Record<string, readonly Annotation[] | undefined>
  quotes: Record<string, readonly string[] | undefined>
  readAt: Record<string, number | undefined>
}>({ annotations: {}, quotes: {}, readAt: {} })

export function annotations(sessionID: string): readonly Annotation[] {
  return state.annotations[sessionID] ?? load(sessionID)
}

export function isAnnotated(
  sessionID: string,
  messageID: string,
  kind: "bookmark" | "pin" | "checkpoint" | "reaction",
): boolean {
  return list(annotations(sessionID), sessionID, kind).some((item) => item.messageID === messageID)
}

export function toggleAnnotation(
  sessionID: string,
  messageID: string,
  kind: ToggleKind,
  at = Date.now(),
) {
  const next = toggle(annotations(sessionID), { sessionID, messageID, kind, at })
  setState("annotations", sessionID, next)
  save(sessionID, next)
}

export function toggleReaction(sessionID: string, messageID: string, value = "👍", at = Date.now()) {
  const next = reaction(annotations(sessionID), { sessionID, messageID, value, at })
  setState("annotations", sessionID, next)
  save(sessionID, next)
}

export function addCheckpoint(sessionID: string, messageID: string, name: string, at = Date.now()) {
  const next = checkpoint(annotations(sessionID), { sessionID, messageID, name, at })
  setState("annotations", sessionID, next)
  save(sessionID, next)
}

export function removeAnnotation(sessionID: string, messageID: string, kind: AnnotationKind) {
  const next = annotations(sessionID).filter(
    (item) => !(item.sessionID === sessionID && item.messageID === messageID && item.kind === kind),
  )
  setState("annotations", sessionID, next)
  save(sessionID, next)
}

export function selected(sessionID: string): readonly string[] {
  return state.quotes[sessionID] ?? []
}

export function isSelected(sessionID: string, messageID: string): boolean {
  return selected(sessionID).includes(messageID)
}

export function toggleSelected(sessionID: string, messageID: string) {
  const current = selected(sessionID)
  setState(
    "quotes",
    sessionID,
    current.includes(messageID) ? current.filter((id) => id !== messageID) : [...current, messageID],
  )
}

export function clearSelected(sessionID: string) {
  setState("quotes", sessionID, [])
}

export function readMark(sessionID: string): number {
  return state.readAt[sessionID] ?? loadReadAt(sessionID)
}

export function markRead(sessionID: string, at: number) {
  if (!Number.isFinite(at) || at <= readMark(sessionID)) return
  setState("readAt", sessionID, at)
  saveReadAt(sessionID, at)
}
