import { describe, expect } from "bun:test"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Config } from "@openbots/core/config"
import { Document, Info } from "@openbots/schema/config"
import { Effect, Layer, Stream } from "effect"
import { SkillPlugin } from "@openbots/core/plugin/skill"
import { Skill } from "@openbots/core/skill"
import { testEffect } from "../lib/effect"
import { host } from "./host"

const it = testEffect(AppNodeBuilder.build(Skill.node))
const config = Layer.succeed(
  Config.Service,
  Config.Service.of({
    entries: () => Effect.succeed([new Document({ type: "document", info: new Info({ plugins: [] }) })]),
    changes: () => Stream.never,
  }),
)

describe("release-notes-generator built-in skill", () => {
  it.effect("registers the global skill with release evidence guidance", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      yield* SkillPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skill.transform,
            reload: skill.reload,
          },
        }),
      ).pipe(Effect.provide(config))
      const entry = (yield* skill.list()).find((item) => item.id === "release-notes-generator")

      expect(entry).toMatchObject({
        id: "release-notes-generator",
        name: "Release Notes Generator",
        origin: "builtin",
        editable: false,
        path: "/builtin/release-notes-generator.md",
      })
      expect(entry?.description).toContain("release-readiness")
      expect(entry?.content).toContain("JIRA")
      expect(entry?.content).toContain("Bitbucket")
      expect(entry?.content).toContain("Root-cause analysis")
      expect(entry?.content).toContain("Release-readiness gate")
    }),
  )
})
