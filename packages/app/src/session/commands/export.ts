import type { SessionInfo, SessionMessageInfo } from "@openbots/client/promise"
import type { ServerApi } from "@/runtime/server/api"
import type { Platform } from "@/runtime/platform/platform"
import {
  ConversationNav,
  type Annotation,
  type NavMessage,
} from "@openbots/session-ui/timeline/conversation-nav-model"

export type SessionExportData = {
  info: SessionInfo
  messages: SessionMessageInfo[]
}

export async function fetchSessionExport(input: {
  sessionID: string
  api: Pick<ServerApi, "session" | "message">
}): Promise<SessionExportData> {
  const [info, first] = await Promise.all([
    input.api.session.get({ sessionID: input.sessionID }),
    input.api.message.list({ sessionID: input.sessionID, limit: 200, order: "asc" }),
  ])

  const pages = [first]

  while (pages.at(-1)?.cursor.next) {
    pages.push(
      await input.api.message.list({
        sessionID: input.sessionID,
        limit: 200,
        cursor: pages.at(-1)!.cursor.next ?? undefined,
      }),
    )
  }

  return {
    info,
    messages: pages.flatMap((page) => page.data),
  }
}

export function sessionExportFilename(
  session: { id: string; title?: string; slug?: string },
  extension: "json" | "md" = "json",
) {
  const name = session.title || session.slug || session.id

  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")

  return `${clean || session.id}.${extension}`
}

export function sessionNavMessages(messages: readonly SessionMessageInfo[]): readonly NavMessage[] {
  return messages.flatMap((message): NavMessage[] => {
    if (message.type === "user")
      return [{ id: message.id, role: "user", text: message.text, at: message.time.created }]
    if (message.type === "assistant")
      return [
        {
          id: message.id,
          role: "assistant",
          text: message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
          at: message.time.created,
        },
      ]
    if (message.type === "system" || message.type === "synthetic")
      return [{ id: message.id, role: "system", text: message.description ?? message.text, at: message.time.created }]
    return []
  })
}

export function sessionMarkdown(data: SessionExportData, annotations: readonly Annotation[] = []) {
  return ConversationNav.exportMarkdown({
    sessionID: data.info.id,
    title: data.info.title || data.info.id,
    messages: sessionNavMessages(data.messages),
    annotations,
  })
}

export function downloadSessionExport(filename: string, data: unknown) {
  const json = JSON.stringify(data, null, 2)
  const blob = new Blob([json], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function saveSessionExport(
  filename: string,
  data: unknown,
  platform: Pick<Platform, "saveFile">,
) {
  return saveSessionText(filename, JSON.stringify(data, null, 2), platform)
}

export async function saveSessionText(
  filename: string,
  content: string,
  platform: Pick<Platform, "saveFile">,
) {
  if (!platform.saveFile) {
    const blob = new Blob([content], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    return true
  }

  return platform.saveFile({ defaultPath: filename }, content)
}
