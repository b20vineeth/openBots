/** Pastes with at least this many lines are attached instead of inserted into the draft. */
export const PASTE_ATTACHMENT_LINES = 25

/** The clipboard text to attach, or undefined when the paste stays inline. */
export function pasteAttachmentText(text: string) {
  return text.split("\n").length >= PASTE_ATTACHMENT_LINES ? text : undefined
}
