import { afterAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { CodeParser } from "@openbots/core/parser/code"

const parse = (relative: string) =>
  Effect.runPromise(CodeParser.parseFile({ filePath: path.join(import.meta.dirname, "fixtures", relative) }))

const find = (file: CodeParser.ParsedFile, qualifiedName: string) =>
  file.symbols.find((symbol) => symbol.qualifiedName === qualifiedName)

const outline = (file: CodeParser.ParsedFile) =>
  file.symbols.map((symbol) => [symbol.qualifiedName, symbol.kind, symbol.line] as const)

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
})

describe("common symbol model", () => {
  test("every symbol carries identity, coordinates, and import relationships", async () => {
    const files = await Promise.all([
      parse("java/Sample.java"),
      parse("javascript/sample.jsx"),
      parse("typescript/sample.ts"),
      parse("python/sample.py"),
      parse("go/sample.go"),
      parse("sql/schema.sql"),
    ])
    const ids = new Set<string>()
    for (const file of files) {
      expect(file.symbols.length).toBeGreaterThan(0)
      for (const symbol of file.symbols) {
        expect(symbol.id.startsWith(`${file.language}:${file.filePath}#`)).toBe(true)
        expect(symbol.filePath).toBe(file.filePath)
        expect(symbol.language).toBe(file.language)
        expect(symbol.endLine).toBeGreaterThanOrEqual(symbol.line)
        expect(Array.isArray(symbol.imports)).toBe(true)
        expect(["default", "named", "none"]).toContain(symbol.exported)
        expect(["package", "private", "protected", "public"]).toContain(symbol.visibility)
        ids.add(symbol.id)
        if (symbol.parentID !== undefined) expect(file.symbols.some((item) => item.id === symbol.parentID)).toBe(true)
      }
    }
    expect(ids.size).toBe(files.reduce((total, file) => total + file.symbols.length, 0))
  })

  test("derives stable ids that survive unrelated edits", async () => {
    const content = await Bun.file(path.join(import.meta.dirname, "fixtures", "python", "sample.py")).text()
    const first = await Effect.runPromise(CodeParser.parseFile({ filePath: "sample.py", content }))
    const shifted = await Effect.runPromise(
      CodeParser.parseFile({ filePath: "sample.py", content: `# header\n\n${content}` }),
    )
    expect(shifted.symbols.map((symbol) => symbol.id)).toEqual(first.symbols.map((symbol) => symbol.id))
    expect(shifted.symbols[0]?.line).toBe((first.symbols[0]?.line ?? 0) + 2)
  })

  test("disambiguates duplicate qualified names deterministically", async () => {
    const content = ["class Box {", "  void set(int value) {}", "  void set(String value) {}", "}"].join("\n")
    const file = await Effect.runPromise(CodeParser.parseFile({ filePath: "Box.java", content }))
    const ids = file.symbols.filter((symbol) => symbol.name === "set").map((symbol) => symbol.id)
    expect(ids).toEqual(["java:Box.java#Box.set", "java:Box.java#Box.set@2"])
  })
})

describe("Java extraction", () => {
  test("extracts classes, interfaces, enums, records, members, and annotations", async () => {
    const file = await parse("java/Sample.java")
    expect(file.hasErrors).toBe(false)
    expect(outline(file)).toEqual([
      ["Sample", "class", 5],
      ["Sample.items", "field", 7],
      ["Sample.count", "field", 8],
      ["Sample.Sample", "constructor", 10],
      ["Sample.toString", "method", 14],
      ["Marker", "interface", 20],
      ["Marker.mark", "method", 21],
      ["Color", "enum", 24],
      ["Color.RED", "constant", 25],
      ["Color.GREEN", "constant", 26],
      ["Point", "record", 29],
    ])
    expect(find(file, "Sample")).toMatchObject({
      visibility: "public",
      decorators: ["@Deprecated"],
      line: 5,
      column: 1,
      endLine: 18,
      endColumn: 2,
    })
    expect(find(file, "Sample.items")).toMatchObject({ visibility: "private", column: 3, exported: "none" })
    expect(find(file, "Sample.toString")?.decorators).toEqual(["@Override"])
    expect(find(file, "Sample")?.framework).toBeUndefined()
    expect(file.imports).toEqual([
      { specifier: "java.util.List", kind: "import", names: ["List"], line: 3, column: 1 },
    ])
  })
})

