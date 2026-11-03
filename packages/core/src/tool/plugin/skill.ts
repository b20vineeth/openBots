export * as SkillTool from "./skill.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import { ToolFailure } from "@openbots/ai"
import { Effect, Schema } from "effect"
import { FSUtil } from "@openbots/util/fs-util"
import { Skill } from "../../skill.js"
import { Permission } from "../../permission.js"
import { ProjectV2 } from "../../project-v2.js"
import { SessionStore } from "../../session/store.js"

export const name = "skill"

export const Input = Schema.Struct({
  id: Skill.ID.annotate({ description: "The ID of an available skill or a skill explicitly referenced by the user" }),
})

export const Output = Schema.Struct({
  name: Skill.Name,
  directory: Schema.String,
  output: Schema.String,
})
export const description = [
  "Load a specialized skill's instructions and resources into the current conversation when the task at hand matches its description.",
  "",
  "The skill ID must match an available skill or a skill explicitly referenced by the user.",
].join("\n")

export const toModelOutput = Skill.toModelOutput

const unableToLoad = (name: string, error?: unknown) =>
  new ToolFailure({ message: `Unable to load skill ${name}`, error })

export const Plugin = {
  id: "openbots.tool.skill",
  effect: Effect.fn("SkillTool.Plugin")(function* (ctx: Context) {
    const fs = yield* FSUtil.Service
    const skills = yield* Skill.Service
    const permission = yield* Permission.Service
    const projects = yield* ProjectV2.Service
    const sessions = yield* SessionStore.Service
    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const skill = yield* skills.get(input.id)
              if (!skill) return yield* unableToLoad(input.id)
              // The tool must enforce the project's assignment too: guidance hides unassigned skills, but an
              // agent can still name one, and a disabled assignment must not load its instructions.
              const session = yield* sessions.get(context.sessionID)
              const assignments =
                session?.projectV2ID === undefined
                  ? undefined
                  : (yield* projects.get(session.projectV2ID).pipe(Effect.orElseSucceed(() => undefined)))
                      ?.preferences?.skills
              if (assignments !== undefined && !assignments.some((item) => item.id === input.id && item.enabled))
                return yield* unableToLoad(input.id)
              return yield* Effect.gen(function* () {
                yield* permission.assert({
                  action: name,
                  resources: [skill.id],
                  save: [skill.id],
                  sessionID: context.sessionID,
                  agent: context.agent,
                  source: { type: "tool", messageID: context.messageID, id: context.id },
                })
                return { name: skill.name, ...(yield* Skill.prepare(fs, skill)) }
              }).pipe(Effect.mapError((error) => unableToLoad(input.id, error)))
            }).pipe(
              Effect.map((output) => ({
                output,
                content: output.output,
                metadata: { name: output.name, directory: output.directory },
              })),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
