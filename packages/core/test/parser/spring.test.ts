import { afterAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { CodeParser } from "@openbots/core/parser/code"

const parse = (relative: string) =>
  Effect.runPromise(CodeParser.parseFile({ filePath: path.join(import.meta.dirname, "fixtures", relative) }))

const find = (file: CodeParser.ParsedFile, qualifiedName: string) =>
  file.symbols.find((symbol) => symbol.qualifiedName === qualifiedName)

const endpointsOf = (file: CodeParser.ParsedFile, qualifiedName: string) => {
  const framework = find(file, qualifiedName)?.framework
  return framework?.framework === "spring-boot" ? framework.endpoints : undefined
}

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
})

describe("Spring Boot extraction", () => {
  test("extracts a REST controller with class-level mappings and injection", async () => {
    const file = await parse("spring/UserController.java")
    expect(file.hasErrors).toBe(false)
    expect(find(file, "UserController")).toMatchObject({
      kind: "class",
      visibility: "public",
      line: 10,
      column: 1,
      endLine: 42,
      endColumn: 2,
      decorators: ["@RestController", "@RequestMapping"],
      framework: {
        framework: "spring-boot",
        role: "rest-controller",
        mappings: ["/api/users"],
        mappingsResolved: true,
        injected: ["UserService"],
      },
    })
    expect(find(file, "UserController.service")).toMatchObject({
      kind: "field",
      visibility: "private",
      line: 13,
      column: 3,
    })
    expect(find(file, "UserController.UserController")).toMatchObject({
      kind: "constructor",
      visibility: "public",
      line: 15,
    })
  })

  test("combines class-level and method-level routes", async () => {
    const file = await parse("spring/UserController.java")
    const handler = find(file, "UserController.get")
    expect(handler).toMatchObject({ kind: "method", line: 19, column: 3, decorators: ["@GetMapping"] })
    expect(handler?.framework).toEqual({
      framework: "spring-boot",
      role: "handler",
      endpoints: [{ annotation: "GetMapping", httpMethod: "GET", path: "/api/users/{id}", resolved: true }],
    })
  })

  test("extracts multiple HTTP methods from one @RequestMapping", async () => {
    const file = await parse("spring/UserController.java")
    expect(endpointsOf(file, "UserController.search")).toEqual([
      { annotation: "RequestMapping", httpMethod: "GET", path: "/api/users/search", resolved: true },
      { annotation: "RequestMapping", httpMethod: "POST", path: "/api/users/search", resolved: true },
    ])
  })

  test("supports annotation aliases and resolves method-level routes", async () => {
    const file = await parse("spring/UserController.java")
    expect(endpointsOf(file, "UserController.alias")).toEqual([
      { annotation: "GetMapping", httpMethod: "GET", path: "/api/users/alias", resolved: true },
    ])
  })

  test("does not invent routes for unresolved constants", async () => {
    const file = await parse("spring/UserController.java")
    const handler = find(file, "UserController.unresolved")
    expect(handler?.framework?.role).toBe("handler")
    expect(endpointsOf(file, "UserController.unresolved")).toEqual([
      { annotation: "GetMapping", httpMethod: "GET", path: undefined, resolved: false },
    ])
    expect(endpointsOf(file, "UserController.unresolved")?.[0]?.path).toBeUndefined()
  })

  test("marks transactional handler methods", async () => {
    const file = await parse("spring/UserController.java")
    expect(find(file, "UserController.create")).toMatchObject({
      line: 34,
      decorators: ["@Transactional", "@PostMapping"],
      framework: {
        framework: "spring-boot",
        role: "handler",
        transactional: true,
        endpoints: [{ annotation: "PostMapping", httpMethod: "POST", path: "/api/users/create", resolved: true }],
      },
    })
  })

  test("detects services, repositories, and their transactional methods", async () => {
    const service = await parse("spring/UserService.java")
    expect(find(service, "UserService")).toMatchObject({
      kind: "class",
      decorators: ["@Service"],
      framework: { framework: "spring-boot", role: "service" },
    })
    expect(find(service, "UserService.save")).toMatchObject({
      kind: "method",
      line: 8,
      framework: { framework: "spring-boot", role: "handler", transactional: true },
    })

    const repository = await parse("spring/UserRepository.java")
    expect(find(repository, "UserRepository")).toMatchObject({
      kind: "interface",
      decorators: ["@Repository"],
      framework: { framework: "spring-boot", role: "repository" },
    })
    expect(find(repository, "UserRepository.find")).toMatchObject({ kind: "method", line: 5, column: 3 })
  })
})
