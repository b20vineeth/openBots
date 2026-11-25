export * as Catalog from "./catalog.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

/**
 * The contract published by `openbots-marketplace/schemas/catalog.schema.json`. It is restated here
 * because OpenBots cannot depend on a repository at runtime; the marketplace validator and this
 * schema must change together, and `schemaVersion` is the only field that may signal a break.
 */

export const SchemaVersion = Schema.Literal(1)
export type SchemaVersion = typeof SchemaVersion.Type

const CatalogVersion = Schema.String.check(Schema.isPattern(/^[0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[0-9]+)?$/u))
export type CatalogVersion = typeof CatalogVersion.Type

const Timestamp = Schema.String.check(Schema.isPattern(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$/u))

const Version = Schema.String.check(Schema.isPattern(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/u))
const Tag = Schema.String.check(Schema.isPattern(/^v?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/u))

/** A full immutable commit; branches, tags and short SHAs are not addresses this catalog accepts. */
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u))
const Digest = Schema.String.check(Schema.isPattern(/^sha256:[0-9a-f]{64}$/u))
/** HTTPS only, and never with credentials in the URL. */
const HttpsUrl = Schema.String.check(Schema.isPattern(/^https:\/\/[^@\s]+$/u))
const Identity = Schema.String.check(Schema.isPattern(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?\.[a-z0-9][a-z0-9._-]*$/u))
const ManifestPath = Schema.String.check(
  Schema.isPattern(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/u),
)
const SemverRange = Schema.String.check(Schema.isPattern(/^[<>=^~*0-9][<>=^~*0-9. |+-]*$/u))
const Kebab = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u))
const Icon = Schema.String.check(Schema.isPattern(/^icons\/[A-Za-z0-9._-]+\.(?:png|svg|webp)$/u))

export const Type = Schema.Literals(["plugin", "skill", "mcp", "utcp"]).annotate({
  identifier: "Catalog.Type",
  description: "The runtime class an entry installs as.",
})
export type Type = typeof Type.Type

export const Platform = Schema.Literals(["win32", "darwin", "linux"]).annotate({
  identifier: "Catalog.Platform",
})
export type Platform = typeof Platform.Type

export const Publisher = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/u)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  /** Declared by the catalog only. OpenBots has no signature verification yet, so it is not trust. */
  verified: Schema.Boolean,
}).annotate({ identifier: "Catalog.Publisher" })
export type Publisher = typeof Publisher.Type

export const Repository = Schema.Struct({
  url: HttpsUrl,
  tag: Tag,
  commit: Commit,
  manifestPath: ManifestPath,
  digest: Digest,
}).annotate({ identifier: "Catalog.Repository" })
export type Repository = typeof Repository.Type

export const Compatibility = Schema.Struct({
  openbots: SemverRange,
  platforms: Schema.Array(Platform).check(Schema.isMinLength(1)),
}).annotate({ identifier: "Catalog.Compatibility" })
export type Compatibility = typeof Compatibility.Type

export const Status = Schema.Struct({
  enabled: Schema.Boolean,
  revoked: Schema.Boolean,
  revokedReason: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)).pipe(optional),
}).annotate({ identifier: "Catalog.Status" })
export type Status = typeof Status.Type

export const Entry = Schema.Struct({
  id: Identity,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  description: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  type: Type,
  category: Kebab,
  publisher: Publisher,
  version: Version,
  repository: Repository,
  compatibility: Compatibility,
  icon: Icon,
  tags: Schema.Array(Kebab).check(Schema.isMaxLength(12)),
  documentation: HttpsUrl,
  status: Status,
}).annotate({ identifier: "Catalog.Entry" })
export type Entry = typeof Entry.Type

/** An empty `extensions` array is a valid catalog: the official source ships that way. */
export const Document = Schema.Struct({
  schemaVersion: SchemaVersion,
  catalogVersion: CatalogVersion,
  generatedAt: Timestamp,
  extensions: Schema.Array(Entry),
}).annotate({ identifier: "Catalog.Document" })
export type Document = typeof Document.Type

export const Source = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  url: Schema.String,
  /** True only for the compiled-in official source, not for a configured override. */
  official: Schema.Boolean,
}).annotate({ identifier: "Catalog.Source" })
export type Source = typeof Source.Type

/**
 * What OpenBots can prove about one entry. `revoked` and `disabled` come from the catalog's own
 * status, the rest from this application and host. `unknown` is used whenever the range cannot be
 * evaluated, so an unreadable constraint is never reported as compatible.
 */
export const CompatibilityStatus = Schema.Literals([
  "compatible",
  "incompatible-version",
  "unsupported-platform",
  "revoked",
  "disabled",
  "unknown",
]).annotate({ identifier: "Catalog.CompatibilityStatus" })
export type CompatibilityStatus = typeof CompatibilityStatus.Type

export const EntryView = Schema.Struct({
  entry: Entry,
  compatibility: CompatibilityStatus,
  reasons: Schema.Array(Schema.String),
}).annotate({ identifier: "Catalog.EntryView" })
export type EntryView = typeof EntryView.Type

export const Validation = Schema.Literals(["valid", "invalid", "absent"]).annotate({
  identifier: "Catalog.Validation",
  description: "Whether the stored snapshot is readable. It says nothing about publisher trust.",
})
export type Validation = typeof Validation.Type

export const ErrorCode = Schema.Literals([
  "INVALID_SOURCE",
  "UNAVAILABLE",
  "TIMEOUT",
  "RESPONSE_TOO_LARGE",
  "HTTP_ERROR",
  "INVALID_CATALOG",
  "DUPLICATE_IDENTITY",
  "CACHE_UNAVAILABLE",
]).annotate({ identifier: "Catalog.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type

export const Failure = Schema.Struct({
  code: ErrorCode,
  message: Schema.String,
  detail: Schema.String.pipe(optional),
}).annotate({ identifier: "Catalog.Failure" })
export type Failure = typeof Failure.Type

export const State = Schema.Struct({
  /** Whether a validated snapshot is available to read. */
  present: Schema.Boolean,
  /** Older than the refresh interval, so the catalog should be refreshed. */
  stale: Schema.Boolean,
  /** Serving a snapshot because the last refresh failed; the snapshot is still valid. */
  offline: Schema.Boolean,
  validation: Validation,
  lastSuccessfulRefresh: Schema.Number.pipe(optional),
  lastAttempt: Schema.Number.pipe(optional),
  etag: Schema.String.pipe(optional),
  contentDigest: Schema.String.pipe(optional),
  /** The last failed attempt, kept beside the snapshot it did not replace. */
  error: Failure.pipe(optional),
}).annotate({ identifier: "Catalog.State" })
export type State = typeof State.Type

/**
 * The read-only catalog projection. `trust` is deliberately fixed to schema-only until signature
 * and publisher verification exist; clients must not read `publisher.verified` as installation
 * approval.
 */
export const View = Schema.Struct({
  source: Source,
  schemaVersion: SchemaVersion.pipe(optional),
  catalogVersion: CatalogVersion.pipe(optional),
  generatedAt: Timestamp.pipe(optional),
  entries: Schema.Array(EntryView),
  state: State,
  trust: Schema.Literal("schema-only"),
}).annotate({ identifier: "Catalog.View" })
export type View = typeof View.Type
