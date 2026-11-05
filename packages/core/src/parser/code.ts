export * as CodeParser from "./code.js"

import { Effect } from "effect"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Language, Node, Parser, Tree } from "web-tree-sitter"
import { parserGrammarWasm } from "#parser-grammar-wasm"
import { shellParserWasm } from "#shell-parser-wasm"

/** Languages that ship a bundled, checksum-verified grammar. */
export type LanguageName = "go" | "java" | "javascript" | "python" | "sql" | "tsx" | "typescript"

export type SymbolKind =
  | "annotation"
  | "class"
  | "constructor"
  | "enum"
  | "function"
  | "index"
  | "interface"
  | "method"
  | "namespace"
  | "record"
  | "schema"
  | "table"
  | "trigger"
  | "type"
  | "variable"
  | "view"

/**
 * A declaration found in a parsed file.
 *
 * `line`, `column`, `endLine`, and `endColumn` are user-visible and one-based.
 * Tree-sitter reports zero-based rows and columns, so the conversion happens
 * once while reading node positions instead of leaking through this type.
 */
export type CodeSymbol = {
  name: string
  kind: SymbolKind
  line: number
  column: number
  endLine: number
  endColumn: number
}

export type CodeImport = {
  specifier: string
  line: number
  column: number
}

export type ParseDiagnostic = {
  code: "missing-node" | "syntax-error"
  message: string
  line: number
  column: number
  endLine: number
  endColumn: number
}

export type ParsedFile = {
  filePath: string
  language: LanguageName
  hasErrors: boolean
  rootNodeType: string
  symbols: CodeSymbol[]
  imports: CodeImport[]
  diagnostics: ParseDiagnostic[]
}

export type ParseInput = {
  filePath: string
  /** Source text. When omitted the file is read from disk. */
  content?: string
  /** Overrides extension detection, for callers that already know the language. */
  language?: LanguageName
  maxFileSize?: number
  timeoutMilliseconds?: number
}

export const supportedLanguages = ["go", "java", "javascript", "python", "sql", "tsx", "typescript"] as const

const extensions: Record<string, LanguageName> = {
  ".cjs": "javascript",
  ".cts": "typescript",
  ".go": "go",
  ".java": "java",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".mts": "typescript",
  ".py": "python",
  ".pyi": "python",
  ".sql": "sql",
  ".ts": "typescript",
  ".tsx": "tsx",
}

const MAX_FILE_SIZE = 1_000_000
const PARSE_TIMEOUT_MILLISECONDS = 5_000
const MAX_PARSERS_PER_LANGUAGE = 4
const MAX_SYMBOLS = 2_000
const MAX_DIAGNOSTICS = 100

export function detectLanguage(filePath: string) {
  return extensions[path.extname(filePath).toLowerCase()]
}

export const initialize = Effect.fn("CodeParser.initialize")(function* () {
  yield* Effect.tryPromise({
    try: () => initializeRuntime(),
    catch: (cause) => new Error(`Tree-sitter runtime initialization failed: ${cause}`, { cause }),
  })
})

export const loadGrammar = Effect.fn("CodeParser.loadGrammar")(function* (language: LanguageName) {
  const source = parserGrammarWasm[language]
  if (source === "") return yield* Effect.fail(new Error(`Code parsing for ${language} is unavailable in this runtime`))
  yield* initialize()
  const loading = grammars.get(language) ?? loadGrammarAsset(language, source)
  return yield* Effect.tryPromise({
    try: () => loading,
    catch: (cause) => new Error(`Failed to load the ${language} grammar: ${cause}`, { cause }),
  })
})

/**
 * Parses one file into a structured outline.
 *
 * Parsing is synchronous inside the WASM runtime, so a file that exceeds the
 * byte limit is rejected up front. `timeoutMilliseconds` bounds the parse: the
 * progress callback cancels it once the deadline passes, and a cancelled parse
 * fails rather than returning a partial outline.
 */
export const parseFile = Effect.fn("CodeParser.parseFile")(function* (input: ParseInput) {
  const language = input.language ?? detectLanguage(input.filePath)
  if (language === undefined)
    return yield* Effect.fail(new Error(`Cannot detect a supported language for ${input.filePath}`))
  const source = parserGrammarWasm[language]
  if (source === "") return yield* Effect.fail(new Error(`Code parsing for ${language} is unavailable in this runtime`))
  const content = input.content ?? (yield* readSource(input.filePath))
  const limit = input.maxFileSize ?? MAX_FILE_SIZE
  const size = Buffer.byteLength(content)
  if (size > limit)
    return yield* Effect.fail(
      new Error(`Refusing to parse ${input.filePath}: ${size} bytes exceeds the ${limit} byte limit`),
    )
  const timeout = input.timeoutMilliseconds ?? PARSE_TIMEOUT_MILLISECONDS
  const grammar = yield* loadGrammar(language)
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => acquireParser(language, grammar)),
    (parser) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const deadline = Date.now() + timeout
          // A cancelled parse returns null; `setTimeoutMicros` is deprecated in
          // this runtime and does not accept a plain number.
          return parser.parse(content, undefined, { progressCallback: () => Date.now() > deadline })
        }),
        (tree) => {
          if (tree === null)
            return Effect.fail(new Error(`Parsing ${input.filePath} exceeded the ${timeout}ms parse timeout`))
          return Effect.sync(() => describe(input.filePath, language, tree))
        },
        (tree) => Effect.sync(() => tree?.delete()),
      ),
    (parser) => Effect.sync(() => releaseParser(language, parser)),
  )
})

