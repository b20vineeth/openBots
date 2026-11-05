import { afterAll, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { Effect } from "effect"
import { CodeParser } from "@openbots/core/parser/code"
import { tmpdir } from "./fixture/tmpdir"

const java = [
  "import java.util.List;",
  "",
  "public class Sample {",
  "  private final List<String> items = List.of();",
  "",
  "  public Sample() {}",
  "",
  "  public void run() {",
  "    System.out.println(items);",
  "  }",
  "}",
].join("\n")

const javascript = [
  'import { readFile } from "node:fs/promises"',
  "",
  "export function load(path) {",
  '  return readFile(path, "utf8")',
  "}",
  "",
  'export const App = () => <div className="app">{load("x")}</div>',
].join("\n")

const typescript = [
  'import type { User } from "./user"',
  "",
  "export interface Store {",
  "  get(id: string): User | undefined",
  "}",
  "",
  'export type Kind = "a" | "b"',
  "",
  "export class MemoryStore implements Store {",
  "  get(id: string) {",
  "    return undefined",
  "  }",
  "}",
].join("\n")

const tsx = [
  'import { useState } from "react"',
  "",
  "export interface Props {",
  "  label: string",
  "}",
  "",
  "export const Button = (props: Props) => <button>{props.label}</button>",
].join("\n")

const python = [
  "import os.path",
  "from typing import List",
  "",
  "class Greeter:",
  "    def greet(self, name):",
  '        return "hello " + name',
  "",
  "def main():",
  '    print(Greeter().greet("world"))',
].join("\n")

const go = [
  "package main",
  "",
  "import (",
  '  "fmt"',
  '  "strings"',
  ")",
  "",
  "type Greeter struct {",
  "  Name string",
  "}",
  "",
  "func (g Greeter) Greet() string {",
  "  return strings.ToUpper(g.Name) + fmt.Sprint()",
  "}",
  "",
  "func main() {",
  "}",
].join("\n")

const sql = [
  "CREATE TABLE users (",
  "  id INT PRIMARY KEY,",
  "  name TEXT NOT NULL",
  ");",
  "",
  "CREATE VIEW active_users AS SELECT * FROM users;",
].join("\n")

const parse = (input: CodeParser.ParseInput) => Effect.runPromise(CodeParser.parseFile(input))
const failure = (input: CodeParser.ParseInput) => Effect.runPromise(Effect.flip(CodeParser.parseFile(input)))
const outline = (file: CodeParser.ParsedFile) =>
  file.symbols.map((symbol) => [symbol.name, symbol.kind, symbol.line] as const)

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
})

