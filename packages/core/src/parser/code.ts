export * as CodeParser from "./code.js"

import { Effect } from "effect"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Language, Node, Parser, Tree } from "web-tree-sitter"
import { parserGrammarWasm } from "#parser-grammar-wasm"
import { shellParserWasm } from "#shell-parser-wasm"
import { range, walk } from "./ast.js"
import { extract } from "./extract/index.js"
import { collect as collectReferences } from "./reference.js"
import { supportedLanguages } from "./symbol.js"
import type {
  CodeImport,
  CodeSymbol,
  LanguageName,
  ParseDiagnostic,
  ParsedFile,
  SymbolKind,
} from "./symbol.js"

export { supportedLanguages }
export type { CodeImport, CodeSymbol, LanguageName, ParsedFile, ParseDiagnostic, SymbolKind }

export type ParseInput = {
  filePath: string
  /** Source text. When omitted the file is read from disk. */
  content?: string
  /** Overrides extension detection, for callers that already know the language. */
  language?: LanguageName
  maxFileSize?: number
  timeoutMilliseconds?: number
}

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

let runtime: Runtime | undefined
let initializing: Promise<Runtime> | undefined
let grammars = new Map<LanguageName, Promise<Language>>()
const pools = new Map<LanguageName, Parser[]>()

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
  const outline = extract({ filePath, language, root: tree.rootNode, maxSymbols: MAX_SYMBOLS })
  const references = collectReferences({
    language,
    root: tree.rootNode,
    imports: outline.imports,
    symbols: outline.symbols,
  })
  const diagnostics: ParseDiagnostic[] = []
  walk(tree.rootNode, (node) => {
    if (diagnostics.length >= MAX_DIAGNOSTICS) return
    const diagnostic = toDiagnostic(node)
    if (diagnostic !== undefined) diagnostics.push(diagnostic)
  })
  return {
    filePath,
    language,
    hasErrors: tree.rootNode.hasError,
    rootNodeType: tree.rootNode.type,
    symbols: outline.symbols,
    imports: outline.imports,
    references,
    diagnostics,
    unsupported: outline.unsupported,
  }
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
