export * as CodeIndexSchema from "./schema.js"

import { Effect, Schema } from "effect"
import type {
  ExportStatus,
  FrameworkMetadata,
  LanguageName,
  ReferenceKind,
  SymbolKind,
  Visibility,
} from "../parser/symbol.js"
import type { ProjectSchema } from "../project/schema.js"
import type { AbsolutePath } from "../schema.js"

/**
 * Bump when stored symbol shape or extraction semantics change. Stored indexes
 * with another version are reported stale and reindexed on the next pass.
 */
export const INDEX_VERSION = 2

/**
 * Bump when the bundled Tree-sitter grammar set changes. Versions are recorded
 * per file so a grammar upgrade invalidates only what that grammar produced.
 */
export const GRAMMAR_VERSION = "tree-sitter-0.25.10"

export type IndexStatus = "failed" | "idle" | "indexing" | "ready" | "stale"

export class NotAuthorizedError extends Schema.TaggedError<NotAuthorizedError>()("CodeIndex.NotAuthorizedError", {
  projectID: Schema.String,
  directory: Schema.String,
}) {}

export class InvalidPathError extends Schema.TaggedError<InvalidPathError>()("CodeIndex.InvalidPathError", {
  path: Schema.String,
  directory: Schema.String,
}) {}

export type Error = InvalidPathError | NotAuthorizedError

/** Every operation carries the project scope it is authorized against. */
export type Scope = {
  readonly projectID: ProjectSchema.ID
  readonly directory: AbsolutePath
}

export type IndexingOptions = {
  /** Reindexes every candidate file even when its hash is unchanged. */
  readonly force?: boolean
  /** Bounded per-run parse concurrency. Defaults to `DEFAULT_CONCURRENCY`. */
  readonly concurrency?: number
  readonly maxFileBytes?: number
  readonly maxFiles?: number
  /** Extra gitignore-style patterns, evaluated after `.gitignore` files. */
  readonly excluded?: readonly string[]
}

export type IndexProjectInput = Scope &
  IndexingOptions & {
    /** Called after each file so callers can render progress without polling. */
    readonly progress?: (update: IndexProgress) => Effect.Effect<void>
  }

export type IndexProgress = {
  readonly projectID: ProjectSchema.ID
  readonly filesIndexed: number
  readonly filesTotal: number
}

export type IndexSummary = {
  readonly projectID: ProjectSchema.ID
  readonly directory: AbsolutePath
  readonly status: IndexStatus
  readonly filesIndexed: number
  readonly filesSkipped: number
  readonly filesRemoved: number
  readonly filesFailed: number
  readonly symbols: number
  readonly imports: number
  readonly references: number
  readonly durationMilliseconds: number
}

export type IndexFileInput = Scope & {
  readonly filePath: string
  readonly force?: boolean
  readonly maxFileBytes?: number
  readonly excluded?: readonly string[]
}

export type FileIndexReason = "excluded" | "missing" | "parse-error" | "too-large" | "unchanged" | "unsupported"

export type FileIndexResult = {
  readonly path: string
  readonly indexed: boolean
  readonly reason?: FileIndexReason
  readonly symbols: number
  readonly imports: number
  readonly references: number
}

export type RemoveFileInput = Scope & { readonly filePath: string }
export type RenameFileInput = Scope & { readonly from: string; readonly to: string }

export type FindSymbolsInput = Scope & {
  readonly query?: string
  readonly kind?: SymbolKind
  readonly language?: LanguageName
  readonly limit?: number
}

export type SymbolRecord = {
  readonly id: string
  readonly filePath: string
  readonly language: LanguageName
  readonly name: string
  readonly qualifiedName: string
  readonly kind: SymbolKind
  readonly parentID?: string
  readonly signature: string
  readonly visibility: Visibility
  readonly exported: ExportStatus
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
  readonly decorators?: string[]
  readonly framework?: FrameworkMetadata
  readonly imports: string[]
}

export type ImportRecord = {
  readonly specifier: string
  readonly kind: "export-from" | "import" | "require"
  readonly names: string[]
  /** Local-to-imported pairs, used to resolve aliases without name matching. */
  readonly bindings?: readonly { readonly local: string; readonly imported: string }[]
  readonly line: number
  readonly column: number
}

export type FileSymbolsInput = Scope & { readonly filePath: string }

export type FindImportsInput = Scope & {
  /** Restricts results to one project-relative file. */
  readonly path?: string
  /** Case-insensitive substring match on the import specifier. */
  readonly specifier?: string
  readonly limit?: number
}

export type ImportMatch = ImportRecord & { readonly path: string }

/** One syntactic reference site as stored, before resolution. */
export type ReferenceRecord = {
  readonly name: string
  readonly member?: string
  readonly kind: ReferenceKind
  readonly specifier?: string
  readonly namespace?: boolean
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
  readonly enclosing?: string
}