describe("CodeParser", () => {
  test("parses Java classes, constructors, methods, and imports", async () => {
    const result = await parse({ filePath: "Sample.java", content: java })
    expect(result.language).toBe("java")
    expect(result.rootNodeType).toBe("program")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([
      { specifier: "java.util.List", kind: "import", names: ["List"], line: 1, column: 1 },
    ])
    expect(outline(result)).toEqual([
      ["Sample", "class", 3],
      ["items", "field", 4],
      ["Sample", "constructor", 6],
      ["run", "method", 8],
    ])
  })

  test("parses JavaScript including JSX", async () => {
    const result = await parse({ filePath: "sample.jsx", content: javascript })
    expect(result.language).toBe("javascript")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([
      { specifier: "node:fs/promises", kind: "import", names: ["readFile"], line: 1, column: 1 },
    ])
    expect(outline(result)).toEqual([
      ["load", "function", 3],
      ["App", "component", 7],
    ])
  })

  test("parses TypeScript interfaces, aliases, and members", async () => {
    const result = await parse({ filePath: "sample.ts", content: typescript })
    expect(result.language).toBe("typescript")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([{ specifier: "./user", kind: "import", names: ["User"], line: 1, column: 1 }])
    expect(outline(result)).toEqual([
      ["Store", "interface", 3],
      ["get", "method", 4],
      ["Kind", "type", 7],
      ["MemoryStore", "class", 9],
      ["get", "method", 10],
    ])
  })

  test("parses TSX components and JSX children", async () => {
    const result = await parse({ filePath: "Button.tsx", content: tsx })
    expect(result.language).toBe("tsx")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([{ specifier: "react", kind: "import", names: ["useState"], line: 1, column: 1 }])
    expect(outline(result)).toEqual([
      ["Props", "interface", 3],
      ["label", "field", 4],
      ["Button", "component", 7],
    ])
  })

  test("parses Python classes, functions, and both import forms", async () => {
    const result = await parse({ filePath: "greeter.py", content: python })
    expect(result.language).toBe("python")
    expect(result.rootNodeType).toBe("module")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([
      { specifier: "os.path", kind: "import", names: ["os"], line: 1, column: 1 },
      { specifier: "typing", kind: "import", names: ["List"], line: 2, column: 1 },
    ])
    expect(outline(result)).toEqual([
      ["Greeter", "class", 4],
      ["greet", "method", 5],
      ["main", "function", 8],
    ])
  })

  test("parses Go types, methods, functions, and grouped imports", async () => {
    const result = await parse({ filePath: "main.go", content: go })
    expect(result.language).toBe("go")
    expect(result.rootNodeType).toBe("source_file")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([
      { specifier: "fmt", kind: "import", names: ["fmt"], line: 4, column: 3 },
      { specifier: "strings", kind: "import", names: ["strings"], line: 5, column: 3 },
    ])
    expect(outline(result)).toEqual([
      ["main", "package", 1],
      ["Greeter", "struct", 8],
      ["Greet", "method", 12],
      ["main", "function", 16],
    ])
  })

  test("parses SQL tables and views", async () => {
    const result = await parse({ filePath: "schema.sql", content: sql })
    expect(result.language).toBe("sql")
    expect(result.hasErrors).toBe(false)
    expect(result.imports).toEqual([])
    expect(outline(result)).toEqual([
      ["users", "table", 1],
      ["active_users", "view", 6],
    ])
  })

  test("reports diagnostics instead of throwing on malformed input", async () => {
    const result = await parse({ filePath: "broken.js", content: "export function broken( {\n" })
    expect(result.hasErrors).toBe(true)
    expect(result.diagnostics.length).toBeGreaterThan(0)
    expect(
      result.diagnostics.every((item) => item.code === "syntax-error" || item.code === "missing-node"),
    ).toBe(true)
    expect(result.diagnostics[0]?.line).toBe(1)
  })

  test("rejects unsupported extensions with a typed failure", async () => {
    const error = await failure({ filePath: "notes.md", content: "# notes" })
    expect(error.message).toContain("Cannot detect a supported language for notes.md")
    expect(CodeParser.detectLanguage("notes.md")).toBeUndefined()
  })

  test("detects every supported extension and the JSX/TSX variants", () => {
    expect(CodeParser.detectLanguage("A.java")).toBe("java")
    expect(CodeParser.detectLanguage("a.mjs")).toBe("javascript")
    expect(CodeParser.detectLanguage("a.jsx")).toBe("javascript")
    expect(CodeParser.detectLanguage("a.mts")).toBe("typescript")
    expect(CodeParser.detectLanguage("a.ts")).toBe("typescript")
    expect(CodeParser.detectLanguage("a.tsx")).toBe("tsx")
    expect(CodeParser.detectLanguage("a.py")).toBe("python")
    expect(CodeParser.detectLanguage("a.go")).toBe("go")
    expect(CodeParser.detectLanguage("a.sql")).toBe("sql")
    expect(CodeParser.detectLanguage("A.JAVA")).toBe("java")
  })

  test("parses empty files without symbols or errors", async () => {
    const roots = {
      "empty.go": "source_file",
      "empty.java": "program",
      "empty.js": "program",
      "empty.py": "module",
      "empty.sql": "program",
      "empty.ts": "program",
      "empty.tsx": "program",
    }
    for (const [filePath, rootNodeType] of Object.entries(roots)) {
      const result = await parse({ filePath, content: "" })
      expect(result.rootNodeType).toBe(rootNodeType)
      expect(result.hasErrors).toBe(false)
      expect(result.symbols).toEqual([])
      expect(result.imports).toEqual([])
      expect(result.diagnostics).toEqual([])
    }
  })

  test("keeps one-based positions for unicode source", async () => {
    const result = await parse({
      filePath: "unicode.py",
      content: ['def greet():', '    return "你好 🌍 café"'].join("\n"),
    })
    expect(result.hasErrors).toBe(false)
    expect(result.symbols).toHaveLength(1)
    const symbol = result.symbols[0]
    expect(symbol?.name).toBe("greet")
    expect(symbol?.line).toBe(1)
    expect(symbol?.column).toBe(1)
    expect(symbol?.endLine).toBe(2)
    expect(symbol?.endColumn).toBeGreaterThan(1)
  })

  test("rejects files over the byte limit", async () => {
    const error = await failure({ filePath: "large.js", content: "a".repeat(1_000_001) })
    expect(error.message).toContain("exceeds the 1000000 byte limit")
    const custom = await failure({ filePath: "small.js", content: "const x = 1", maxFileSize: 4 })
    expect(custom.message).toContain("exceeds the 4 byte limit")
  })

  test("reads from disk when content is omitted", async () => {
    await using directory = await tmpdir("parser-")
    const filePath = path.join(directory.path, "sample.py")
    await Bun.write(filePath, "def run():\n    pass\n")
    const result = await parse({ filePath })
    expect(result.language).toBe("python")
    expect(outline(result)).toEqual([["run", "function", 1]])
  })

  test("parses the same file concurrently without shared parser state", async () => {
    const samples: CodeParser.ParseInput[] = [
      { filePath: "Sample.java", content: java },
      { filePath: "sample.jsx", content: javascript },
      { filePath: "sample.ts", content: typescript },
      { filePath: "Button.tsx", content: tsx },
      { filePath: "greeter.py", content: python },
      { filePath: "main.go", content: go },
      { filePath: "schema.sql", content: sql },
    ]
    const expected = await Promise.all(samples.map(parse))
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: 21 }, (_, index) => CodeParser.parseFile(samples[index % samples.length]!)),
        { concurrency: "unbounded" },
      ),
    )
    expect(results).toHaveLength(21)
    results.forEach((result, index) => {
      expect(result).toEqual(expected[index % samples.length]!)
    })
  })

  test("loads every bundled grammar offline", async () => {
    for (const language of CodeParser.supportedLanguages) {
      const grammar = await Effect.runPromise(CodeParser.loadGrammar(language))
      expect(grammar.abiVersion).toBeGreaterThan(0)
    }
  })

  test("keeps bundled grammar checksums aligned with the manifest", async () => {
    type Entry = { file: string; bytes: number; sha256: string }
    const manifestPath = path.join(import.meta.dirname, "../src/parser/grammars/manifest.json")
    // SAFETY: manifest.json is a checked-in build input with this exact shape, created by script/fetch-grammars.ts.
    const manifest = (await Bun.file(manifestPath).json()) as { grammars: Entry[] }
    expect(manifest.grammars).toHaveLength(7)
    for (const grammar of manifest.grammars) {
      const bytes = await readFile(path.join(path.dirname(manifestPath), grammar.file))
      expect(bytes.byteLength).toBe(grammar.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(grammar.sha256)
    }
  })

  test("releases parsers and reinitializes after dispose", async () => {
    const first = await parse({ filePath: "greeter.py", content: python })
    await Effect.runPromise(CodeParser.dispose())
    const second = await parse({ filePath: "greeter.py", content: python })
    expect(second).toEqual(first)
    await Effect.runPromise(CodeParser.dispose())
    await Effect.runPromise(CodeParser.dispose())
    const third = await parse({ filePath: "greeter.py", content: python })
    expect(third).toEqual(first)
  })
})