describe("JavaScript and TypeScript extraction", () => {
  test("extracts functions, components, constants, imports, and handlers", async () => {
    const file = await parse("javascript/sample.jsx")
    expect(outline(file)).toEqual([
      ["format", "function", 4],
      ["Card", "component", 8],
      ["MAX_ITEMS", "constant", 13],
      ["handleSave", "function", 15],
    ])
    expect(file.imports).toEqual([
      { specifier: "react", kind: "import", names: ["useEffect"], line: 1, column: 1 },
      { specifier: "./helper", kind: "import", names: ["helper"], line: 2, column: 1 },
    ])
    expect(find(file, "format")?.imports).toEqual(["./helper"])
    expect(find(file, "Card")?.imports).toEqual(["react"])
  })

  test("extracts TypeScript interfaces, aliases, classes, and members", async () => {
    const file = await parse("typescript/sample.ts")
    expect(file.hasErrors).toBe(false)
    expect(outline(file)).toEqual([
      ["Store", "interface", 3],
      ["Store.get", "method", 4],
      ["Kind", "type", 7],
      ["MemoryStore", "class", 9],
      ["MemoryStore.get", "method", 12],
    ])
    expect(find(file, "Store")).toMatchObject({ exported: "named", line: 3, column: 8, endLine: 5 })
    expect(find(file, "Store.get")).toMatchObject({ line: 4, column: 3, visibility: "public" })
    expect(find(file, "MemoryStore")?.imports).toEqual(["./user"])
  })
})

describe("Python extraction", () => {
  test("extracts classes, methods, decorators, and both import forms", async () => {
    const file = await parse("python/sample.py")
    expect(file.hasErrors).toBe(false)
    expect(outline(file)).toEqual([
      ["Greeter", "class", 4],
      ["Greeter.greet", "method", 6],
      ["main", "function", 9],
    ])
    expect(find(file, "Greeter")).toMatchObject({
      decorators: ["@dataclass"],
      line: 4,
      column: 1,
      endLine: 7,
      endColumn: 31,
    })
    expect(find(file, "Greeter")?.signature).toContain("class Greeter")
    expect(find(file, "main")?.decorators).toEqual(["@cache"])
    expect(find(file, "main")?.signature).toContain("def main")
    expect(file.imports).toEqual([
      { specifier: "os", kind: "import", names: ["os"], line: 1, column: 1 },
      { specifier: "typing", kind: "import", names: ["List"], line: 2, column: 1 },
    ])
  })
})

describe("Go extraction", () => {
  test("extracts packages, structs, interfaces, functions, methods, and imports", async () => {
    const file = await parse("go/sample.go")
    expect(file.hasErrors).toBe(false)
    expect(outline(file)).toEqual([
      ["sample", "package", 1],
      ["Greeter", "struct", 8],
      ["Reader", "interface", 12],
      ["Greeter.Greet", "method", 16],
      ["main", "function", 20],
    ])
    expect(find(file, "sample")).toMatchObject({ kind: "package", column: 1, endLine: 1 })
    expect(find(file, "Greeter")).toMatchObject({ exported: "named", visibility: "public", column: 6 })
    expect(find(file, "Reader")).toMatchObject({ kind: "interface", exported: "named" })
    expect(find(file, "Greeter.Greet")).toMatchObject({ exported: "named", parentID: find(file, "Greeter")?.id })
    expect(find(file, "main")).toMatchObject({ exported: "none", visibility: "package" })
    expect(file.imports).toEqual([
      { specifier: "fmt", kind: "import", names: ["fmt"], line: 4, column: 3 },
      { specifier: "strings", kind: "import", names: ["strings"], line: 5, column: 3 },
    ])
    expect(find(file, "Greeter.Greet")?.imports).toEqual(["strings"])
  })
})

describe("SQL extraction", () => {
  test("extracts tables, views, functions, and standalone queries", async () => {
    const file = await parse("sql/schema.sql")
    expect(file.hasErrors).toBe(false)
    expect(outline(file)).toEqual([
      ["users", "table", 1],
      ["active_users", "view", 6],
      ["count_users", "function", 8],
      ["query", "query", 10],
    ])
    expect(find(file, "users")).toMatchObject({ kind: "table", line: 1, column: 1, endLine: 4, endColumn: 2 })
    expect(find(file, "query")?.signature).toContain("SELECT")
    expect(file.imports).toEqual([])
    expect(file.unsupported).toEqual([])
  })

  test("reports dialect constructs the bundled grammar cannot represent", async () => {
    const file = await Effect.runPromise(
      CodeParser.parseFile({
        filePath: "dialects.sql",
        content: ["CREATE PROCEDURE touch() BEGIN SELECT 1; END;", "DELIMITER //"].join("\n"),
      }),
    )
    expect(file.hasErrors).toBe(true)
    expect(file.unsupported.some((message) => message.includes("CREATE PROCEDURE"))).toBe(true)
    expect(file.unsupported.some((message) => message.includes("DELIMITER"))).toBe(true)
    expect(file.diagnostics.length).toBeGreaterThan(0)
  })
})
