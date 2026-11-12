export * as Knowledge from "./knowledge.js"

import { Option, Schema } from "effect"
import path from "path"
import { rename } from "fs/promises"
import { CreateInput, Document, Entry, ExportFile, ID, UpdateInput } from "@openbots/schema/knowledge"

export const filename = "knowledge.json"

export type Rejection = { readonly ok: false; readonly message: string; readonly field?: string }
export type Outcome<T> = { readonly ok: true; readonly value: T } | Rejection

export const empty: Document = { version: 1, entries: [] }

const reject = (message: string, field?: string): Rejection => ({ ok: false, message, field })
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const decodeDocument = Schema.decodeUnknownOption(Document)
const decodeExport = Schema.decodeUnknownOption(ExportFile)

/** A corrupt file degrades to an empty document rather than taking the note list down. */
export function fromJson(text: string): Document {
  if (!text.trim()) return empty
  const raw = decodeJson(text)
  if (Option.isNone(raw)) return empty
  return Option.getOrElse(decodeDocument(raw.value), () => empty)
}

/**
 * Shape checks for material that belongs in the credential store, not in a note. This is a
 * refusal, not a sanitizer: rewriting a user's text would silently save something they did not
 * write, so a note that looks like it holds a secret is rejected and pointed at credentials.
 */
const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/i,
  /\bpassword\s*[:=]\s*\S{6,}/i,
]

export function holdsSecretMaterial(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(text))
}

/** A URL note may not be a script or data URL, which would turn a note into an execution path. */
export function unsafeContent(input: { contentType: Entry["contentType"]; content: string }): string | undefined {
  if (input.contentType === "url" && /^\s*(javascript|data|vbscript|file):/i.test(input.content))
    return "Knowledge URL notes must use http or https"
  if (input.contentType === "url" && !/^\s*https?:\/\//i.test(input.content))
    return "Knowledge URL notes must use http or https"
  return undefined
}

function requireEntry(document: Document, id: string) {
  const entry = document.entries.find((item) => item.id === id)
  return entry ? ({ ok: true, value: entry } as const) : reject(`No knowledge entry with id ${id}`, "id")
}

/** A project note is visible only inside its project; global notes are visible everywhere. */
export function visible(document: Document, projectID?: string): ReadonlyArray<Entry> {
  return document.entries.filter(
    (entry) => entry.scope === "global" || (projectID !== undefined && entry.projectID === projectID),
  )
}

/** A caller may change a note only in the scope it acts in. */
function canChange(entry: Entry, projectID?: string): boolean {
  if (entry.scope === "global") return true
  return projectID !== undefined && entry.projectID === projectID
}

export function createEntry(
  document: Document,
  input: CreateInput,
): Outcome<{ document: Document; entry: Entry }> {
  const title = input.title.trim()
  if (!title) return reject("Note title cannot be empty", "title")

  const scope = input.scope ?? "global"
  if (scope === "project" && !input.projectID) return reject("A project note requires projectID", "projectID")
  if (scope === "global" && input.projectID) return reject("A global note cannot belong to a project", "projectID")

  const contentType = input.contentType ?? "markdown"
  if (holdsSecretMaterial(input.content))
    return reject(
      "This note looks like it holds a secret. Store the value in the credential store and reference it instead.",
      "content",
    )
  const unsafe = unsafeContent({ contentType, content: input.content })
  if (unsafe) return reject(unsafe, "content")
  if (contentType === "credential-reference" && !input.credentialID)
    return reject("A credential reference note must name a stored credential", "credentialID")

  const now = Date.now()
  const entry: Entry = {
    id: ID.create(),
    title,
    content: input.content,
    contentType,
    category: input.category,
    tags: (input.tags ?? []).map((tag) => tag.trim()).filter((tag) => tag.length > 0),
    scope,
    projectID: input.projectID,
    source: input.source ?? "manual",
    sourceReference: input.sourceReference,
    sensitivity: input.sensitivity ?? (input.credentialID ? "sensitive" : "normal"),
    credentialID: input.credentialID,
    expiresAt: input.expiresAt,
    archived: false,
    version: 1,
    time: { created: now, updated: now },
  }

  return { ok: true, value: { document: { ...document, entries: [...document.entries, entry] }, entry } }
}

export function updateEntry(document: Document, input: UpdateInput): Outcome<{ document: Document; entry: Entry }> {
  const found = requireEntry(document, input.id)
  if (!found.ok) return found
  const current = found.value

  if (!canChange(current, input.projectID))
    return reject("This note belongs to another project", "projectID")

  const title = input.title !== undefined ? input.title.trim() : current.title
  if (!title) return reject("Note title cannot be empty", "title")

  const content = input.content ?? current.content
  const contentType = input.contentType ?? current.contentType
  if (input.content !== undefined && holdsSecretMaterial(input.content))
    return reject(
      "This note looks like it holds a secret. Store the value in the credential store and reference it instead.",
      "content",
    )
  const unsafe = unsafeContent({ contentType, content })
  if (unsafe) return reject(unsafe, "content")

  const credentialID = input.credentialID !== undefined ? (input.credentialID ?? undefined) : current.credentialID
  if (contentType === "credential-reference" && !credentialID)
    return reject("A credential reference note must name a stored credential", "credentialID")

  const changed = content !== current.content || title !== current.title
  const next: Entry = {
    ...current,
    title,
    content,
    contentType,
    category: input.category !== undefined ? (input.category ?? undefined) : current.category,
    tags:
      input.tags !== undefined
        ? input.tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0)
        : current.tags,
    sensitivity: input.sensitivity ?? current.sensitivity,
    credentialID,
    expiresAt: input.expiresAt !== undefined ? (input.expiresAt ?? undefined) : current.expiresAt,
    version: changed ? current.version + 1 : current.version,
    time: { created: current.time.created, updated: Date.now() },
  }

  return {
    ok: true,
    value: {
      document: { ...document, entries: document.entries.map((item) => (item.id === current.id ? next : item)) },
      entry: next,
    },
  }
}

