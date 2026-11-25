export * as ProjectV2 from "./project-v2.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { AbsolutePath, NonNegativeInt, optional } from "./schema.js"
import { ProjectV2ID } from "./project-v2-id.js"
import { Model } from "./model.js"
import { Permission } from "./permission.js"
import { Skill } from "./skill.js"

export const ID = ProjectV2ID
export type ID = typeof ID.Type

export const Name = Schema.Trim.pipe(
  Schema.check(Schema.isNonEmpty()),
  Schema.annotate({ identifier: "ProjectV2.Name" }),
)
export type Name = typeof Name.Type

/** One skill assigned to a project, with its own enable switch so removal and disabling stay distinct. */
export const SkillAssignment = Schema.Struct({
  id: Skill.ID,
  enabled: Schema.Boolean,
}).annotate({ identifier: "ProjectV2.SkillAssignment" })
export interface SkillAssignment extends Schema.Schema.Type<typeof SkillAssignment> {}

export const Preferences = Schema.Struct({
  model: optional(Model.Ref),
  permissions: optional(Permission.Ruleset),
  timelineDetail: optional(Schema.Unknown),
  /** Absent leaves the location's skills unrestricted; present narrows the project to its enabled entries. */
  skills: optional(Schema.Array(SkillAssignment)),
}).annotate({ identifier: "ProjectV2.Preferences" })
export interface Preferences extends Schema.Schema.Type<typeof Preferences> {}

export const Time = Schema.Struct({
  created: NonNegativeInt,
  updated: NonNegativeInt,
  active: NonNegativeInt,
  archived: optional(NonNegativeInt),
}).annotate({ identifier: "ProjectV2.Time" })
export interface Time extends Schema.Schema.Type<typeof Time> {}

export const Info = Schema.Struct({
  id: ID,
  name: Schema.String,
  description: optional(Schema.String),
  instructions: optional(Schema.String),
  icon: optional(Schema.String),
  color: optional(Schema.String),
  roots: Schema.Array(AbsolutePath),
  defaultRoot: Schema.NullOr(AbsolutePath),
  preferences: optional(Preferences),
  isPinned: Schema.Boolean,
  time: Time,
}).annotate({ identifier: "ProjectV2.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const CreateInput = Schema.Struct({
  id: optional(ID),
  name: Name,
  description: optional(Schema.String),
  instructions: optional(Schema.String),
  icon: optional(Schema.String),
  color: optional(Schema.String),
  roots: optional(Schema.Array(AbsolutePath)),
  defaultRoot: optional(Schema.NullOr(AbsolutePath)),
  preferences: optional(Preferences),
  isPinned: optional(Schema.Boolean),
}).annotate({ identifier: "ProjectV2.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdateInput = Schema.Struct({
  projectID: ID,
  name: optional(Name),
  description: optional(Schema.NullOr(Schema.String)),
  instructions: optional(Schema.NullOr(Schema.String)),
  icon: optional(Schema.NullOr(Schema.String)),
  color: optional(Schema.NullOr(Schema.String)),
  roots: optional(Schema.Array(AbsolutePath)),
  defaultRoot: optional(Schema.NullOr(AbsolutePath)),
  /**
   * What a folder removal does with the conversations still inside it. `block` (the default) refuses
   * the edit, `detach` keeps them and moves them to the project's primary folder, and `reassign`
   * moves them to `reassignTo`. Nothing on disk is deleted in any case, and conversation history is
   * preserved because only the working directory of the conversation changes.
   */
  removeRoots: optional(Schema.Literals(["block", "detach", "reassign"])),
  /** A folder that stays configured, and where affected conversations move under `reassign`. */
  reassignTo: optional(AbsolutePath),
  preferences: optional(Schema.NullOr(Preferences)),
  isPinned: optional(Schema.Boolean),
}).annotate({ identifier: "ProjectV2.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

export const ListInput = Schema.Struct({
  archived: optional(Schema.Boolean),
}).annotate({ identifier: "ProjectV2.ListInput" })
export interface ListInput extends Schema.Schema.Type<typeof ListInput> {}

const Created = ephemeral({ type: "project_v2.created", schema: Info.fields })
const Updated = ephemeral({ type: "project_v2.updated", schema: Info.fields })
const Archived = ephemeral({ type: "project_v2.archived", schema: Info.fields })
const Restored = ephemeral({ type: "project_v2.restored", schema: Info.fields })

export const Event = {
  Created,
  Updated,
  Archived,
  Restored,
  Definitions: inventory(Created, Updated, Archived, Restored),
}
