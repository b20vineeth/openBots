export * as SkillManaged from "./skill-managed.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const SourceType = Schema.Literals(["git", "folder", "zip"]).annotate({
  identifier: "SkillManaged.SourceType",
})
export type SourceType = typeof SourceType.Type

export const ReferenceType = Schema.Literals(["branch", "tag", "commit"]).annotate({
  identifier: "SkillManaged.ReferenceType",
})
export type ReferenceType = typeof ReferenceType.Type

/** Where a managed skill came from. Local paths are stored so the skill can be identified, not re-read. */
export const Source = Schema.Struct({
  type: SourceType,
  location: Schema.String,
  reference: optional(Schema.String),
  referenceType: optional(ReferenceType),
  commit: optional(Schema.String),
}).annotate({ identifier: "SkillManaged.Source" })
export type Source = typeof Source.Type

export const Managed = Schema.Struct({
  name: Schema.String,
  enabled: Schema.Boolean,
  /** Directory name inside the managed root; never a path from the registry. */
  directory: Schema.String,
  source: Source,
  installedAt: Schema.Number,
}).annotate({ identifier: "SkillManaged.Managed" })
export type Managed = typeof Managed.Type

/** Stored beside the skills, not inside one, so discovery never reads it as a skill file. */
export const Manifest = Schema.Struct({
  version: Schema.Literal(1),
  skills: Schema.Array(Managed),
}).annotate({ identifier: "SkillManaged.Manifest" })
export type Manifest = typeof Manifest.Type

export const Installed = Schema.Struct({
  name: Schema.String,
  location: Schema.String,
  enabled: Schema.Boolean,
  source: SourceType,
  commit: optional(Schema.String),
}).annotate({ identifier: "SkillManaged.Installed" })
export type Installed = typeof Installed.Type

export const Update = Schema.Struct({
  name: Schema.String,
  available: Schema.Boolean,
  current: optional(Schema.String),
  latest: optional(Schema.String),
  reason: optional(Schema.String),
}).annotate({ identifier: "SkillManaged.Update" })
export type Update = typeof Update.Type

export const ErrorCode = Schema.Literals([
  "INVALID_SOURCE",
  "INVALID_SKILL",
  "DUPLICATE_SKILL",
  "SKILL_EXISTS",
  "UNMANAGED_SKILL",
  "MANIFEST_INVALID",
  "ZIP_INVALID",
  "ZIP_TRAVERSAL",
  "SYMLINK_REJECTED",
  "PATH_TRAVERSAL",
  "UPDATE_UNAVAILABLE",
  "PERMISSION_DENIED",
  "INSTALLATION_DISABLED",
  "INSTALLATION_FAILED",
  "CANCELLED",
]).annotate({ identifier: "SkillManaged.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type
