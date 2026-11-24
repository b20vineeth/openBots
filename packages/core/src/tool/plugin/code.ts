export * as CodeTool from "./code.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Tool } from "@openbots/schema/tool"
import { FSUtil } from "@openbots/util/fs-util"
import { Effect, Schema } from "effect"
import path from "path"
import { RepositoryOverview } from "../../codebase/overview.js"
import { SqlAnalysis } from "../../codebase/sql.js"
import { CodeIndex } from "../../code-index.js"
import { CodeIndexSchema } from "../../code-index/schema.js"
import { FileAccess } from "../../file-access.js"
import { Location } from "../../location.js"
import { LogAnalysis } from "@openbots/schema/log-analysis"
import { LogDiagnostics } from "../../log-analysis.js"
import { CodeParser } from "../../parser/code.js"
import { referenceKinds, symbolKinds, type CodeSymbol, type FrameworkMetadata } from "../../parser/symbol.js"
import { Permission } from "../../permission.js"

/** Model-facing tools are `code_<name>`, so permission actions use the same spelling. */
export const namespace = "code"

const MAX_SYMBOLS = 200
const MAX_CONTEXT_LINES = 40
const MAX_SNIPPET_CHARACTERS = 8_000
const DEFAULT_LIMIT = 50

const symbolFields = {
  name: Schema.String,
  qualifiedName: Schema.String,
  kind: Schema.Literals(symbolKinds),
  language: Schema.Literals(CodeParser.supportedLanguages),
  path: Schema.String,
  line: Schema.Number,
  column: Schema.Number,
  endLine: Schema.Number,
  endColumn: Schema.Number,
  signature: Schema.String,
}

const SymbolOut = Schema.Struct(symbolFields)
const ImportOut = Schema.Struct({
  path: Schema.String,
  specifier: Schema.String,
  kind: Schema.Literals(["export-from", "import", "require"]),
  names: Schema.Array(Schema.String),
  line: Schema.Number,
  column: Schema.Number,
})
const referenceFields = {
  path: Schema.String,
  line: Schema.Number,
  column: Schema.Number,
  endLine: Schema.Number,
  endColumn: Schema.Number,
  name: Schema.String,
  member: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(referenceKinds),
  enclosing: Schema.optionalKey(Schema.String),
  resolution: Schema.Literals(["ambiguous", "confirmed"]),
  targetPath: Schema.optionalKey(Schema.String),
}
const ReferenceOut = Schema.Struct(referenceFields)
const AmbiguousOut = Schema.Struct({
  ...referenceFields,
  candidates: Schema.Array(
    Schema.Struct({ id: Schema.String, path: Schema.String, qualifiedName: Schema.String }),
  ),
})
const ImpactNodeOut = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  column: Schema.Number,
  depth: Schema.Number,
  classification: Schema.Literals([
    "directly-affected",
    "indirectly-affected",
    "potentially-affected",
    "requires-runtime-verification",
  ]),
  reason: Schema.Literals(["caller", "reference"]),
  symbol: Schema.optionalKey(SymbolOut),
  callSite: Schema.optionalKey(Schema.Struct({ line: Schema.Number, column: Schema.Number })),
})
const ImpactEndpointOut = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  handler: Schema.String,
  className: Schema.String,
  annotation: Schema.String,
  httpMethod: Schema.String,
  route: Schema.optionalKey(Schema.String),
  resolved: Schema.Boolean,
  depth: Schema.Number,
})
const DiagnosticOut = Schema.Struct({
  code: Schema.Literals(["missing-node", "syntax-error"]),
  message: Schema.String,
  line: Schema.Number,
  column: Schema.Number,
})

const PathInput = Schema.String.annotate({ description: "File path, relative to the working directory" })
const LimitInput = Schema.optionalKey(Schema.Number).annotate({
  description: `Maximum number of results (default ${DEFAULT_LIMIT}, max ${MAX_SYMBOLS})`,
})
const KindInput = Schema.optionalKey(Schema.Literals(symbolKinds)).annotate({
  description: 'Symbol kind to filter by, for example "class", "method", or "component"',
})
const LanguageInput = Schema.optionalKey(Schema.Literals(CodeParser.supportedLanguages)).annotate({
  description: "Language to filter by",
})
const QueryInput = Schema.String.check(Schema.isMinLength(1, { message: "Query must not be empty" })).annotate({
  description: "Symbol name or fragment to match (ASCII case-insensitive substring match)",
})

/** Every tool resolves project scope from the active Location, never from model input. */
type Scope = CodeIndexSchema.Scope
type Services = {
  readonly fs: FSUtil.Interface
  readonly access: FileAccess.Interface
  readonly location: Location.Interface
}
type SymbolSummary = Pick<
  CodeSymbol,
  "name" | "qualifiedName" | "kind" | "language" | "signature" | "line" | "column" | "endLine" | "endColumn"
>

const scope = (location: Location.Interface): Scope => ({
  projectID: location.project.id,
  directory: location.directory,
})

const clamp = (value: number | undefined, fallback: number, max: number) =>
  Math.min(Math.max(1, Math.trunc(value ?? fallback)), max)

const INDEX_NOTE =
  "The code index is not ready for this project. Call code_index_project to build it, or read a specific file with code_parse_file."

const failure = (message: string) => (error: unknown) => {
  if (error instanceof ToolFailure) return error
  if (error instanceof CodeIndexSchema.NotAuthorizedError)
    return new ToolFailure({ message: "The code index is not available for this project directory." })
  return new ToolFailure({
    message: error instanceof globalThis.Error ? `${message}: ${error.message}` : message,
    error,
  })
}

const permissionFor = (name: string, resources: readonly string[], context: Tool.Context) => ({
  action: `code_${name}`,
  resources,
  save: ["*"],
  sessionID: context.sessionID,
  agent: context.agent,
  source: { type: "tool" as const, messageID: context.messageID, id: context.id },
})

/** Project-relative POSIX paths match index rows; anything outside the Location stays absolute. */
const reference = (directory: string, absolute: string) => {
  const relative = path.relative(directory, absolute)
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    return absolute.replaceAll("\\", "/")
  return relative.split(path.sep).join("/")
}

/**
 * Structural tools never require the index: they read one authorized file and parse it
 * directly, so a cold or stale index cannot block basic understanding.
 */
const parseSource = Effect.fnUntraced(function* (services: Services, context: Tool.Context, file: string) {
  const target = yield* services.access.authorizeRead(file, context)
  const language = CodeParser.detectLanguage(target.absolute)
  if (language === undefined)
    return yield* new ToolFailure({
      message: `Unsupported file type: ${file}. Tree-sitter code tools support ${CodeParser.supportedLanguages.join(", ")}.`,
    })
  const content = yield* services.fs.readFileString(target.absolute)
  const parsed = yield* CodeParser.parseFile({ filePath: target.absolute, content })
  return { parsed, reference: reference(services.location.directory, target.absolute) }
})

const summarize = (file: string, symbol: SymbolSummary) => ({
  name: symbol.name,
  qualifiedName: symbol.qualifiedName,
  kind: symbol.kind,
  language: symbol.language,
  path: file,
  line: symbol.line,
  column: symbol.column,
  endLine: symbol.endLine,
  endColumn: symbol.endColumn,
  signature: symbol.signature.replace(/\s+/g, " ").trim().slice(0, 240),
})

const symbolText = (symbol: ReturnType<typeof summarize>) =>
  `${symbol.path}:${symbol.line}:${symbol.column} ${symbol.kind} ${symbol.qualifiedName} ${symbol.signature}`

const matchesName = (name: string, symbol: { name: string; qualifiedName: string }) =>
  symbol.name === name || symbol.qualifiedName === name || symbol.qualifiedName.endsWith(`.${name}`)

const unique = <A>(items: readonly A[], key: (item: A) => string) =>
  items.filter((item, index) => items.findIndex((other) => key(other) === key(item)) === index)

