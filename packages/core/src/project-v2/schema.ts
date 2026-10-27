export * as ProjectV2Schema from "./schema.js"

import { Schema } from "effect"
import { ProjectV2 } from "@openbots/schema/project-v2"

export const ID = ProjectV2.ID
export type ID = typeof ID.Type

export const Name = ProjectV2.Name
export type Name = typeof Name.Type

export const Preferences = ProjectV2.Preferences
export type Preferences = typeof Preferences.Type

export const Time = ProjectV2.Time
export type Time = typeof Time.Type

export const Info = ProjectV2.Info
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const CreateInput = ProjectV2.CreateInput
export type CreateInput = typeof CreateInput.Type

export const UpdateInput = ProjectV2.UpdateInput
export type UpdateInput = typeof UpdateInput.Type

export const ListInput = ProjectV2.ListInput
export type ListInput = typeof ListInput.Type

export const Event = ProjectV2.Event