export function removeEntry(document: Document, id: ID, projectID?: string): Outcome<{ document: Document }> {
  const found = requireEntry(document, id)
  if (!found.ok) return found
  if (!canChange(found.value, projectID)) return reject("This note belongs to another project", "projectID")
  return { ok: true, value: { document: { ...document, entries: document.entries.filter((item) => item.id !== id) } } }
}

/** Archiving keeps the note and its content; only visibility in the default list changes. */
export function archiveEntry(
  document: Document,
  id: ID,
  projectID?: string,
  archived = true,
): Outcome<{ document: Document; entry: Entry }> {
  const found = requireEntry(document, id)
  if (!found.ok) return found
  if (!canChange(found.value, projectID)) return reject("This note belongs to another project", "projectID")
  const next: Entry = { ...found.value, archived, time: { ...found.value.time, updated: Date.now() } }
  return {
    ok: true,
    value: {
      document: { ...document, entries: document.entries.map((item) => (item.id === id ? next : item)) },
      entry: next,
    },
  }
}

export type Filter = {
  readonly projectID?: string
  readonly text?: string
  readonly category?: string
  readonly tags?: ReadonlyArray<string>
  readonly contentType?: Entry["contentType"]
  readonly archived?: boolean
  readonly includeExpired?: boolean
  readonly now?: number
}

/**
 * Retrieval is bounded and filtered here rather than by handing everything to a model. An
 * expired or archived note is excluded unless the caller explicitly asks for it.
 */