/** Releases pooled parsers and cached grammars so a later call starts clean. */
export const dispose = Effect.fn("CodeParser.dispose")(function* () {
  yield* Effect.sync(() => {
    for (const pool of pools.values()) for (const parser of pool) parser.delete()
    pools.clear()
    grammars = new Map()
    runtime = undefined
    initializing = undefined
  })
})

type Runtime = Awaited<ReturnType<typeof loadTreeSitter>>
type DeclarationMap = Record<LanguageName, Record<string, SymbolKind>>

let runtime: Runtime | undefined
let initializing: Promise<Runtime> | undefined
let grammars = new Map<LanguageName, Promise<Language>>()
const pools = new Map<LanguageName, Parser[]>()

const declarations: DeclarationMap = {
  go: { function_declaration: "function", method_declaration: "method", type_spec: "type" },
  java: {
    annotation_type_declaration: "annotation",
    class_declaration: "class",
    constructor_declaration: "constructor",
    enum_declaration: "enum",
    interface_declaration: "interface",
    method_declaration: "method",
    record_declaration: "record",
  },
  javascript: {
    class_declaration: "class",
    function_declaration: "function",
    generator_function_declaration: "function",
    method_definition: "method",
    variable_declarator: "variable",
  },
  python: { class_definition: "class", function_definition: "function" },
  sql: {
    create_function: "function",
    create_index: "index",
    create_schema: "schema",
    create_table: "table",
    create_trigger: "trigger",
    create_type: "type",
    create_view: "view",
  },
  tsx: {
    abstract_class_declaration: "class",
    class_declaration: "class",
    enum_declaration: "enum",
    function_declaration: "function",
    function_signature: "function",
    generator_function_declaration: "function",
    interface_declaration: "interface",
    method_definition: "method",
    method_signature: "method",
    module: "namespace",
    type_alias_declaration: "type",
    variable_declarator: "variable",
  },
  typescript: {
    abstract_class_declaration: "class",
    class_declaration: "class",
    enum_declaration: "enum",
    function_declaration: "function",
    function_signature: "function",
    generator_function_declaration: "function",
    interface_declaration: "interface",
    method_definition: "method",
    method_signature: "method",
    module: "namespace",
    type_alias_declaration: "type",
    variable_declarator: "variable",
  },
}

const importNodes: Record<LanguageName, ReadonlySet<string>> = {
  go: new Set(["import_spec"]),
  java: new Set(["import_declaration"]),
  javascript: new Set(["call_expression", "export_statement", "import_statement"]),
  python: new Set(["import_from_statement", "import_statement"]),
  sql: new Set(),
  tsx: new Set(["call_expression", "export_statement", "import_statement"]),
  typescript: new Set(["call_expression", "export_statement", "import_statement"]),
}

const functionValues = new Set(["arrow_function", "function", "function_expression"])
const nameNodes = new Set([
  "dotted_name",
  "field_identifier",
  "identifier",
  "name",
  "object_reference",
  "property_identifier",
  "table_reference",
  "type_identifier",
])

function initializeRuntime() {
  if (runtime !== undefined) return Promise.resolve(runtime)
  // A failed initialization must not be cached, otherwise one transient error
  // would disable parsing for the rest of the process.
  initializing ??= loadTreeSitter().catch((cause) => {
    initializing = undefined
    throw cause
  })
  return initializing
}

async function loadTreeSitter() {
  // The Tree-sitter runtime asset is shared with shell parsing, which already
  // packages it for every target, so both parsers resolve the same file.
  if (shellParserWasm.runtime === "") throw new Error("Tree-sitter runtime assets are unavailable in this runtime")
  const module = await import("web-tree-sitter")
  await module.Parser.init({ locateFile: () => shellParserWasm.runtime })
  runtime = module
  return module
}

function loadGrammarAsset(language: LanguageName, source: string) {
  if (runtime === undefined) throw new Error("Tree-sitter runtime is not initialized")
  const loading = runtime.Language.load(source)
  const tracked = loading.catch((cause) => {
    grammars.delete(language)
    throw cause
  })
  grammars.set(language, tracked)
  return tracked
}

