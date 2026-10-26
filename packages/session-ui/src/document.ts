import type { FileDiffInfo, SessionMessageInfo, SessionStatus } from "@openbots/client/promise"

export type SessionDocument = {
  sessionID: string
  messages: SessionMessageInfo[]
  status: SessionStatus
  diffs: FileDiffInfo[]
}