export const Plugin = {
  id: "tool.code",
  effect: Effect.fn("CodeTool.Plugin")(function* (ctx: Context) {
    const index = yield* CodeIndex.Service
    const location = yield* Location.Service
    const access = yield* FileAccess.Service
    const fs = yield* FSUtil.Service
    const permission = yield* Permission.Service
    const services: Services = { fs, access, location }

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name: "parse_file",
          options: { namespace, codemode: false },
          description:
            "Structurally parse one source file with Tree-sitter and return its symbols, imports, and syntax diagnostics. Use it to understand a file's declarations and line ranges before reading sections. Does not require the code index.",
          input: Schema.Struct({
            path: PathInput,
          }),
          output: Schema.Struct({
            path: Schema.String,
            language: Schema.Literals(CodeParser.supportedLanguages),
            hasErrors: Schema.Boolean,
            symbols: Schema.Array(SymbolOut),
            imports: Schema.Array(ImportOut),
            diagnostics: Schema.Array(DiagnosticOut),
            unsupported: Schema.Array(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("parse_file", [input.path], context))
              const parsed = yield* parseSource(services, context, input.path)
              const symbols = parsed.parsed.symbols.slice(0, MAX_SYMBOLS).map((symbol) =>
                summarize(parsed.reference, symbol),
              )
              const imports = parsed.parsed.imports.map((item) => ({ path: parsed.reference, ...item }))
              const diagnostics = parsed.parsed.diagnostics.slice(0, 20).map((item) => ({
                code: item.code,
                message: item.message,
                line: item.line,
                column: item.column,
              }))
              return {
                path: parsed.reference,
                language: parsed.parsed.language,
                hasErrors: parsed.parsed.hasErrors,
                symbols,
                imports,
                diagnostics,
                unsupported: parsed.parsed.unsupported.slice(0, 20),
              }
            }).pipe(
              Effect.map((output) => ({
                output,
                content: [
                  `Parsed ${output.path} (${output.language}): ${output.symbols.length} symbols, ${output.imports.length} imports${output.hasErrors ? ", contains syntax errors" : ""}`,
                  ...output.symbols.map(symbolText),
                  ...output.imports.map(
                    (item) => `${output.path}:${item.line} imports ${item.specifier} (${item.names.join(", ") || item.kind})`,
                  ),
                ].join("\n"),
                metadata: { symbols: output.symbols.length, imports: output.imports.length },
              })),
              Effect.mapError(failure(`Unable to parse ${input.path}`)),
            ),
        })

        editor.add({
          name: "find_symbol",
          options: { namespace, codemode: false },
          description:
            "Search the project's code index for symbols by name, with optional kind and language filters. Prefer this over grep when you know a declaration name; it returns exact definitions with file and line references. Run code_index_project first if the index is not ready.",
          input: Schema.Struct({
            query: QueryInput,
            kind: KindInput,
            language: LanguageInput,
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            symbols: Schema.Array(SymbolOut),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("find_symbol", [input.query], context))
              const symbols = yield* index.findSymbols({
                ...scope(location),
                query: input.query,
                limit: clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS),
                ...(input.kind === undefined ? {} : { kind: input.kind }),
                ...(input.language === undefined ? {} : { language: input.language }),
              })
              const status = symbols.length === 0 ? yield* index.getIndexStatus(scope(location)) : undefined
              const note =
                status !== undefined && !status.indexed
                  ? INDEX_NOTE
                  : symbols.length === 0
                    ? `No indexed symbols matched "${input.query}".`
                    : undefined
              return {
                indexed: status?.indexed ?? true,
                symbols: symbols.map((symbol) => summarize(symbol.filePath, symbol)),
                note,
              }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  symbols: result.symbols,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.note ?? `Found ${result.symbols.length} symbols matching "${input.query}"`,
                  ...result.symbols.map(symbolText),
                ].join("\n"),
                metadata: { count: result.symbols.length, indexed: result.indexed },
              })),
              Effect.mapError(failure("Unable to search the code index")),
            ),
        })

        editor.add({
          name: "find_definition",
          options: { namespace, codemode: false },
          description:
            "Find where a symbol is defined. Returns the exact declaration with its file and line reference, plus same-name candidates. With a path it parses that file directly, so it also works before the index is built. Definitions are matched by declared name, not by type or receiver.",
          input: Schema.Struct({
            name: Schema.String.check(Schema.isMinLength(1, { message: "Name must not be empty" })).annotate({
              description: "Declared symbol name, optionally qualified",
            }),
            path: Schema.optionalKey(PathInput),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            definition: Schema.optionalKey(SymbolOut),
            candidates: Schema.Array(SymbolOut),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("find_definition", [input.path ?? input.name, input.name], context))
              const extract = <S extends SymbolSummary>(
                symbols: ReadonlyArray<S>,
                file: (symbol: S) => string,
              ) =>
                unique(
                  symbols.filter((symbol) => matchesName(input.name, symbol)),
                  (symbol) => `${file(symbol)}:${symbol.line}:${symbol.qualifiedName}`,
                )
                  .sort((left, right) => Number(right.name === input.name) - Number(left.name === input.name))
                  .slice(0, clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS))
                  .map((symbol) => summarize(file(symbol), symbol))

              if (input.path !== undefined) {
                const parsed = yield* parseSource(services, context, input.path)
                const candidates = extract(parsed.parsed.symbols, () => parsed.reference)
                return {
                  indexed: false,
                  definition: candidates[0],
                  candidates,
                  note: candidates.length === 0 ? `No definition of "${input.name}" in ${parsed.reference}.` : undefined,
                }
              }

              const symbols = yield* index.findSymbols({
                ...scope(location),
                query: input.name,
                limit: Math.max(clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS), 100),
              })
              const candidates = extract(symbols, (symbol) => symbol.filePath)
              const status = candidates.length === 0 ? yield* index.getIndexStatus(scope(location)) : undefined
              return {
                indexed: status?.indexed ?? true,
                definition: candidates[0],
                candidates,
                note:
                  status !== undefined && !status.indexed
                    ? INDEX_NOTE
                    : candidates.length === 0
                      ? `No definition of "${input.name}" found in the code index.`
                      : undefined,
              }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  ...(result.definition === undefined ? {} : { definition: result.definition }),
                  candidates: result.candidates,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.definition === undefined
                    ? (result.note ?? `No definition of "${input.name}" found.`)
                    : `Definition: ${symbolText(result.definition)}`,
                  ...result.candidates.slice(1).map((symbol) => `Alternative: ${symbolText(symbol)}`),
                ].join("\n"),
                metadata: { count: result.candidates.length, indexed: result.indexed },
              })),
              Effect.mapError(failure(`Unable to find the definition of ${input.name}`)),
            ),
        })

        editor.add({
          name: "find_references",
          options: { namespace, codemode: false },
          description:
            "Find cross-file references to a declared symbol, resolved through language import and scope rules. Returns the definition, confirmed references, ambiguous candidates, unresolved name matches, and files importing the definition's file. Use it before changing a service, component, or exported API, then read the returned locations to verify. Reflection, string keys, dependency-injection containers, and dynamic imports are not detected.",
          input: Schema.Struct({
            name: Schema.String.check(Schema.isMinLength(1, { message: "Name must not be empty" })).annotate({
              description: 'Declared symbol name, optionally qualified as "Class.method"',
            }),
            path: Schema.optionalKey(PathInput),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            definition: Schema.optionalKey(SymbolOut),
            candidates: Schema.Array(SymbolOut),
            references: Schema.Array(ReferenceOut),
            ambiguous: Schema.Array(AmbiguousOut),
            unresolved: Schema.Number,
            imports: Schema.Array(ImportOut),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(
                permissionFor("find_references", [input.path ?? input.name, input.name], context),
              )
              return yield* index.findReferences({
                ...scope(location),
                name: input.name,
                limit: clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS),
                ...(input.path === undefined ? {} : { path: input.path }),
              })
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  ...(result.definition === undefined
                    ? {}
                    : { definition: summarize(result.definition.filePath, result.definition) }),
                  candidates: result.candidates.map((symbol) => summarize(symbol.filePath, symbol)),
                  references: result.references,
                  ambiguous: result.ambiguous,
                  unresolved: result.unresolved,
                  imports: result.imports,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.definition === undefined
                    ? (result.note ?? `No definition of "${input.name}" found.`)
                    : `Definition: ${symbolText(summarize(result.definition.filePath, result.definition))}`,
                  `Confirmed references: ${result.references.length}`,
                  ...result.references.map(
                    (item) =>
                      `${item.path}:${item.line}:${item.column} ${item.kind} ${item.member ?? item.name}${item.enclosing === undefined ? "" : ` in ${item.enclosing}`}`,
                  ),
                  `Ambiguous: ${result.ambiguous.length}`,
                  ...result.ambiguous.flatMap((item) => [
                    `${item.path}:${item.line}:${item.column} ${item.member ?? item.name} matches ${item.candidates.length} declarations`,
                    ...item.candidates.map((candidate) => `  candidate: ${candidate.path} ${candidate.qualifiedName}`),
                  ]),
                  `Unresolved name matches: ${result.unresolved}`,
                  `Importing files: ${result.imports.length}`,
                  ...result.imports.map((item) => `${item.path}:${item.line} imports ${item.specifier}`),
                  result.note ?? "",
                ]
                  .filter((line) => line !== "")
                  .join("\n"),
                metadata: {
                  references: result.references.length,
                  ambiguous: result.ambiguous.length,
                  unresolved: result.unresolved,
                },
              })),
              Effect.mapError(failure(`Unable to find references to ${input.name}`)),
            ),
        })

        editor.add({
          name: "find_callers",
          options: { namespace, codemode: false },
          description:
            "Walk the call graph from a declared method to the code that calls it, one to four levels deep. Returns only confirmed resolutions, the level each caller sits at, and whether a bound stopped the walk. Use it before changing a method to see what depends on it. Reflection, dependency-injection containers, proxies and dynamic dispatch are not detected, so an empty result is not proof that nothing calls it.",
          input: Schema.Struct({
            name: Schema.String.check(Schema.isMinLength(1, { message: "Name must not be empty" })).annotate({
              description: 'Declared method name, optionally qualified as "Class.method"',
            }),
            path: Schema.optionalKey(PathInput),
            depth: Schema.optionalKey(
              Schema.Number.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(1)).check(
                Schema.isLessThanOrEqualTo(4),
              ),
            ).annotate({ description: "Caller levels to follow; 1 is direct callers (default 1, at most 4)" }),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            target: Schema.optionalKey(SymbolOut),
            callers: Schema.Array(
              Schema.Struct({
                path: Schema.String,
                line: Schema.Number,
                column: Schema.Number,
                depth: Schema.Number,
                resolution: Schema.Literal("confirmed"),
                callSite: Schema.Struct({ line: Schema.Number, column: Schema.Number }),
                symbol: Schema.optionalKey(SymbolOut),
                targetPath: Schema.optionalKey(Schema.String),
              }),
            ),
            depth: Schema.Number,
            truncated: Schema.Boolean,
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("find_callers", [input.path ?? input.name, input.name], context))
              return yield* index.findCallers({
                ...scope(location),
                name: input.name,
                limit: clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS),
                ...(input.path === undefined ? {} : { path: input.path }),
                ...(input.depth === undefined ? {} : { depth: input.depth }),
              })
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  ...(result.target === undefined ? {} : { target: summarize(result.target.filePath, result.target) }),
                  callers: result.callers.map((caller) => ({
                    path: caller.path,
                    line: caller.line,
                    column: caller.column,
                    depth: caller.depth,
                    resolution: caller.resolution,
                    callSite: caller.callSite,
                    ...(caller.symbol === undefined
                      ? {}
                      : { symbol: summarize(caller.path, caller.symbol) }),
                    ...(caller.targetPath === undefined ? {} : { targetPath: caller.targetPath }),
                  })),
                  depth: result.depth,
                  truncated: result.truncated,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.target === undefined
                    ? (result.note ?? `No definition of "${input.name}" found in the code index.`)
                    : `Target: ${symbolText(summarize(result.target.filePath, result.target))}`,
                  `Levels followed: ${result.depth}`,
                  `Callers: ${result.callers.length}${result.truncated ? " (a bound stopped the walk)" : ""}`,
                  ...result.callers.map(
                    (caller) =>
                      `${caller.path}:${caller.line}:${caller.column} ${caller.symbol?.qualifiedName ?? "(top level)"} at level ${caller.depth}`,
                  ),
                  result.note ?? "",
                ]
                  .filter((line) => line !== "")
                  .join("\n"),
                metadata: { callers: result.callers.length, depth: result.depth, truncated: result.truncated },
              })),
              Effect.mapError(failure(`Unable to find callers of ${input.name}`)),
            ),
        })

        editor.add({
          name: "analyze_impact",
          options: { namespace, codemode: false },
          description:
            "Analyze what a declared method change can affect, using the existing code index rather than a guess. Returns directly and indirectly affected callers, non-call references that are only potential impact, test call sites, Spring Boot endpoints and files importing the target. Unresolved references are counted and the result states that reflection, dependency-injection containers, proxies, runtime configuration and actual test execution are not resolved. Use it before changing a method; then compile and run the named tests.",
          input: Schema.Struct({
            name: Schema.String.check(Schema.isMinLength(1, { message: "Name must not be empty" })).annotate({
              description: 'Declared method name, optionally qualified as "Class.method"',
            }),
            path: Schema.optionalKey(PathInput),
            depth: Schema.optionalKey(
              Schema.Number.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(1)).check(
                Schema.isLessThanOrEqualTo(4),
              ),
            ).annotate({ description: "Caller levels to follow; 1 is direct callers (default 2, at most 4)" }),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            target: Schema.optionalKey(SymbolOut),
            direct: Schema.Array(ImpactNodeOut),
            indirect: Schema.Array(ImpactNodeOut),
            potential: Schema.Array(ImpactNodeOut),
            tests: Schema.Array(ImpactNodeOut),
            endpoints: Schema.Array(ImpactEndpointOut),
            imports: Schema.Array(ImportOut),
            unresolved: Schema.Number,
            depth: Schema.Number,
            truncated: Schema.Boolean,
            note: Schema.String,
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("analyze_impact", [input.path ?? input.name, input.name], context))
              return yield* index.analyzeImpact({
                ...scope(location),
                name: input.name,
                limit: clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS),
                ...(input.path === undefined ? {} : { path: input.path }),
                ...(input.depth === undefined ? {} : { depth: input.depth }),
              })
            }).pipe(
              Effect.map((result) => {
                const node = (item: CodeIndexSchema.ImpactNode) => ({
                  path: item.path,
                  line: item.line,
                  column: item.column,
                  depth: item.depth,
                  classification: item.classification,
                  reason: item.reason,
                  ...(item.symbol === undefined ? {} : { symbol: summarize(item.path, item.symbol) }),
                  ...(item.callSite === undefined ? {} : { callSite: item.callSite }),
                })
                return {
                  output: {
                    indexed: result.indexed,
                    ...(result.target === undefined ? {} : { target: summarize(result.target.filePath, result.target) }),
                    direct: result.direct.map(node),
                    indirect: result.indirect.map(node),
                    potential: result.potential.map(node),
                    tests: result.tests.map(node),
                    endpoints: result.endpoints,
                    imports: result.imports,
                    unresolved: result.unresolved,
                    depth: result.depth,
                    truncated: result.truncated,
                    note: result.note,
                  },
                  content: [
                    result.target === undefined
                      ? `No definition of "${input.name}" found in the code index.`
                      : `Impact target: ${symbolText(summarize(result.target.filePath, result.target))}`,
                    `Directly affected: ${result.direct.length}`,
                    ...result.direct.map((item) => `  ${item.path}:${item.line}:${item.column} ${item.symbol?.qualifiedName ?? "(top level)"}`),
                    `Indirectly affected: ${result.indirect.length}`,
                    ...result.indirect.map((item) => `  ${item.path}:${item.line}:${item.column} ${item.symbol?.qualifiedName ?? "(top level)"} at level ${item.depth}`),
                    `Potentially affected references: ${result.potential.length}`,
                    `Test call sites: ${result.tests.length}`,
                    ...result.tests.map((item) => `  ${item.path}:${item.line}:${item.column} ${item.symbol?.qualifiedName ?? "(top level)"}`),
                    `Spring endpoints: ${result.endpoints.length}`,
                    ...result.endpoints.map(
                      (endpoint) => `  ${endpoint.path}:${endpoint.line} ${endpoint.httpMethod} ${endpoint.route ?? "(unresolved route)"} ${endpoint.handler}`,
                    ),
                    `Importing files: ${result.imports.length}`,
                    `Unresolved name matches: ${result.unresolved}`,
                    result.note,
                  ].join("\n"),
                  metadata: {
                    direct: result.direct.length,
                    indirect: result.indirect.length,
                    potential: result.potential.length,
                    tests: result.tests.length,
                    endpoints: result.endpoints.length,
                    unresolved: result.unresolved,
                    truncated: result.truncated,
                  },
                }
              }),
              Effect.mapError(failure(`Unable to analyze impact for ${input.name}`)),
            ),
        })

        editor.add({
          name: "list_symbols",
          options: { namespace, codemode: false },
          description:
            "List declarations in one file (parsed directly with Tree-sitter) or, without a path, across the indexed project. Use it to outline a file or to find the names and line ranges a later source read should inspect.",
          input: Schema.Struct({
            path: Schema.optionalKey(PathInput),
            query: Schema.optionalKey(Schema.String).annotate({ description: "Name fragment to filter by" }),
            kind: KindInput,
            language: LanguageInput,
            limit: LimitInput,
          }),
          output: Schema.Struct({
            source: Schema.Literals(["file", "index"]),
            indexed: Schema.Boolean,
            path: Schema.optionalKey(Schema.String),
            symbols: Schema.Array(SymbolOut),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              const limit = clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS)
              const matches = (symbol: SymbolSummary) =>
                (input.kind === undefined || symbol.kind === input.kind) &&
                (input.language === undefined || symbol.language === input.language) &&
                (input.query === undefined ||
                  input.query === "" ||
                  symbol.name.toLowerCase().includes(input.query.toLowerCase()) ||
                  symbol.qualifiedName.toLowerCase().includes(input.query.toLowerCase()))

              yield* permission.assert(permissionFor("list_symbols", [input.path ?? input.query ?? "*"], context))
              if (input.path !== undefined) {
                const parsed = yield* parseSource(services, context, input.path)
                const symbols = parsed.parsed.symbols.filter(matches).slice(0, limit)
                return {
                  source: "file" as const,
                  indexed: false,
                  path: parsed.reference,
                  symbols: symbols.map((symbol) => summarize(parsed.reference, symbol)),
                  note: undefined,
                }
              }

              const symbols = yield* index.findSymbols({
                ...scope(location),
                limit,
                ...(input.query === undefined || input.query === "" ? {} : { query: input.query }),
                ...(input.kind === undefined ? {} : { kind: input.kind }),
                ...(input.language === undefined ? {} : { language: input.language }),
              })
              const status = symbols.length === 0 ? yield* index.getIndexStatus(scope(location)) : undefined
              return {
                source: "index" as const,
                indexed: status?.indexed ?? true,
                path: undefined,
                symbols: symbols.map((symbol) => summarize(symbol.filePath, symbol)),
                note:
                  status !== undefined && !status.indexed
                    ? INDEX_NOTE
                    : symbols.length === 0
                      ? "No symbols matched."
                      : undefined,
              }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  source: result.source,
                  indexed: result.indexed,
                  ...(result.path === undefined ? {} : { path: result.path }),
                  symbols: result.symbols,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.note ?? `Found ${result.symbols.length} symbols from the ${result.source}`,
                  ...result.symbols.map(symbolText),
                ].join("\n"),
                metadata: { count: result.symbols.length, source: result.source },
              })),
              Effect.mapError(failure("Unable to list symbols")),
            ),
        })

        editor.add({
          name: "find_imports",
          options: { namespace, codemode: false },
          description:
            "List imports for one file, or search the code index for files importing a module specifier. Use the specifier form to find dependents before changing an exported API. Import rows are recorded per file; re-export chains are not followed transitively.",
          input: Schema.Struct({
            path: Schema.optionalKey(PathInput),
            specifier: Schema.optionalKey(Schema.String).annotate({
              description: "Module specifier fragment, for example \"react\" or \"./user-context\"",
            }),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            source: Schema.Literals(["file", "index"]),
            indexed: Schema.Boolean,
            imports: Schema.Array(ImportOut),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              const limit = clamp(input.limit, 100, MAX_SYMBOLS)
              yield* permission.assert(permissionFor("find_imports", [input.path ?? input.specifier ?? "*"], context))
              if (input.path !== undefined) {
                const parsed = yield* parseSource(services, context, input.path)
                const imports = parsed.parsed.imports
                  .filter(
                    (item) =>
                      input.specifier === undefined ||
                      input.specifier === "" ||
                      item.specifier.toLowerCase().includes(input.specifier.toLowerCase()),
                  )
                  .slice(0, limit)
                  .map((item) => ({ path: parsed.reference, ...item }))
                return { source: "file" as const, indexed: false, imports, note: undefined }
              }

              const imports = yield* index.findImports({
                ...scope(location),
                limit,
                ...(input.specifier === undefined ? {} : { specifier: input.specifier }),
              })
              const status = imports.length === 0 ? yield* index.getIndexStatus(scope(location)) : undefined
              return {
                source: "index" as const,
                indexed: status?.indexed ?? true,
                imports,
                note:
                  status !== undefined && !status.indexed
                    ? INDEX_NOTE
                    : imports.length === 0
                      ? `No indexed imports matched${input.specifier === undefined ? "" : ` "${input.specifier}"`}.`
                      : undefined,
              }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  source: result.source,
                  indexed: result.indexed,
                  imports: result.imports,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.note ?? `Found ${result.imports.length} imports`,
                  ...result.imports.map(
                    (item) =>
                      `${item.path}:${item.line}:${item.column} imports ${item.specifier} (${item.names.join(", ") || item.kind})`,
                  ),
                ].join("\n"),
                metadata: { count: result.imports.length, source: result.source },
              })),
              Effect.mapError(failure("Unable to find imports")),
            ),
        })

        editor.add({
          name: "find_react_components",
          options: { namespace, codemode: false },
          description:
            'Find React declarations recorded by the code index: components, contexts, custom hooks, and handlers. Filter components by a called hook (for example "useContext") or by context consumption. The index records which hooks a component calls, not which context identifier it reads, so pair this with grep when the task names a specific context.',
          input: Schema.Struct({
            query: Schema.optionalKey(Schema.String).annotate({ description: "Component name fragment" }),
            role: Schema.optionalKey(
              Schema.Literals(["component", "context", "custom-hook", "handler", "props"]),
            ).annotate({ description: 'React role to return (default "component")' }),
            hook: Schema.optionalKey(Schema.String).annotate({
              description: 'Restrict to declarations that call this hook, for example "useContext"',
            }),
            consumer: Schema.optionalKey(Schema.Boolean).annotate({
              description: "Only declarations that consume a React context",
            }),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            components: Schema.Array(
              Schema.Struct({
                ...symbolFields,
                role: Schema.Literals(["component", "context", "custom-hook", "handler", "props"]),
                declaration: Schema.optionalKey(Schema.Literals(["arrow", "class", "function"])),
                props: Schema.Array(Schema.String),
                hooks: Schema.Array(Schema.String),
                routes: Schema.Array(Schema.String),
                provider: Schema.Boolean,
                consumer: Schema.Boolean,
              }),
            ),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("find_react_components", [input.query ?? "*"], context))
              const role = input.role ?? "component"
              const symbols = yield* index.findSymbols({
                ...scope(location),
                limit: 500,
                ...(role === "component" ? { kind: "component" as const } : {}),
                ...(input.query === undefined || input.query === "" ? {} : { query: input.query }),
              })
              const components = unique(
                symbols.flatMap((symbol) => {
                  const framework = symbol.framework
                  if (framework?.framework !== "react" || framework.role !== role) return []
                  if (input.hook !== undefined && !(framework.hooks ?? []).includes(input.hook)) return []
                  if (input.consumer === true && framework.consumer !== true) return []
                  return [
                    {
                      ...summarize(symbol.filePath, symbol),
                      role,
                      ...(framework.component === undefined ? {} : { declaration: framework.component }),
                      props: framework.props ?? [],
                      hooks: framework.hooks ?? [],
                      routes: framework.routes ?? [],
                      provider: framework.provider === true,
                      consumer: framework.consumer === true,
                    },
                  ]
                }),
                (item) => `${item.path}:${item.line}:${item.qualifiedName}`,
              ).slice(0, clamp(input.limit, DEFAULT_LIMIT, MAX_SYMBOLS))
              const status = components.length === 0 ? yield* index.getIndexStatus(scope(location)) : undefined
              const note =
                status !== undefined && !status.indexed
                  ? INDEX_NOTE
                  : components.length === 0
                    ? `No indexed React ${role === "component" ? "components" : `${role} declarations`} matched.`
                    : undefined
              return { indexed: status?.indexed ?? true, components, note }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  components: result.components,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.note ?? `Found ${result.components.length} React declarations`,
                  ...result.components.map(
                    (item) =>
                      `${item.path}:${item.line}:${item.column} ${item.qualifiedName}${item.hooks.length ? ` hooks=${item.hooks.join(",")}` : ""}${item.consumer ? " consumes context" : ""}${item.declaration === undefined ? "" : ` (${item.declaration})`}`,
                  ),
                ].join("\n"),
                metadata: { count: result.components.length, indexed: result.indexed },
              })),
              Effect.mapError(failure("Unable to find React declarations")),
            ),
        })

        editor.add({
          name: "find_spring_endpoints",
          options: { namespace, codemode: false },
          description:
            'Find Spring Boot HTTP endpoints (controller classes and their mapping methods) from the code index or one Java file. Returns HTTP method, route, and handler with file and line references. Routes built from constants are reported as unresolved instead of guessed.',
          input: Schema.Struct({
            path: Schema.optionalKey(PathInput),
            httpMethod: Schema.optionalKey(Schema.String).annotate({
              description: 'HTTP method to filter by, for example "GET" or "POST"',
            }),
            route: Schema.optionalKey(Schema.String).annotate({
              description: "Route fragment to filter by",
            }),
            limit: LimitInput,
          }),
          output: Schema.Struct({
            indexed: Schema.Boolean,
            endpoints: Schema.Array(
              Schema.Struct({
                path: Schema.String,
                line: Schema.Number,
                handler: Schema.String,
                className: Schema.String,
                annotation: Schema.String,
                httpMethod: Schema.String,
                route: Schema.optionalKey(Schema.String),
                resolved: Schema.Boolean,
              }),
            ),
            note: Schema.optionalKey(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(
                permissionFor("find_spring_endpoints", [input.path ?? "*"], context),
              )
              const candidates = new Map<
                string,
                { file: string; symbol: SymbolSummary & { framework?: FrameworkMetadata } }
              >()
              if (input.path !== undefined) {
                const parsed = yield* parseSource(services, context, input.path)
                for (const symbol of parsed.parsed.symbols)
                  candidates.set(`${parsed.reference}:${symbol.line}:${symbol.qualifiedName}`, {
                    file: parsed.reference,
                    symbol,
                  })
              } else {
                const symbols = yield* index.findSymbols({ ...scope(location), language: "java", limit: 500 })
                for (const symbol of symbols)
                  candidates.set(`${symbol.filePath}:${symbol.line}:${symbol.qualifiedName}`, {
                    file: symbol.filePath,
                    symbol,
                  })
              }

              const endpoints = [...candidates.values()].flatMap(({ file, symbol }) => {
                const framework = symbol.framework
                if (framework?.framework !== "spring-boot") return []
                return (framework.endpoints ?? []).map((endpoint) => ({
                  path: file,
                  line: symbol.line,
                  handler: symbol.qualifiedName,
                  className: symbol.qualifiedName.includes(".")
                    ? symbol.qualifiedName.slice(0, symbol.qualifiedName.lastIndexOf("."))
                    : symbol.qualifiedName,
                  annotation: `@${endpoint.annotation}`,
                  httpMethod: endpoint.httpMethod,
                  ...(endpoint.path === undefined ? {} : { route: endpoint.path }),
                  resolved: endpoint.resolved,
                }))
              })
              const filtered = endpoints
                .filter(
                  (endpoint) =>
                    (input.httpMethod === undefined ||
                      endpoint.httpMethod.toUpperCase() === input.httpMethod.toUpperCase()) &&
                    (input.route === undefined ||
                      input.route === "" ||
                      (endpoint.route ?? "").toLowerCase().includes(input.route.toLowerCase())),
                )
                .slice(0, clamp(input.limit, 100, MAX_SYMBOLS))
              const status =
                filtered.length === 0 && input.path === undefined
                  ? yield* index.getIndexStatus(scope(location))
                  : undefined
              const note =
                status !== undefined && !status.indexed
                  ? INDEX_NOTE
                  : filtered.length === 0
                    ? "No Spring Boot endpoints matched."
                    : undefined
              return { indexed: status?.indexed ?? input.path === undefined, endpoints: filtered, note }
            }).pipe(
              Effect.map((result) => ({
                output: {
                  indexed: result.indexed,
                  endpoints: result.endpoints,
                  ...(result.note === undefined ? {} : { note: result.note }),
                },
                content: [
                  result.note ?? `Found ${result.endpoints.length} Spring Boot endpoints`,
                  ...result.endpoints.map(
                    (endpoint) =>
                      `${endpoint.path}:${endpoint.line} ${endpoint.httpMethod} ${endpoint.route ?? "(unresolved route)"} ${endpoint.handler} ${endpoint.annotation}`,
                  ),
                ].join("\n"),
                metadata: { count: result.endpoints.length, indexed: result.indexed },
              })),
              Effect.mapError(failure("Unable to find Spring Boot endpoints")),
            ),
        })

        editor.add({
          name: "repository_overview",
          options: { namespace, codemode: false },
          description:
            "Inventory a Java repository read-only: Maven and Gradle modules plus Spring configuration keys, duplicate keys and \u0024{REFERENCE} names. Configuration values are never returned, and build output, dependency directories and symlinks are skipped.",
          input: Schema.Struct({
            maxFiles: Schema.optionalKey(Schema.Number).annotate({
              description: `Maximum number of files to inspect (default and max ${20_000})`,
            }),
          }),
          output: Schema.Struct({
            modules: Schema.Array(
              Schema.Struct({
                path: Schema.String,
                kind: Schema.Literals(["maven", "gradle"]),
                name: Schema.optionalKey(Schema.String),
              }),
            ),
            configs: Schema.Array(
              Schema.Struct({
                path: Schema.String,
                format: Schema.Literals(["properties", "yaml"]),
                keys: Schema.Array(Schema.String),
                duplicates: Schema.Array(Schema.String),
                references: Schema.Array(Schema.String),
              }),
            ),
            truncated: Schema.Boolean,
            skipped: Schema.Struct({ symlinks: Schema.Number, large: Schema.Number }),
            unreadable: Schema.Array(Schema.String),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("repository_overview", [location.directory], context))
              const overview = yield* Effect.sync(() =>
                RepositoryOverview.analyze({ root: location.directory, maxFiles: input.maxFiles }),
              )
              return {
                output: overview,
                content: [
                  `Modules: ${overview.modules.length} (${overview.modules.filter((item) => item.kind === "maven").length} Maven, ${overview.modules.filter((item) => item.kind === "gradle").length} Gradle)${overview.truncated ? ", file walk truncated" : ""}`,
                  ...overview.modules.map(
                    (item) => `${item.kind} ${item.path}${item.name === undefined ? "" : ` (${item.name})`}`,
                  ),
                  `Configuration files: ${overview.configs.length}`,
                  ...overview.configs.map(
                    (item) =>
                      `${item.path} (${item.format}): ${item.keys.length} keys${item.duplicates.length === 0 ? "" : `, duplicate: ${item.duplicates.join(", ")}`}${item.references.length === 0 ? "" : `, references: ${item.references.join(", ")}`}`,
                  ),
                  ...overview.unreadable.map((file) => `Unreadable: ${file}`),
                  overview.skipped.symlinks === 0 && overview.skipped.large === 0
                    ? ""
                    : `Skipped: ${overview.skipped.symlinks} symlinks, ${overview.skipped.large} large files`,
                ]
                  .filter((line) => line !== "")
                  .join("\n"),
                metadata: {
                  modules: overview.modules.length,
                  configs: overview.configs.length,
                  truncated: overview.truncated,
                },
              }
            }).pipe(Effect.mapError(failure("Unable to inventory the repository"))),
        })

        editor.add({
          name: "sql_analyze",
          options: { namespace, codemode: false },
          description:
            "Analyze SQL and database schema offline and read-only: explain queries, review defects and performance risks, extract tables/keys/relations and a Mermaid ER diagram, parse a supplied execution plan, review migrations, and extract JPQL/native SQL from Java. Modes: explain, optimize, review, schema, er, plan, procedure, error, diagnostics, validate, migration, impact, correction, security. Pass sql for one statement, path for a file or folder, plan for DBMS_XPLAN/EXPLAIN text, or nothing to scan the project. Nothing is executed, no plan is invented, and quoted values are redacted.",
          input: Schema.Struct({
            sql: Schema.optionalKey(Schema.String).annotate({
              description: "SQL text to analyze instead of scanning files",
            }),
            path: Schema.optionalKey(PathInput).annotate({
              description: "File or directory relative to the project root (default: the whole project)",
            }),
            dialect: Schema.optionalKey(
              Schema.Literals(["oracle", "postgresql", "mysql", "mariadb", "sqlserver", "sqlite"]),
            ).annotate({ description: "Explicit dialect; otherwise detected from syntax" }),
            plan: Schema.optionalKey(Schema.String).annotate({
              description: "User-supplied execution plan text (Oracle DBMS_XPLAN, PostgreSQL EXPLAIN, SQL Server, MySQL)",
            }),
            mode: Schema.optionalKey(
              Schema.Literals([
                "explain",
                "optimize",
                "review",
                "schema",
                "er",
                "plan",
                "procedure",
                "error",
                "diagnostics",
                "validate",
                "migration",
                "impact",
                "correction",
                "security",
              ]),
            ).annotate({ description: "Analysis intent; it shapes the summary, not a separate agent" }),
            maxFiles: Schema.optionalKey(Schema.Number).annotate({
              description: "Maximum files to inspect for a project scan (default and max 2000)",
            }),
          }),
          output: Schema.Struct({
            mode: Schema.String,
            id: Schema.optionalKey(Schema.String),
            dialect: Schema.optionalKey(
              Schema.Literals(["oracle", "postgresql", "mysql", "mariadb", "sqlserver", "sqlite", "unknown"]),
            ),
            confidence: Schema.optionalKey(Schema.Literals(["high", "medium", "low"])),
            reasons: Schema.optionalKey(Schema.Array(Schema.String)),
            files: Schema.optionalKey(Schema.Array(Schema.String)),
            truncated: Schema.optionalKey(Schema.Boolean),
            queries: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({
                  path: Schema.optionalKey(Schema.String),
                  line: Schema.Number,
                  kind: Schema.String,
                  dialect: Schema.Literals([
                    "oracle",
                    "postgresql",
                    "mysql",
                    "mariadb",
                    "sqlserver",
                    "sqlite",
                    "unknown",
                  ]),
                  tables: Schema.Array(
                    Schema.Struct({
                      schema: Schema.optionalKey(Schema.String),
                      name: Schema.String,
                      alias: Schema.optionalKey(Schema.String),
                      line: Schema.Number,
                    }),
                  ),
                  columns: Schema.Array(Schema.String),
                  joins: Schema.Array(
                    Schema.Struct({
                      kind: Schema.String,
                      table: Schema.String,
                      alias: Schema.optionalKey(Schema.String),
                      condition: Schema.optionalKey(Schema.String),
                      line: Schema.Number,
                    }),
                  ),
                  ctes: Schema.Array(Schema.String),
                  parameters: Schema.Array(Schema.String),
                  groupBy: Schema.Array(Schema.String),
                  orderBy: Schema.Array(Schema.String),
                  window: Schema.Boolean,
                  subqueries: Schema.Number,
                  destructive: Schema.Boolean,
                  text: Schema.String,
                }),
              ),
            ),
            schema: Schema.optionalKey(
              Schema.Struct({
                tables: Schema.Array(
                  Schema.Struct({
                    schema: Schema.optionalKey(Schema.String),
                    name: Schema.String,
                    columns: Schema.Array(
                      Schema.Struct({
                        name: Schema.String,
                        type: Schema.String,
                        nullable: Schema.Boolean,
                        default: Schema.optionalKey(Schema.String),
                        primaryKey: Schema.Boolean,
                        unique: Schema.Boolean,
                        references: Schema.optionalKey(
                          Schema.Struct({ table: Schema.String, columns: Schema.Array(Schema.String) }),
                        ),
                      }),
                    ),
                    primaryKey: Schema.Array(Schema.String),
                    foreignKeys: Schema.Array(
                      Schema.Struct({
                        columns: Schema.Array(Schema.String),
                        table: Schema.String,
                        referencedColumns: Schema.Array(Schema.String),
                        name: Schema.optionalKey(Schema.String),
                        inferred: Schema.Boolean,
                      }),
                    ),
                    uniques: Schema.Array(Schema.Array(Schema.String)),
                    checks: Schema.Array(Schema.String),
                    path: Schema.optionalKey(Schema.String),
                    line: Schema.optionalKey(Schema.Number),
                  }),
                ),
                indexes: Schema.Array(
                  Schema.Struct({
                    name: Schema.String,
                    table: Schema.String,
                    columns: Schema.Array(Schema.String),
                    unique: Schema.Boolean,
                    path: Schema.optionalKey(Schema.String),
                    line: Schema.optionalKey(Schema.Number),
                  }),
                ),
                views: Schema.Array(Schema.String),
                sequences: Schema.Array(Schema.String),
                procedures: Schema.Array(Schema.String),
                triggers: Schema.Array(Schema.String),
                relations: Schema.Array(
                  Schema.Struct({
                    from: Schema.String,
                    to: Schema.String,
                    columns: Schema.Array(Schema.String),
                    referencedColumns: Schema.Array(Schema.String),
                    inferred: Schema.Boolean,
                  }),
                ),
                unsupported: Schema.optionalKey(Schema.Array(Schema.String)),
              }),
            ),
            javaQueries: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({
                  path: Schema.String,
                  line: Schema.Number,
                  kind: Schema.Literals(["jpql", "native", "jdbc", "mybatis"]),
                  sql: Schema.String,
                }),
              ),
            ),
            findings: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({
                  id: Schema.String,
                  severity: Schema.Literals(["critical", "high", "medium", "low", "info"]),
                  category: Schema.Literals(["correctness", "security", "performance", "migration"]),
                  title: Schema.String,
                  detail: Schema.String,
                  evidence: Schema.String,
                  path: Schema.optionalKey(Schema.String),
                  line: Schema.optionalKey(Schema.Number),
                  inferred: Schema.Boolean,
                }),
              ),
            ),
            diagram: Schema.optionalKey(Schema.String),
            unsupported: Schema.optionalKey(Schema.Array(Schema.String)),
            limitations: Schema.optionalKey(Schema.Array(Schema.String)),
            plan: Schema.optionalKey(
              Schema.Struct({
                dialect: Schema.Literals([
                  "oracle",
                  "postgresql",
                  "mysql",
                  "mariadb",
                  "sqlserver",
                  "sqlite",
                  "unknown",
                ]),
                operations: Schema.Array(
                  Schema.Struct({
                    operation: Schema.String,
                    relation: Schema.optionalKey(Schema.String),
                    method: Schema.String,
                    rows: Schema.optionalKey(Schema.Number),
                    cost: Schema.optionalKey(Schema.Number),
                    fullScan: Schema.Boolean,
                  }),
                ),
                findings: Schema.Array(
                  Schema.Struct({
                    id: Schema.String,
                    severity: Schema.Literals(["critical", "high", "medium", "low", "info"]),
                    category: Schema.Literals(["correctness", "security", "performance", "migration"]),
                    title: Schema.String,
                    detail: Schema.String,
                    evidence: Schema.String,
                    path: Schema.optionalKey(Schema.String),
                    line: Schema.optionalKey(Schema.Number),
                    inferred: Schema.Boolean,
                  }),
                ),
                limitations: Schema.Array(Schema.String),
              }),
            ),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("sql_analyze", [location.directory], context))
              const mode = input.mode ?? "review"
              const dialect = input.dialect === undefined ? undefined : (input.dialect as SqlAnalysis.Dialect)
              const plan =
                input.plan === undefined ? undefined : yield* Effect.sync(() => SqlAnalysis.analyzePlan(input.plan!, dialect))
              const analysis =
                input.plan !== undefined && input.sql === undefined && input.path === undefined
                  ? undefined
                  : yield* Effect.sync(() =>
                      SqlAnalysis.analyzeProject({
                        root: location.directory,
                        ...(input.sql === undefined ? {} : { sql: input.sql }),
                        ...(input.path === undefined ? {} : { path: input.path }),
                        ...(dialect === undefined ? {} : { dialect }),
                        ...(input.maxFiles === undefined ? {} : { maxFiles: input.maxFiles }),
                      }),
                    )
              const findings = analysis?.findings ?? []
              const summary =
                analysis === undefined
                  ? [`SQL ${mode}: execution plan only`, "No SQL was executed and no plan was invented."]
                  : [
                      `SQL ${mode} ${analysis.id}: ${analysis.dialect} (${analysis.confidence} confidence)${
                        analysis.truncated ? ", bounded walk truncated" : ""
                      }`,
                      `Files: ${analysis.files.length}; queries: ${analysis.queries.length}; tables: ${analysis.schema.tables.length}; relations: ${analysis.schema.relations.length}; findings: ${analysis.findings.length}`,
                      ...analysis.findings
                        .slice(0, 30)
                        .map(
                          (finding) =>
                            `[${finding.severity}] ${finding.title}${finding.inferred ? " (inferred)" : ""}${finding.path === undefined ? "" : ` — ${finding.path}${finding.line === undefined ? "" : `:${finding.line}`}`}`,
                        ),
                      ...(analysis.unsupported.length === 0
                        ? []
                        : [`Unsupported or partially modelled: ${analysis.unsupported.slice(0, 10).join("; ")}`]),
                      "No SQL was executed, no database was contacted, and no plan or timing was produced.",
                    ]
              const planSummary =
                plan === undefined
                  ? []
                  : [
                      `Plan (${plan.dialect}): ${plan.operations.length} operations, ${plan.findings.length} risks`,
                      ...plan.operations
                        .slice(0, 25)
                        .map(
                          (operation) =>
                            `${operation.operation}${operation.relation === undefined ? "" : ` on ${operation.relation}`}${operation.rows === undefined ? "" : `, rows ${operation.rows}`}${operation.cost === undefined ? "" : `, cost ${operation.cost}`}${operation.fullScan ? ", full scan" : ""}`,
                        ),
                      ...plan.limitations,
                    ]
              return {
                output: {
                  mode,
                  ...(analysis === undefined
                    ? {}
                    : {
                        id: analysis.id,
                        dialect: analysis.dialect,
                        confidence: analysis.confidence,
                        reasons: analysis.reasons,
                        files: analysis.files,
                        truncated: analysis.truncated,
                        queries: analysis.queries,
                        schema: analysis.schema,
                        javaQueries: analysis.javaQueries,
                        findings: analysis.findings,
                        ...(analysis.diagram === undefined ? {} : { diagram: analysis.diagram }),
                        unsupported: analysis.unsupported,
                        limitations: analysis.limitations,
                      }),
                  ...(plan === undefined ? {} : { plan }),
                },
                content: [
                  ...summary,
                  ...planSummary,
                  ...(analysis?.diagram === undefined ? [] : ["", "```mermaid", analysis.diagram, "```"]),
                ].join("\n"),
                metadata: { mode, findings: findings.length, tables: analysis?.schema.tables.length ?? 0 },
              }
            }).pipe(Effect.mapError(failure("Unable to analyze SQL"))),
        })

        editor.add({
          name: "log_analyze",
          options: { namespace, codemode: false },
          description:
            "Analyze supplied application, build or test logs offline and read-only. Parses JSON and common text formats, extracts timestamps, levels, services, correlation/trace/request IDs and Java, JavaScript, TypeScript, Python and Dart stack frames, groups duplicate errors, correlates related lines, redacts credential-shaped values, and returns an evidence-based RCA that separates confirmed facts from hypotheses. Pass text for a log excerpt or path for one authorized log file. Nothing is executed and no source or external log service is read.",
          input: Schema.Struct({
            text: Schema.optionalKey(Schema.String).annotate({ description: "Log text to analyze" }),
            path: Schema.optionalKey(PathInput).annotate({ description: "One authorized log file relative to the project root" }),
            since: Schema.optionalKey(Schema.Number).annotate({ description: "Epoch milliseconds; ignore entries before this time" }),
            until: Schema.optionalKey(Schema.Number).annotate({ description: "Epoch milliseconds; ignore entries after this time" }),
            maxEntries: Schema.optionalKey(Schema.Number).annotate({ description: "Maximum entries to analyze (default 500, max 2000)" }),
          }),
          output: LogAnalysis.Result,
          execute: (input, context) =>
            Effect.gen(function* () {
              if (input.text === undefined && input.path === undefined)
                return yield* new ToolFailure({ message: "Pass log text or one authorized log file path." })
              yield* permission.assert(permissionFor("log_analyze", [input.path ?? "inline-log"], context))
              const target = input.path === undefined ? undefined : yield* access.authorizeRead(input.path, context)
              const text = input.text === undefined ? (target === undefined ? "" : yield* fs.readFileString(target.absolute)) : input.text
              const output = yield* Effect.sync(() =>
                LogDiagnostics.analyze({
                  text: text.slice(0, 2_000_000),
                  ...(input.path === undefined ? {} : { source: input.path }),
                  ...(input.since === undefined ? {} : { since: input.since }),
                  ...(input.until === undefined ? {} : { until: input.until }),
                  ...(input.maxEntries === undefined ? {} : { maxEntries: input.maxEntries }),
                }),
              )
              const lines = [
                `Log analysis: ${output.counts.total} entries, ${output.counts.errors} errors, ${output.counts.warnings} warnings, ${output.counts.groups} groups`,
                ...output.groups
                  .slice(0, 10)
                  .map((group) => `- ${group.id} [${group.level}] ${group.count}x ${group.message} (lines ${group.lines.slice(0, 5).join(", ")})`),
                ...(output.rca === undefined
                  ? ["No error group was found, so no RCA was generated."]
                  : [
                      `RCA: ${output.rca.summary}`,
                      ...output.rca.confirmed.map((fact) => `Confirmed: ${fact}`),
                      ...output.rca.hypotheses.map((hypothesis) => `Hypothesis (${hypothesis.confidence}): ${hypothesis.cause}`),
                      ...output.rca.recommended.map((action) => `Next: ${action}`),
                    ]),
                "No command was executed and no source, configuration or external log service was read.",
              ]
              return {
                output,
                content: lines.join("\n"),
                metadata: { entries: output.counts.total, groups: output.counts.groups, truncated: output.truncated },
              }
            }).pipe(Effect.mapError(failure("Unable to analyze logs"))),
        })

        editor.add({
          name: "get_symbol_context",
          options: { namespace, codemode: false },
          description:
            "Return the source around one symbol's definition, with 1-based line-numbered text. Use it after finding a symbol to verify behavior without reading the whole file. The snippet is bounded and truncated with an explicit marker.",
          input: Schema.Struct({
            name: Schema.String.check(Schema.isMinLength(1, { message: "Name must not be empty" })).annotate({
              description: "Declared symbol name, optionally qualified",
            }),
            path: Schema.optionalKey(PathInput),
            contextLines: Schema.optionalKey(Schema.Number).annotate({
              description: `Lines of surrounding context on each side (default 4, max ${MAX_CONTEXT_LINES})`,
            }),
          }),
          output: Schema.Struct({
            path: Schema.String,
            qualifiedName: Schema.String,
            kind: Schema.Literals(symbolKinds),
            line: Schema.Number,
            endLine: Schema.Number,
            startLine: Schema.Number,
            snippet: Schema.String,
            truncated: Schema.Boolean,
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              const file = input.path
              const lookup = <S extends SymbolSummary>(
                symbols: ReadonlyArray<S>,
                pathOf: (symbol: S) => string,
              ) => {
                const found =
                  symbols.find((item) => item.name === input.name) ?? symbols.find((item) => matchesName(input.name, item))
                return found === undefined ? undefined : { file: pathOf(found), definition: found }
              }
              const symbol =
                file !== undefined
                  ? yield* Effect.gen(function* () {
                      yield* permission.assert(permissionFor("get_symbol_context", [file, input.name], context))
                      const parsed = yield* parseSource(services, context, file)
                      return (
                        lookup(parsed.parsed.symbols, () => parsed.reference) ??
                        `No symbol named "${input.name}" in ${parsed.reference}.`
                      )
                    })
                  : yield* Effect.gen(function* () {
                      yield* permission.assert(permissionFor("get_symbol_context", [input.name], context))
                      const symbols = yield* index.findSymbols({ ...scope(location), query: input.name, limit: 50 })
                      const found = lookup(symbols, (item) => item.filePath)
                      if (found !== undefined) return found
                      const status = yield* index.getIndexStatus(scope(location))
                      return status.indexed
                        ? `No indexed symbol named "${input.name}" was found.`
                        : INDEX_NOTE
                    })
              if (typeof symbol === "string") return yield* new ToolFailure({ message: symbol })

              const target = yield* access.authorizeRead(symbol.file, context)
              const content = yield* fs.readFileString(target.absolute)
              const lines = content.split("\n")
              const padding = Math.min(Math.max(0, Math.trunc(input.contextLines ?? 4)), MAX_CONTEXT_LINES)
              const start = Math.max(1, symbol.definition.line - padding)
              const end = Math.min(lines.length, Math.max(symbol.definition.endLine, symbol.definition.line) + padding)
              const snippet = lines
                .slice(start - 1, end)
                .map((text, offset) => `${start + offset}: ${text}`)
                .join("\n")
              const truncated = snippet.length > MAX_SNIPPET_CHARACTERS
              return {
                path: symbol.file,
                qualifiedName: symbol.definition.qualifiedName,
                kind: symbol.definition.kind,
                line: symbol.definition.line,
                endLine: symbol.definition.endLine,
                startLine: start,
                snippet: truncated ? `${snippet.slice(0, MAX_SNIPPET_CHARACTERS)}\n[truncated]` : snippet,
                truncated,
              }
            }).pipe(
              Effect.map((output) => ({
                output,
                content: `${output.path}:${output.line} ${output.qualifiedName}\n${output.snippet}`,
                metadata: { startLine: output.startLine, truncated: output.truncated },
              })),
              Effect.mapError(failure(`Unable to read the context of ${input.name}`)),
            ),
        })

        editor.add({
          name: "index_project",
          options: { namespace, codemode: false },
          description:
            "Build or refresh the project's Tree-sitter code index so code_find_symbol, code_find_definition, code_find_references, code_find_imports, code_find_react_components, and code_find_spring_endpoints can answer structural queries. Indexing respects ignore rules and sensitive-file exclusions. Use rebuild when stored rows are corrupt; otherwise an incremental pass reuses unchanged files.",
          input: Schema.Struct({
            force: Schema.optionalKey(Schema.Boolean).annotate({ description: "Reparse every file, even unchanged ones" }),
            rebuild: Schema.optionalKey(Schema.Boolean).annotate({
              description: "Delete stored rows first, then index from scratch",
            }),
          }),
          output: Schema.Struct({
            status: Schema.Literals(["failed", "idle", "indexing", "ready", "stale"]),
            filesIndexed: Schema.Number,
            filesSkipped: Schema.Number,
            filesRemoved: Schema.Number,
            filesFailed: Schema.Number,
            symbols: Schema.Number,
            imports: Schema.Number,
            references: Schema.Number,
            durationMilliseconds: Schema.Number,
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("index_project", ["*"], context))
              const run = input.rebuild === true ? index.rebuildIndex : index.indexProject
              return yield* run({
                ...scope(location),
                force: input.force,
                progress: (update) =>
                  context.progress({ filesIndexed: update.filesIndexed, filesTotal: update.filesTotal }),
              })
            }).pipe(
              Effect.map((summary) => ({
                output: {
                  status: summary.status,
                  filesIndexed: summary.filesIndexed,
                  filesSkipped: summary.filesSkipped,
                  filesRemoved: summary.filesRemoved,
                  filesFailed: summary.filesFailed,
                  symbols: summary.symbols,
                  imports: summary.imports,
                  references: summary.references,
                  durationMilliseconds: summary.durationMilliseconds,
                },
                content: `Indexed ${summary.filesIndexed} files (${summary.filesSkipped} skipped, ${summary.filesRemoved} removed, ${summary.filesFailed} failed): ${summary.symbols} symbols, ${summary.imports} imports, ${summary.references} references in ${summary.durationMilliseconds}ms`,
                metadata: { filesIndexed: summary.filesIndexed, symbols: summary.symbols },
              })),
              Effect.mapError(failure("Unable to index the project")),
            ),
        })

        editor.add({
          name: "get_index_status",
          options: { namespace, codemode: false },
          description:
            "Report whether this project's code index is ready, stale, indexing, or missing, with file and symbol counts. Check it before trusting symbol queries, and after code_index_project to confirm completion.",
          input: Schema.Struct({}),
          output: Schema.Struct({
            status: Schema.Literals(["failed", "idle", "indexing", "ready", "stale"]),
            indexed: Schema.Boolean,
            stale: Schema.Boolean,
            requiresRebuild: Schema.Boolean,
            files: Schema.Number,
            symbols: Schema.Number,
            indexVersion: Schema.Number,
            grammarVersion: Schema.String,
            lastIndexed: Schema.optionalKey(Schema.Number),
            error: Schema.optionalKey(Schema.String),
          }),
          execute: (_input, context) =>
            Effect.gen(function* () {
              yield* permission.assert(permissionFor("get_index_status", ["*"], context))
              return yield* index.getIndexStatus(scope(location))
            }).pipe(
              Effect.map((status) => ({
                output: {
                  status: status.status,
                  indexed: status.indexed,
                  stale: status.stale,
                  requiresRebuild: status.requiresRebuild,
                  files: status.files,
                  symbols: status.symbols,
                  indexVersion: status.indexVersion,
                  grammarVersion: status.grammarVersion,
                  ...(status.lastIndexed === undefined ? {} : { lastIndexed: status.lastIndexed }),
                  ...(status.error === undefined ? {} : { error: status.error }),
                },
                content: [
                  `Code index: ${status.status}${status.stale ? " (stale)" : ""} — ${status.files} files, ${status.symbols} symbols`,
                  status.requiresRebuild ? "The index must be rebuilt for the current grammar or index version." : "",
                  status.error ?? "",
                ]
                  .filter((line) => line !== "")
                  .join("\n"),
                metadata: { status: status.status, files: status.files, symbols: status.symbols },
              })),
              Effect.mapError(failure("Unable to read the code index status")),
            ),
        })
      })
      .pipe(Effect.orDie)
  }),
}
