import { createSignal } from "solid-js"
import type { ResponseChanges } from "@openbots/session-ui/response-changes"

/** One response's changes, captured when its summary row asks for the panel. */
export type OpenResponseChanges = {
  sessionID: string
  turnID: string
  changes: ResponseChanges
}

const [state, setState] = createSignal<OpenResponseChanges>()

/**
 * The response whose changes the docked panel is showing.
 *
 * It holds a copy of the changes captured for that response, never a file list looked up later, so
 * opening an older response cannot show a newer response's files and later edits cannot rewrite it.
 */
export const responseChanges = {
  state,
  open(input: OpenResponseChanges) {
    setState(input)
  },
  close() {
    setState(undefined)
  },
}