export function filterEntries(document: Document, filter: Filter = {}): ReadonlyArray<Entry> {
  const now = filter.now ?? Date.now()
  const needle = filter.text?.trim().toLowerCase()
  const tags = (filter.tags ?? []).map((tag) => tag.toLowerCase())
  return visible(document, filter.projectID).filter((entry) => {
    if (entry.archived !== (filter.archived ?? false)) return false
    if (filter.includeExpired !== true && entry.expiresAt !== undefined && entry.expiresAt <= now) return false
    if (filter.category !== undefined && entry.category !== filter.category) return false
    if (filter.contentType !== undefined && entry.contentType !== filter.contentType) return false
    if (tags.length > 0 && !tags.every((tag) => entry.tags.some((item) => item.toLowerCase() === tag))) return false
    if (!needle) return true
    return (
      entry.title.toLowerCase().includes(needle) ||
      entry.content.toLowerCase().includes(needle) ||
      entry.tags.some((tag) => tag.toLowerCase().includes(needle))
    )
  })
}

/** Export withholds credentials and project ownership; only readable content travels. */
export function exportEntries(entries: ReadonlyArray<Entry>): ExportFile {
  return {
    kind: "openbots.knowledge",
    version: 1,
    exportedAt: Date.now(),
    entries: entries.map((entry) => ({
      title: entry.title,
      content: entry.content,
      contentType: entry.contentType,
      category: entry.category,
      tags: entry.tags,
    })),
  }
}

/**
 * Import is untrusted data. Notes always land non-archived, with a fresh identity, and any entry
 * carrying a secret or an unsafe URL rejects the whole file instead of importing part of it.
 */
export function importFile(
  document: Document,
  raw: unknown,
  options: { readonly projectID?: string; readonly scope?: Entry["scope"] } = {},
): Outcome<{ document: Document; imported: ReadonlyArray<Entry> }> {
  const parsed = decodeJson(JSON.stringify(raw))
  if (Option.isNone(parsed)) return reject("Not valid JSON")
  const decoded = decodeExport(parsed.value)
  if (Option.isNone(decoded)) return reject("Not a valid OpenBots knowledge export file")

  const scope = options.scope ?? (options.projectID ? "project" : "global")
  if (scope === "project" && !options.projectID) return reject("A project import requires projectID", "projectID")

  let next = document
  const imported: Entry[] = []
  for (const portable of decoded.value.entries) {
    if (holdsSecretMaterial(portable.content))
      return reject(`'${portable.title}' looks like it holds a secret; import it through the credential store`, "entries")
    const unsafe = unsafeContent({ contentType: portable.contentType, content: portable.content })
    if (unsafe) return reject(`'${portable.title}': ${unsafe}`, "entries")
    const created = createEntry(next, {
      title: portable.title,
      content: portable.content,
      contentType: portable.contentType,
      category: portable.category,
      tags: portable.tags,
      scope,
      projectID: scope === "project" ? (options.projectID as Entry["projectID"]) : undefined,
      source: "import",
    })
    if (!created.ok) return created
    next = created.value.document
    imported.push(created.value.entry)
  }
  return { ok: true, value: { document: next, imported } }
}

/** The value a prompt may quote for a note: never a credential, never an unresolved reference. */
export function quotable(entry: Entry): { readonly text: string; readonly redacted: boolean } {
  if (entry.credentialID === undefined) return { text: entry.content, redacted: false }
  return { text: `[credential ${entry.credentialID}] ${entry.content}`, redacted: true }
}

export type Store = {
  readonly read: Document
  readonly write: (document: Document) => Promise<void>
}

export function fileStore(directory: string): Store {
  const target = path.join(directory, filename)
  return {
    read: empty,
    write: async (document) => {
      const temporary = `${target}.${crypto.randomUUID()}.tmp`
      await Bun.write(temporary, `${JSON.stringify(document, null, 2)}\n`)
      // A rename keeps the previous notes intact if the process dies mid-write.
      await rename(temporary, target)
    },
  }
}

export async function open(directory: string): Promise<Store> {
  const store = fileStore(directory)
  const text = await Bun.file(path.join(directory, filename))
    .text()
    .catch(() => "")
  return { ...store, read: fromJson(text) }
}