function readSource(filePath: string) {
  return Effect.tryPromise({
    try: () => readFile(filePath, "utf8"),
    catch: (cause) => new Error(`Failed to read ${filePath}: ${cause}`, { cause }),
  })
}

function acquireParser(language: LanguageName, grammar: Language) {
  const pool = pools.get(language) ?? []
  pools.set(language, pool)
  const pooled = pool.pop()
  if (pooled) return pooled
  if (runtime === undefined) throw new Error("Tree-sitter runtime is not initialized")
  const parser = new runtime.Parser()
  parser.setLanguage(grammar)
  return parser
}

// Parsing and pooling both run on the JavaScript thread without yielding, so a
// pooled parser can never be handed to two in-flight parses. The pool exists to
// avoid rebuilding parser state for every request, not to parallelize.
function releaseParser(language: LanguageName, parser: Parser) {
  const pool = pools.get(language) ?? []
  pools.set(language, pool)
  if (pool.length >= MAX_PARSERS_PER_LANGUAGE) {
    parser.delete()
    return
  }
  pool.push(parser)
}

function describe(filePath: string, language: LanguageName, tree: Tree): ParsedFile {
  const symbols: CodeSymbol[] = []
  const imports: CodeImport[] = []
  const diagnostics: ParseDiagnostic[] = []
  const declarationsForLanguage = declarations[language]
  const importsForLanguage = importNodes[language]

  walk(tree.rootNode, (node) => {
    const kind = declarationKind(node, declarationsForLanguage)
    if (kind !== undefined && symbols.length < MAX_SYMBOLS) {
      const name = symbolName(node)
      if (name !== undefined && name !== "") symbols.push({ name, kind, ...range(node) })
    }
    if (importsForLanguage.has(node.type)) {
      const specifier = importSpecifier(node, language)
      if (specifier !== undefined && specifier !== "")
        imports.push({ specifier, line: node.startPosition.row + 1, column: node.startPosition.column + 1 })
    }
    if (diagnostics.length < MAX_DIAGNOSTICS) {
      const diagnostic = toDiagnostic(node)
      if (diagnostic !== undefined) diagnostics.push(diagnostic)
    }
  })

  return {
    filePath,
    language,
    hasErrors: tree.rootNode.hasError,
    rootNodeType: tree.rootNode.type,
    symbols,
    imports,
    diagnostics,
  }
}

function declarationKind(node: Node, map: Record<string, SymbolKind>) {
  const kind = map[node.type]
  if (kind === undefined) return
  // Only count variables that hold a function; every other binding would bury
  // the declarations a caller is looking for.
  if (node.type !== "variable_declarator") return kind
  const value = node.childForFieldName("value")
  if (value === null || !functionValues.has(value.type)) return
  return kind
}

function symbolName(node: Node) {
  return node.childForFieldName("name")?.text ?? findNameNode(node)?.text
}

function findNameNode(node: Node): Node | undefined {
  for (let index = 0; index < node.namedChildCount; index++) {
    const child = node.namedChild(index)
    if (child === null) continue
    if (nameNodes.has(child.type)) return child
    const nested = findNameNode(child)
    if (nested !== undefined) return nested
  }
  return undefined
}

function importSpecifier(node: Node, language: LanguageName) {
  if (language === "java")
    return node.text
      .replace(/^import\s+/, "")
      .replace(/^static\s+/, "")
      .replace(/;$/, "")
      .trim()
  if (language === "python") return unquote((node.childForFieldName("module_name") ?? node.namedChild(0))?.text)
  if (language === "go") return unquote((node.childForFieldName("path") ?? node.namedChild(0))?.text)
  const source = node.childForFieldName("source")
  if (source !== null) return unquote(source.text)
  if (node.type !== "call_expression") return
  if (node.childForFieldName("function")?.text !== "require") return
  return unquote(node.childForFieldName("arguments")?.namedChild(0)?.text)
}

function unquote(text: string | undefined) {
  if (text === undefined) return
  const quote = text[0]
  if ((quote === '"' || quote === "'" || quote === "`") && text.at(-1) === quote) return text.slice(1, -1)
  return text
}

function toDiagnostic(node: Node): ParseDiagnostic | undefined {
  if (node.isMissing) return { code: "missing-node", message: `Missing ${node.type}`, ...range(node) }
  if (node.type !== "ERROR") return
  const snippet = node.text.split("\n")[0].trim().slice(0, 120)
  return {
    code: "syntax-error",
    message: snippet === "" ? "Unrecognized syntax" : `Unrecognized syntax: ${snippet}`,
    ...range(node),
  }
}

function range(node: Node) {
  return {
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
    endLine: node.endPosition.row + 1,
    endColumn: node.endPosition.column + 1,
  }
}

function walk(node: Node, visit: (node: Node) => void) {
  visit(node)
  for (let index = 0; index < node.namedChildCount; index++) {
    const child = node.namedChild(index)
    if (child !== null) walk(child, visit)
  }
}
