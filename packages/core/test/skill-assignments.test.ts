import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { AbsolutePath } from "@openbots/core/schema"
import { Skill } from "@openbots/core/skill"
import { visible } from "@openbots/core/skill/instructions"

const id = (value: string) => Schema.decodeUnknownSync(Skill.ID)(value)

const java = Skill.Info.make({
  id: id("java"),
  name: Skill.Name.make("Java"),
  description: "Java development",
  path: AbsolutePath.make("/skills/java/SKILL.md"),
  content: "# Java",
})

const spring = Skill.Info.make({
  id: id("spring"),
  name: Skill.Name.make("Spring Boot"),
  description: "Spring Boot services",
  path: AbsolutePath.make("/skills/spring/SKILL.md"),
  content: "# Spring Boot",
})

const database = Skill.Info.make({
  id: id("database"),
  name: Skill.Name.make("Database"),
  description: "Database optimization",
  path: AbsolutePath.make("/skills/database/SKILL.md"),
  content: "# Database",
})

const skills = [java, spring, database]
const ids = (items: ReadonlyArray<Skill.Info>) => items.map((skill) => String(skill.id))

describe("project skill assignments", () => {
  test("an unconfigured project keeps every location skill", () => {
    expect(ids(visible(skills))).toEqual(["java", "spring", "database"])
  })

  test("only enabled assignments are available", () => {
    expect(
      ids(
        visible(skills, [
          { id: id("java"), enabled: true },
          { id: id("spring"), enabled: false },
          { id: id("database"), enabled: true },
        ]),
      ),
    ).toEqual(["java", "database"])
  })

  test("an explicit empty assignment list makes no skill available", () => {
    // A project that removed everything must not fall back to the location's skills.
    expect(visible(skills, [])).toEqual([])
  })

  test("disabled admissions need no uninstall and are reversible", () => {
    const disabled = visible(skills, [{ id: id("java"), enabled: false }])
    const enabled = visible(skills, [{ id: id("java"), enabled: true }])

    expect(disabled).toEqual([])
    expect(ids(enabled)).toEqual(["java"])
  })
})
