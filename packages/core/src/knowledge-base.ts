export * as KnowledgeBase from "./knowledge-base.js"

import { mkdir, rm } from "fs/promises"
import path from "path"
import { Context, Effect, Layer, Ref, Schema, Semaphore } from "effect"
import { Global } from "@openbots/util/global"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import {
  CreateInput,
  Document,
  Entry,
  File,
  ID,
  SearchHit,
  UploadInput,
  UpdateInput,
} from "@openbots/schema/knowledge"
import { Knowledge } from "./knowledge.js"
import { KnowledgeText } from "./knowledge-text.js"

/** Upload bound: large enough for a specification, small enough to extract synchronously. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const MAX_CHUNKS = 2_000
const DEFAULT_LIMIT = 8
const MAX_LIMIT = 25

export class RejectedError extends Schema.TaggedError<RejectedError>()("KnowledgeBase.RejectedError", {
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("KnowledgeBase.NotFoundError", {
  id: Schema.String,
}) {}

export type Filter = { readonly projectID?: string; readonly archived?: boolean; readonly text?: string }

export type SearchInput = { readonly query: string; readonly projectID?: string; readonly limit?: number }

export interface Interface {
  readonly notes: (filter?: Filter) => Effect.Effect<ReadonlyArray<Entry>>
  readonly note: (id: string, projectID?: string) => Effect.Effect<Entry, NotFoundError>
  readonly createNote: (input: CreateInput) => Effect.Effect<Entry, RejectedError>
  readonly updateNote: (input: UpdateInput) => Effect.Effect<Entry, RejectedError>
  readonly removeNote: (id: string, projectID?: string) => Effect.Effect<void, RejectedError>
  readonly files: (filter?: { readonly projectID?: string }) => Effect.Effect<ReadonlyArray<File>>
  readonly file: (id: string, projectID?: string) => Effect.Effect<File, NotFoundError | RejectedError>
  readonly upload: (input: UploadInput) => Effect.Effect<File, RejectedError>
  readonly reindex: (id: string, projectID?: string) => Effect.Effect<File, RejectedError | NotFoundError>
  readonly removeFile: (id: string, projectID?: string) => Effect.Effect<void, RejectedError | NotFoundError>
  readonly search: (input: SearchInput) => Effect.Effect<ReadonlyArray<SearchHit>>
  readonly stats: (projectID?: string) => Effect.Effect<{ notes: number; documents: number; chunks: number; failed: number }>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/KnowledgeBase") {}

const files = (document: Document): ReadonlyArray<File> => document.files ?? []

const decodeId = Schema.decodeUnknownOption(ID)

/** A caller may change a note or document only in the scope it acts in; global material is shared. */
function canChange(scope: Entry["scope"], owner: string | undefined, projectID: string | undefined) {
  if (scope === "global") return true
  return projectID !== undefined && owner === projectID
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const directory = path.join(global.data, "knowledge")
    // Source bytes are kept only for documents that failed extraction, so Reindex can retry them.
    const blobs = path.join(directory, "blobs")
    const store = yield* Effect.promise(() => Knowledge.open(directory))
    const document = yield* Ref.make<Document>({ ...store.read, files: files(store.read) })
    const writes = yield* Semaphore.make(1)

    const persist = (next: Document) =>
      writes.withPermit(
        Effect.gen(function* () {
          yield* Effect.promise(() => store.write(next))
          yield* Ref.set(document, next)
        }),
      )

    const read = () => Ref.get(document)

    const visibleFile = (file: File, projectID: string | undefined) =>
      file.scope === "global" || (projectID !== undefined && file.projectID === projectID)

    const requireFile = (current: Document, id: string, projectID?: string) =>
      Effect.gen(function* () {
        const match = files(current).find((file) => file.id === id)
        if (!match) return yield* new NotFoundError({ id })
        if (!visibleFile(match, projectID)) return yield* new NotFoundError({ id })
        return match
      })

    const notes = (filter: Filter = {}) =>
      Effect.gen(function* () {
        const current = yield* read()
        const text = filter.text?.trim().toLowerCase()
        return Knowledge.filterEntries(current, {
          projectID: filter.projectID,
          archived: filter.archived ?? false,
        }).flatMap((entry) =>
          text && !`${entry.title} ${entry.content} ${entry.tags.join(" ")}`.toLowerCase().includes(text) ? [] : [entry],
        )
      })

    const note = (id: string, projectID?: string) =>
      Effect.gen(function* () {
        const current = yield* read()
        const match = Knowledge.filterEntries(current, { projectID, archived: undefined }).find(
          (entry) => entry.id === id,
        )
        if (!match) return yield* new NotFoundError({ id })
        return match
      })

    const createNote = (input: CreateInput) =>
      Effect.gen(function* () {
        const current = yield* read()
        const created = Knowledge.createEntry(current, input)
        if (!created.ok) return yield* new RejectedError({ message: created.message, field: created.field })
        yield* persist(created.value.document)
        return created.value.entry
      })

    const updateNote = (input: UpdateInput) =>
      Effect.gen(function* () {
        const current = yield* read()
        const updated = Knowledge.updateEntry(current, input)
        if (!updated.ok) return yield* new RejectedError({ message: updated.message, field: updated.field })
        yield* persist(updated.value.document)
        return updated.value.entry
      })

    const removeNote = (id: string, projectID?: string) =>
      Effect.gen(function* () {
        const current = yield* read()
        const entryID = decodeId(id)
        if (entryID._tag === "None") return yield* new RejectedError({ message: "Unknown note", field: "id" })
        const removed = Knowledge.removeEntry(current, entryID.value, projectID)
        if (!removed.ok) return yield* new RejectedError({ message: removed.message, field: removed.field })
        yield* persist(removed.value.document)
      })

    const indexFile = (file: File, text: string): File => {
      const chunks = KnowledgeText.chunk(text).slice(0, MAX_CHUNKS)
      if (chunks.length === 0)
        return { ...file, index: "failed", indexError: "This document has no indexable text.", chunks: [] }
      return { ...file, text, chunks, index: "indexed", indexError: undefined }
    }

    const upload = (input: UploadInput) =>
      Effect.gen(function* () {
        const name = input.name.trim()
        if (!name) return yield* new RejectedError({ message: "A file name is required", field: "name" })
        const kind = KnowledgeText.detect(name)
        if (!kind)
          return yield* new RejectedError({
            message: "Unsupported file format. Choose a PDF, DOCX, Excel, CSV, TXT, or Markdown file.",
            field: "name",
          })

        const scope = input.scope ?? (input.projectID ? "project" : "global")
        if (scope === "project" && !input.projectID)
          return yield* new RejectedError({ message: "A project document requires a project", field: "projectID" })
        if (scope === "global" && input.projectID)
          return yield* new RejectedError({ message: "A global document cannot belong to a project", field: "projectID" })

        const bytes = Buffer.from(input.data, "base64")
        if (bytes.byteLength === 0) return yield* new RejectedError({ message: "This document is empty.", field: "data" })
        if (bytes.byteLength > MAX_UPLOAD_BYTES)
          return yield* new RejectedError({ message: "This document is larger than 20 MB.", field: "data" })

        // Identical bytes in the same scope are one document: a second copy would only duplicate passages.
        const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
        const current = yield* read()
        const duplicate = files(current).find(
          (file) => file.hash === hash && file.scope === scope && file.projectID === input.projectID,
        )
        if (duplicate)
          return yield* new RejectedError({
            message: `This document is already saved as "${duplicate.name}".`,
            field: "data",
          })

        const now = Date.now()
        const base: File = {
          id: ID.create(),
          name,
          kind,
          size: bytes.byteLength,
          hash,
          scope,
          projectID: input.projectID,
          text: "",
          chunks: [],
          index: "pending",
          time: { created: now, updated: now },
        }
        const extracted = KnowledgeText.extract(kind, bytes)
        const file = extracted.ok
          ? indexFile(base, extracted.text)
          : { ...base, index: "failed" as const, indexError: extracted.message }

        if (!extracted.ok)
          yield* Effect.promise(async () => {
            // Best effort: a document that fails extraction is still listed with its error even when
            // its source cannot be kept for a later reindex.
            await mkdir(blobs, { recursive: true })
            await Bun.write(path.join(blobs, file.id), bytes)
          }).pipe(Effect.catch(() => Effect.void))

        yield* persist({ ...current, files: [...files(current), file] })
        return file
      })

    const filesFor = (filter: { projectID?: string } = {}) =>
      Effect.gen(function* () {
        const current = yield* read()
        return files(current).filter((file) => visibleFile(file, filter.projectID))
      })

    const file = (id: string, projectID?: string) =>
      Effect.gen(function* () {
        return yield* requireFile(yield* read(), id, projectID)
      })

    const readSource = (file: File) =>
      Effect.gen(function* () {
        const bytes = yield* Effect.promise(() =>
          Bun.file(path.join(blobs, file.id))
            .arrayBuffer()
            .then((buffer) => new Uint8Array(buffer))
            .catch(() => undefined),
        )
        if (!bytes)
          return {
            ok: false as const,
            message: "The original file is no longer stored. Upload it again to reindex.",
          }
        return KnowledgeText.extract(file.kind, bytes)
      })

    const reindex = (id: string, projectID?: string) =>
      Effect.gen(function* () {
        const current = yield* read()
        const match = yield* requireFile(current, id, projectID)
        const extracted = match.text.trim()
          ? ({ ok: true, text: match.text } as const)
          : yield* readSource(match)
        const next = extracted.ok
          ? indexFile({ ...match, time: { ...match.time, updated: Date.now() } }, extracted.text)
          : {
              ...match,
              chunks: [],
              index: "failed" as const,
              indexError: extracted.message,
              time: { ...match.time, updated: Date.now() },
            }
        if (extracted.ok) yield* Effect.promise(() => rm(path.join(blobs, match.id), { force: true }))
        yield* persist({ ...current, files: files(current).map((item) => (item.id === match.id ? next : item)) })
        return next
      })

    const removeFile = (id: string, projectID?: string) =>
      Effect.gen(function* () {
        const current = yield* read()
        const match = yield* requireFile(current, id, projectID)
        if (!canChange(match.scope, match.projectID, projectID))
          return yield* new RejectedError({ message: "This document belongs to another project", field: "projectID" })
        yield* persist({ ...current, files: files(current).filter((item) => item.id !== match.id) })
        yield* Effect.promise(() => rm(path.join(blobs, match.id), { force: true }))
      })

    const search = (input: SearchInput) =>
      Effect.gen(function* () {
        const current = yield* read()
        const limit = Math.min(MAX_LIMIT, Math.max(1, input.limit ?? DEFAULT_LIMIT))
        const query = KnowledgeText.tokens(input.query)
        if (query.length === 0) return []

        const noteHits = Knowledge.filterEntries(current, { projectID: input.projectID }).flatMap((entry): SearchHit[] => {
          const score = KnowledgeText.score(query, entry.title, entry.content)
          if (score <= 0) return []
          return [
            {
              source: "note",
              id: entry.id,
              title: entry.title,
              snippet: KnowledgeText.snippet(entry.content, query),
              reference: `Note "${entry.title}"`,
              score,
              projectID: entry.projectID,
              sensitivity: entry.sensitivity,
            },
          ]
        })

        const documentHits = files(current)
          .filter((entry) => visibleFile(entry, input.projectID) && entry.index === "indexed")
          .flatMap((entry): SearchHit[] => {
            const best = entry.chunks.reduce<{ score: number; chunk: (typeof entry.chunks)[number] } | undefined>(
              (winner, chunk) => {
                const score = KnowledgeText.score(query, entry.name, chunk.text)
                return score > 0 && (winner === undefined || score > winner.score) ? { score, chunk } : winner
              },
              undefined,
            )
            if (!best) return []
            return [
              {
                source: "document",
                id: entry.id,
                title: entry.name,
                snippet: KnowledgeText.snippet(best.chunk.text, query),
                // The citation names the passage, so a reply can point at where it came from.
                reference: `${entry.name} · part ${best.chunk.index + 1} of ${entry.chunks.length}`,
                score: best.score,
                projectID: entry.projectID,
                sensitivity: "normal",
              },
            ]
          })

        return [...noteHits, ...documentHits].sort((left, right) => right.score - left.score).slice(0, limit)
      })

    const stats = (projectID?: string) =>
      Effect.gen(function* () {
        const current = yield* read()
        const visibleNotes = Knowledge.filterEntries(current, { projectID })
        const visibleFiles = files(current).filter((file) => visibleFile(file, projectID))
        return {
          notes: visibleNotes.length,
          documents: visibleFiles.length,
          chunks: visibleFiles.reduce((total, file) => total + file.chunks.length, 0),
          failed: visibleFiles.filter((file) => file.index === "failed").length,
        }
      })

    return Service.of({
      notes,
      note,
      createNote,
      updateNote,
      removeNote,
      files: filesFor,
      file,
      upload,
      reindex,
      removeFile,
      search,
      stats,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })
