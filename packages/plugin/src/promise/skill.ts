import type { SkillApi } from "@openbots/client/promise/api"
import type { Skill } from "@openbots/schema/skill"
import type { Types } from "effect"
import type { Transform } from "./registration.js"

export interface SkillEditor {
  list(): readonly Types.DeepMutable<Skill.Info>[]
  get(id: string): Types.DeepMutable<Skill.Info> | undefined
  add(skill: Skill.Info): void
  update(id: string, update: (skill: Types.DeepMutable<Skill.Info>) => void): void
  remove(id: string): void
}

// The plugin surface lists and edits in-memory skills; file authoring stays an HTTP route.
export interface SkillDomain extends Pick<SkillApi, "list"> {
  readonly transform: Transform<SkillEditor>
  readonly reload: () => Promise<void>
}
