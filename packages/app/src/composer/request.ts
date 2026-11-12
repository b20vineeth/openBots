import { encodeFilePath, getFilename } from "@openbots/util/path"
import type { FileSelection } from "@/workspaces/files/model"
import type {
  AgentPart,
  ContextItem,
  FileAttachmentPart,
  ImageAttachmentPart,
  KnowledgeContextItem,
  NoteComment,
  NoteContextItem,
  PathAttachmentPart,
  Prompt,
  QuotePart,
  SkillPart,
} from "@/composer/state"
import { MAX_KNOWLEDGE_SNIPPET } from "@/knowledge/context"
import {
  formatAttachmentReference,
  formatCommentNote,
  formatNoteComment,
  type PromptAttachmentReference,
  type PromptComment,
} from "@/composer/comment-note"

// Network fields feed both boundaries; display fields keep desktop-only rendering details in the local echo.
type PromptRequest = {
  text: string
  displayText: string
  files: {
    uri: string
    mime: string
    name?: string
    description?: string
    mention?: { start: number; end: number; text: string }
  }[]
  agents: { name: string; mention?: { start: number; end: number; text: string } }[]
  skills: { id: string; name: string; mention?: { start: number; end: number; text: string } }[]
  quotes: { sessionID: string; messageID: string; role: "user" | "assistant"; text: string }[]
  comments: PromptComment[]
  attachments: PromptAttachmentReference[]
}

type BuildPromptRequestInput = {
  prompt: Prompt
  context: (ContextItem & { key: string })[]
  images: (Omit<ImageAttachmentPart, "blob"> & { dataUrl: string })[]
  text: string
  sessionDirectory: string
}

const absolute = (directory: string, path: string) => {
  if (path.startsWith("/")) return path

  if (/^[A-Za-z]:[\\/]/.test(path) || /^[A-Za-z]:$/.test(path)) return path

  if (path.startsWith("\\\\") || path.startsWith("//")) return path

  return `${directory.replace(/[\\/]+$/, "")}/${path}`
}

const fileQuery = (selection: FileSelection | undefined) =>
  selection ? `?start=${selection.startLine}&end=${selection.endLine}` : ""

const mention = /(^|[\s([{"'])@(\S+)/g

const parseCommentMentions = (comment: string) => {
  return Array.from(comment.matchAll(mention)).flatMap((match) => {
    const path = (match[2] ?? "").replace(/[.,!?;:)}\]"']+$/, "")

    if (!path) return []

    return [path]
  })
}

const isFileAttachment = (part: Prompt[number]): part is FileAttachmentPart => part.type === "file"

const isAgentAttachment = (part: Prompt[number]): part is AgentPart => part.type === "agent"

const isSkillAttachment = (part: Prompt[number]): part is SkillPart => part.type === "skill"

const isPathAttachment = (part: Prompt[number]): part is PathAttachmentPart => part.type === "path"

const isQuote = (part: Prompt[number]): part is QuotePart => part.type === "quote"

/** The sent form of attached knowledge: the retrieved passage with the citation that traces it back. */
export function formatKnowledgeReference(item: KnowledgeContextItem) {
  const kind = item.source === "document" ? "document" : "note"
  const snippet = item.snippet.slice(0, MAX_KNOWLEDGE_SNIPPET).trim()

  return `Knowledge ${kind} ${JSON.stringify(item.title)} (${item.reference}):\n${snippet}`
}

/** The sent form of a note: its optional link and live subject travel only when present. */
export function noteComment(item: NoteContextItem, comment: string) {
  const note: NoteComment = {
    type: "note",
    origin: item.origin,
    label: item.label,
    icon: item.icon,
    subject: item.subject,
    comment,
  }

  if (item.href) note.href = item.href

  if (item.live) note.live = { ...item.live }

  return note
}

export function buildPromptRequest(input: BuildPromptRequestInput): PromptRequest {
  const skills = input.prompt.filter(isSkillAttachment).map((attachment) => ({
    id: attachment.id,
    name: attachment.name,
    mention: { start: attachment.start, end: attachment.end, text: attachment.content },
  }))

  const files = input.prompt.filter(isFileAttachment).map((attachment) => {
    const path = absolute(input.sessionDirectory, attachment.path)

    return {
      uri: attachment.url ?? `file://${encodeFilePath(path)}${fileQuery(attachment.selection)}`,
      mime: attachment.mime ?? "text/plain",
      name: attachment.filename ?? getFilename(attachment.path),
      description: attachment.description,
      mention: { start: attachment.start, end: attachment.end, text: attachment.content },
    }
  })

  const agents = input.prompt.filter(isAgentAttachment).map((attachment) => ({
    name: attachment.name,
    mention: { start: attachment.start, end: attachment.end, text: attachment.content },
  }))

  const quotes = input.prompt.filter(isQuote).map((quote) => ({
    sessionID: quote.sessionID,
    messageID: quote.messageID,
    role: quote.role,
    text: quote.text,
  }))

  const used = new Set(files.map((file) => file.uri))
  const comments: PromptComment[] = []
  const knowledge: KnowledgeContextItem[] = []

  const mentioned = (comment: string) =>
    parseCommentMentions(comment).flatMap((path) => {
      const uri = `file://${encodeFilePath(absolute(input.sessionDirectory, path))}`

      if (used.has(uri)) return []
      used.add(uri)

      return [{ uri, mime: "text/plain", name: getFilename(path) }]
    })

  const context = input.context.flatMap((item) => {
    // Knowledge is cited in the text, so it never becomes a file the server would try to read.
    if (item.type === "knowledge") {
      knowledge.push(item)

      return []
    }

    if (item.type === "note") {
      const comment = item.comment.trim()

      if (!comment) return []
      comments.push(noteComment(item, comment))

      return mentioned(comment)
    }

    const path = absolute(input.sessionDirectory, item.path)
    const uri = `file://${encodeFilePath(path)}${fileQuery(item.selection)}`
    const comment = item.comment?.trim()

    if (!comment && used.has(uri)) return []
    used.add(uri)

    const file = { uri, mime: "text/plain", name: item.name ?? getFilename(item.path), description: item.description }

    if (!comment) return [file]

    comments.push({
      path: item.path,
      selection: item.selection,
      comment,
      preview: item.preview,
      origin: item.commentOrigin,
    })

    return [file, ...mentioned(comment)]
  })

  const inline = input.images.map((attachment) => ({
    uri: attachment.dataUrl,
    mime: attachment.mime,
    name: attachment.sourcePath ?? attachment.filename,
  }))

  // Pasted text is the user's message as much as the typed draft, so it leads the outbound text.
  const pastes = input.prompt.filter((part) => part.type === "paste")

  // Like comments, path references reach the model as text and the message UI through metadata.
  const attachments = input.prompt
    .filter(isPathAttachment)
    .map((part) => ({ name: part.filename, mime: part.mime, path: part.path }))

  return {
    text: [
      ...(input.text.trim() ? [input.text] : []),
      ...pastes.map((part) => part.text),
      ...attachments.map(formatAttachmentReference),
      ...knowledge.map(formatKnowledgeReference),
      ...comments.map((comment) => (comment.type === "note" ? formatNoteComment(comment) : formatCommentNote(comment))),
    ].join("\n"),
    displayText: input.text,
    files: [...files, ...context, ...inline],
    agents,
    skills,
    quotes,
    comments,
    attachments,
  }
}
