import type { KnowledgeEntry, KnowledgeFile } from "@openbots/client/promise"

/**
 * Knowledge Base view model.
 *
 * Notes and documents are user data the agent may retrieve; nothing here can reach OB-ENV. A credential
 * is only ever referenced by id, so the screen has no field that could hold a secret value.
 */

export type NoteDraft = {
  readonly id?: string
  readonly title: string
  readonly content: string
  readonly contentType: KnowledgeEntry["contentType"]
  readonly scope: KnowledgeEntry["scope"]
  readonly projectID: string
  readonly category: string
  readonly tags: string
}

export const emptyNote = (projectID = ""): NoteDraft => ({
  title: "",
  content: "",
  contentType: "text",
  scope: projectID ? "project" : "global",
  projectID,
  category: "",
  tags: "",
})

export const noteDraft = (entry: KnowledgeEntry): NoteDraft => ({
  id: entry.id,
  title: entry.title,
  content: entry.content,
  contentType: entry.contentType,
  scope: entry.scope,
  projectID: entry.projectID ?? "",
  category: entry.category ?? "",
  tags: entry.tags.join(", "),
})

export const tagsOf = (value: string): string[] =>
  value
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)

/** The editor sends only what the form shows; empty optional fields are omitted, never sent as null. */
export function noteFields(draft: NoteDraft) {
  const title = draft.title.trim()
  if (!title) return { ok: false as const, message: "Give the note a title." }
  if (!draft.content.trim()) return { ok: false as const, message: "Add the note's content." }
  if (draft.scope === "project" && !draft.projectID)
    return { ok: false as const, message: "Choose a project for a project note." }
  return {
    ok: true as const,
    value: {
      title,
      content: draft.content,
      contentType: draft.contentType,
      scope: draft.scope,
      tags: tagsOf(draft.tags),
      ...(draft.category.trim() ? { category: draft.category.trim() } : {}),
      ...(draft.scope === "project" ? { projectID: draft.projectID } : {}),
    },
  }
}

export const CONTENT_TYPES = [
  "text",
  "markdown",
  "code",
  "url",
  "technical",
  "instruction",
  "troubleshooting",
  "api",
  "credential-reference",
] as const

/** The type select only offers these, so an unexpected value falls back to plain text. */
export const contentTypeOf = (value: string): KnowledgeEntry["contentType"] =>
  CONTENT_TYPES.find((type) => type === value) ?? "text"

export const scopeOf = (value: string): KnowledgeEntry["scope"] => (value === "project" ? "project" : "global")

export const contentTypeLabel = (type: KnowledgeEntry["contentType"]): string =>
  type === "credential-reference"
    ? "Credential reference"
    : type.charAt(0).toUpperCase() + type.slice(1)

export const indexTone = (state: KnowledgeFile["index"]): string =>
  state === "indexed"
    ? "text-[var(--v2-state-fg-success)]"
    : state === "failed"
      ? "text-[var(--v2-state-fg-danger)]"
      : "text-[var(--v2-state-fg-warning)]"

export const formatBytes = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`

export const documentSummary = (file: KnowledgeFile): string =>
  `${file.kind.toUpperCase()} · ${formatBytes(file.size)} · ${
    file.index === "indexed"
      ? plural(file.chunks.length, "passage")
      : file.index === "failed"
        ? "not indexed"
        : "indexing…"
  }`

const SUPPORTED = [".pdf", ".docx", ".xlsx", ".csv", ".txt", ".md", ".markdown"]

/** The server re-checks the extension; this only keeps an obviously wrong file out of the request. */
export const uploadKind = (name: string): string | undefined => {
  const lower = name.toLowerCase()
  return SUPPORTED.find((extension) => lower.endsWith(extension))
}

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024

/** Base64 for the upload payload. Chunked so a large document does not overflow the argument list. */
export const base64 = (bytes: Uint8Array): string =>
  btoa(
    Array.from(
      { length: Math.ceil(bytes.length / 0x8000) },
      (_, index) => String.fromCharCode(...bytes.subarray(index * 0x8000, (index + 1) * 0x8000)),
    ).join(""),
  )

export type ViewState = "loading" | "error" | "empty" | "ready"

export const viewState = (input: {
  readonly loading: boolean
  readonly error?: string
  readonly notes: ReadonlyArray<KnowledgeEntry>
  readonly documents: ReadonlyArray<KnowledgeFile>
}): ViewState =>
  input.loading
    ? "loading"
    : input.error !== undefined
      ? "error"
      : input.notes.length === 0 && input.documents.length === 0
        ? "empty"
        : "ready"
