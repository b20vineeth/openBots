import type { PromptFileAttachment } from "@openbots/client/promise"

export type SessionUserComment =
  | {
      type?: "file"
      path: string
      comment: string
      selection?: {
        startLine: number
        endLine: number
      }
    }
  | {
      /** A comment on something other than file lines, such as an element picked in a page. */
      type: "note"
      comment: string
      label: string
      icon: string
    }

/** An attachment delivered to the model as a path on the server instead of inline bytes. */
export type SessionUserAttachmentReference = {
  name: string
  mime: string
  path: string
}

export type SessionUserActions = {
  openAttachment?: (file: PromptFileAttachment) => void
  /** Reveal a quoted message, navigating to its conversation when it belongs to another session. */
  jumpToQuote?: (input: { sessionID: string; messageID: string }) => void
  revert?: (input: { sessionID: string; messageID: string }) => Promise<void> | void
  /**
   * Replaces a sent prompt with edited text and runs it again. The host rewinds to that prompt first,
   * so the conversation is only replaced once the edit is accepted; a false result keeps the editor open.
   */
  edit?: (input: { sessionID: string; messageID: string; text: string }) => Promise<boolean> | boolean
  /**
   * An input the server has not delivered yet. Like the TUI, a pending steer can move to the queue or be deleted;
   * it shows as waiting only while `steering` behind delivered work or `stranded` by an execution that ended.
   */
  pending?: {
    status: (messageID: string) => "starting" | "steering" | "stranded" | "queued" | undefined
    queue: (input: { sessionID: string; messageID: string }) => Promise<void>
    remove: (input: { sessionID: string; messageID: string }) => Promise<void>
  }
}