export type FindReferencesInput = Scope & {
  /** Declared name, optionally qualified (`UserService.findUserById`). */
  readonly name: string
  /** Restricts the definition lookup to one project-relative file. */
  readonly path?: string
  readonly limit?: number
}

export type ReferenceMatch = {
  readonly path: string
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
  readonly name: string
  readonly member?: string
  readonly kind: ReferenceKind
  readonly enclosing?: string
  readonly resolution: "ambiguous" | "confirmed"
  readonly targetPath?: string
}

export type AmbiguousReference = ReferenceMatch & {
  readonly candidates: { readonly id: string; readonly path: string; readonly qualifiedName: string }[]
}

export type ReferenceResult = {
  readonly indexed: boolean
  readonly definition?: SymbolRecord
  readonly candidates: SymbolRecord[]
  /** Reference sites whose language-level resolution reaches the definition. */
  readonly references: ReferenceMatch[]
  /** Sites that match by name but resolve to more than one declaration. */
  readonly ambiguous: AmbiguousReference[]
  /** Name matches whose language-level resolution found no project declaration. */
  readonly unresolved: number
  /** Files whose imports resolve to the definition's file. */
  readonly imports: ImportMatch[]
  readonly note?: string
}

export type FindCallersInput = Scope & {
  /** Declared name, optionally qualified (`UserService.findUserById`). */
  readonly name: string
  /** Restricts the definition lookup to one project-relative file. */
  readonly path?: string
  /** Caller levels to follow; 1 is direct callers. Clamped to 1..4. */
  readonly depth?: number
  readonly limit?: number
}

export type CallerNode = {
  /** Enclosing symbol of the call site, absent when the call is not inside one. */
  readonly symbol?: SymbolRecord
  /** Where the call is written. */
  readonly callSite: { readonly line: number; readonly column: number }
  readonly path: string
  /** The enclosing symbol's declaration, or the call site when it has none. */
  readonly line: number
  readonly column: number
  readonly depth: number
  /** `confirmed` means the resolver reached the declaration, so nothing here is inferred. */
  readonly resolution: "confirmed"
  readonly targetPath?: string
}

export type CallerResult = {
  readonly indexed: boolean
  readonly target?: SymbolRecord
  readonly callers: CallerNode[]
  /** Levels actually followed, after clamping. */
  readonly depth: number
  /** A bound stopped the traversal before every caller was listed. */
  readonly truncated: boolean
  readonly note?: string
}

export type ImpactClassification = "directly-affected" | "indirectly-affected" | "potentially-affected" | "requires-runtime-verification"

export type ImpactNode = {
  /** The enclosing declaration, absent for a file-level reference. */
  readonly symbol?: SymbolRecord
  readonly path: string
  readonly line: number
  readonly column: number
  readonly depth: number
  readonly classification: ImpactClassification
  readonly reason: "caller" | "reference"
  readonly callSite?: { readonly line: number; readonly column: number }
}

export type ImpactEndpoint = {
  readonly path: string
  readonly line: number
  readonly handler: string
  readonly className: string
  readonly annotation: string
  readonly httpMethod: string
  readonly route?: string
  readonly resolved: boolean
  readonly depth: number
}

/** Impact is derived from confirmed caller and reference edges; it is not a runtime trace. */
export type ImpactResult = {
  readonly indexed: boolean
  readonly target?: SymbolRecord
  readonly direct: ImpactNode[]
  readonly indirect: ImpactNode[]
  readonly potential: ImpactNode[]
  readonly tests: ImpactNode[]
  readonly endpoints: ImpactEndpoint[]
  readonly imports: ImportMatch[]
  readonly unresolved: number
  readonly depth: number
  readonly truncated: boolean
  readonly note: string
}

export type FileSymbols = {
  readonly path: string
  readonly indexed: boolean
  readonly language?: LanguageName
  readonly contentHash?: string
  readonly timeIndexed?: number
  readonly symbols: SymbolRecord[]
  readonly imports: ImportRecord[]
}

export type StatusInput = Scope

export type Status = {
  readonly projectID: ProjectSchema.ID
  readonly directory: string
  readonly status: IndexStatus
  readonly indexed: boolean
  /** True when the stored index cannot be trusted without a reindex. */
  readonly stale: boolean
  /** True when an index or grammar version change forces a full rebuild. */
  readonly requiresRebuild: boolean
  readonly files: number
  readonly symbols: number
  readonly indexVersion: number
  readonly grammarVersion: string
  readonly lastIndexed?: number
  readonly progress?: IndexProgress
  readonly error?: string
}

export type CancelInput = Scope

export type WatchInput = Scope & {
  readonly excluded?: readonly string[]
  readonly debounceMilliseconds?: number
}

/** Files parsed at once. Conservative because parsing is synchronous WASM. */
export const DEFAULT_CONCURRENCY = 2

/** Files above this size are recorded but not parsed. */
export const DEFAULT_MAX_FILE_BYTES = 512 * 1024

/** Upper bound on one project pass so a runaway tree cannot starve the UI. */
export const DEFAULT_MAX_FILES = 20_000
