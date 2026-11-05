import { afterAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { CodeParser } from "@openbots/core/parser/code"

const parse = (relative: string) =>
  Effect.runPromise(CodeParser.parseFile({ filePath: path.join(import.meta.dirname, "fixtures", relative) }))

const find = (file: CodeParser.ParsedFile, qualifiedName: string) =>
  file.symbols.find((symbol) => symbol.qualifiedName === qualifiedName)

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
})

describe("React extraction", () => {
  test("extracts a typed arrow component with its props and hooks", async () => {
    const file = await parse("react/UserCard.tsx")
    expect(file.hasErrors).toBe(false)
    expect(find(file, "UserCard")).toMatchObject({
      language: "tsx",
      kind: "component",
      exported: "named",
      visibility: "public",
      line: 7,
      column: 8,
      endLine: 11,
      endColumn: 2,
      framework: {
        framework: "react",
        role: "component",
        component: "arrow",
        props: ["UserCardProps"],
        hooks: ["useState"],
        elements: ["div"],
      },
    })
    expect(find(file, "UserCard")?.signature).toContain("UserCardProps")
    expect(find(file, "UserCard")?.imports).toEqual(["react"])
    expect(find(file, "UserCardProps")).toMatchObject({
      kind: "interface",
      exported: "none",
      line: 3,
      column: 1,
      endLine: 5,
      endColumn: 2,
      framework: { framework: "react", role: "props" },
    })
    expect(find(file, "UserCardProps.name")).toMatchObject({ kind: "field", line: 4, column: 3 })
  })

  test("extracts default exports, router routes, context, and event handlers", async () => {
    const file = await parse("react/App.tsx")
    expect(file.hasErrors).toBe(false)
    expect(find(file, "ThemeContext")).toMatchObject({
      kind: "constant",
      line: 4,
      framework: { framework: "react", role: "context" },
    })
    expect(find(file, "ThemeProvider")).toMatchObject({
      kind: "component",
      line: 6,
      column: 8,
      framework: { role: "component", component: "arrow", provider: true },
    })
    expect(find(file, "App")).toMatchObject({ kind: "component", exported: "default", line: 10, column: 16 })
    expect(find(file, "App")?.framework).toMatchObject({
      component: "function",
      hooks: ["useContext"],
      routes: ["/about", "/home"],
      routerHooks: ["useNavigate"],
      consumer: true,
    })
    expect(find(file, "App.handleClick")).toMatchObject({
      kind: "function",
      line: 13,
      column: 3,
      framework: { framework: "react", role: "handler" },
    })
    expect(find(file, "Home")).toMatchObject({ kind: "component", line: 22, column: 1, exported: "none" })
    expect(find(file, "About")?.framework).toMatchObject({ hooks: ["useState"] })
  })

  test("extracts class components and their methods", async () => {
    const file = await parse("react/Legacy.tsx")
    const component = find(file, "Legacy")
    expect(component).toMatchObject({
      kind: "component",
      exported: "named",
      line: 3,
      column: 8,
      endLine: 7,
      endColumn: 2,
      framework: { role: "component", component: "class", elements: ["span"] },
    })
    expect(find(file, "Legacy.render")).toMatchObject({
      kind: "method",
      line: 4,
      column: 3,
      parentID: component?.id,
    })
  })

  test("extracts custom hooks, hook aliases, and nested components", async () => {
    const file = await parse("react/Hooks.tsx")
    expect(file.hasErrors).toBe(false)
    expect(find(file, "useCounter")).toMatchObject({
      kind: "hook",
      line: 3,
      column: 8,
      framework: { framework: "react", role: "custom-hook", hooks: ["useState"] },
    })
    const parent = find(file, "Parent")
    expect(parent).toMatchObject({ kind: "component", line: 8, column: 8 })
    expect(parent?.framework).toMatchObject({ elements: ["Nested", "div", "span"] })
    expect(find(file, "Parent.Nested")).toMatchObject({
      kind: "component",
      line: 10,
      column: 3,
      parentID: parent?.id,
    })
  })

  test("keeps a best-effort outline for malformed JSX and reports diagnostics", async () => {
    const file = await parse("react/Malformed.tsx")
    expect(file.hasErrors).toBe(true)
    expect(file.diagnostics.length).toBeGreaterThan(0)
    expect(file.diagnostics[0]?.code).toBe("syntax-error")
    expect(file.diagnostics[0]?.line).toBe(2)
    expect(find(file, "Broken")).toMatchObject({ kind: "component", line: 1, column: 8 })
  })

  test("does not treat every function that returns a value as a component", async () => {
    const file = await parse("javascript/sample.jsx")
    expect(find(file, "format")).toMatchObject({ kind: "function", line: 4, column: 8 })
    expect(find(file, "format")?.framework).toBeUndefined()
    expect(find(file, "Card")).toMatchObject({ kind: "component", line: 8, column: 8 })
    expect(find(file, "Card")?.framework).toMatchObject({ component: "arrow", hooks: ["useEffect"] })
    expect(find(file, "MAX_ITEMS")).toMatchObject({ kind: "constant", line: 13, column: 8 })
    expect(find(file, "handleSave")).toMatchObject({
      kind: "function",
      line: 15,
      column: 1,
      framework: { role: "handler" },
    })
  })
})
