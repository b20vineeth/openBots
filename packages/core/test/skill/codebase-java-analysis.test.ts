import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { BuiltinAgent } from "@openbots/core/builtin-agent"
import { CodeParser } from "@openbots/core/parser/code"
import { SkillSeed } from "@openbots/core/skill/seed"

const folder = "codebase-java-analysis"
const roots: string[] = []

async function install() {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-java-skill-"))
  roots.push(root)
  await SkillSeed.ensure({ root, discovered: [] })
  return {
    root,
    skill: () => readFile(path.join(root, folder, "SKILL.md"), "utf8"),
    reference: (name: string) => readFile(path.join(root, folder, "references", name), "utf8"),
  }
}

const parse = (relative: string) =>
  Effect.runPromise(
    CodeParser.parseFile({ filePath: path.join(import.meta.dirname, "..", "parser", "fixtures", relative) }),
  )

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

describe("Codebase & Java Analysis skill", () => {
  test("installs as a built-in skill with its playbooks", async () => {
    const installed = await install()

    expect(await installed.skill()).toContain("# Codebase & Java Analysis")
    expect(await installed.skill()).toContain("name: Codebase & Java Analysis")
    expect(await installed.reference("analysis-result-schema.md")).toContain("confirmed")
    expect(await installed.reference("spring-java-playbook.md")).toContain("@Transactional")
    expect(await installed.reference("technology-support.md")).toContain("Lombok")
  })

  test("is offered to the specialists that analyze or change code", () => {
    const eligible = ["coding", "testing", "code-review", "debugging", "security", "database", "business-analyst"]

    for (const id of eligible) {
      const definition = BuiltinAgent.get(id)
      expect(definition?.skills, `${id} should offer the Java analysis skill`).toContain(folder)
    }
    // The repository inventory is a real tool in the code namespace, so the agents that use the
    // skill must also be able to call it.
    expect(BuiltinAgent.get("coding")?.tools).toContain("code_repository_overview")
    expect(BuiltinAgent.get("debugging")?.tools).toContain("code_get_symbol_context")
  })

  test("documents a request trace the production parser can actually resolve", async () => {
    const controller = await parse("spring/UserController.java")
    const service = await parse("spring/UserService.java")
    const repository = await parse("spring/UserRepository.java")

    const handler = controller.symbols.find((symbol) => symbol.qualifiedName === "UserController")
    const framework = handler?.framework
    expect(framework?.framework).toBe("spring-boot")
    if (framework?.framework !== "spring-boot") throw new Error("expected Spring metadata")
    expect(framework.role).toBe("rest-controller")
    expect(framework.mappings).toEqual(["/api/users"])
    // Constructor injection is the link a request trace follows from controller to service.
    expect(framework.injected).toEqual(["UserService"])
    // Routes belong to the handler methods, not the controller class.
    const endpoints = controller.symbols.flatMap((symbol) =>
      symbol.framework?.framework === "spring-boot" ? (symbol.framework.endpoints ?? []) : [],
    )
    expect(endpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ httpMethod: "GET", path: "/api/users/{id}", resolved: true }),
        expect.objectContaining({ httpMethod: "POST", path: "/api/users/create", resolved: true }),
      ]),
    )

    expect(service.symbols.find((symbol) => symbol.name === "UserService")?.framework).toMatchObject({
      role: "service",
    })
    expect(repository.symbols.find((symbol) => symbol.name === "UserRepository")?.framework).toMatchObject({
      role: "repository",
    })
    expect(repository.symbols.some((symbol) => symbol.name === "find" && symbol.kind === "method")).toBe(true)
  })
})
