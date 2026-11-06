export * as CodeSymbols from "./symbol.js"

export type LanguageName = "go" | "java" | "javascript" | "python" | "sql" | "tsx" | "typescript"

export const supportedLanguages = ["go", "java", "javascript", "python", "sql", "tsx", "typescript"] as const

export const symbolKinds = [
  "annotation",
  "class",
  "component",
  "constant",
  "constructor",
  "enum",
  "field",
  "function",
  "hook",
  "index",
  "interface",
  "method",
  "namespace",
  "package",
  "procedure",
  "query",
  "record",
  "schema",
  "struct",
  "table",
  "trigger",
  "type",
  "variable",
  "view",
] as const

export type SymbolKind = (typeof symbolKinds)[number]

/**
 * Language visibility. Java and TypeScript report their own modifiers, Go
 * reports package visibility for lowercase identifiers, and Python reports
 * privacy for leading underscores.
 */
export type Visibility = "package" | "private" | "protected" | "public"

/**
 * Module export status. This is meaningful for JavaScript, TypeScript, and Go
 * (capitalized package-level identifiers); other languages report `none`.
 */
export type ExportStatus = "default" | "named" | "none"

export type SpringEndpoint = {
  annotation: string
  httpMethod: string
  /** Undefined when the route depends on a constant or expression the parser cannot resolve. */
  path: string | undefined
  resolved: boolean
}

export type ReactFramework = {
  framework: "react"
  role: "component" | "context" | "custom-hook" | "handler" | "props"
  /** How a component was declared. */
  component?: "arrow" | "class" | "function"
  props?: string[]
  hooks?: string[]
  elements?: string[]
  routes?: string[]
  routerHooks?: string[]
  provider?: boolean
  consumer?: boolean
}

export type SpringFramework = {
  framework: "spring-boot"
  role: "component" | "configuration" | "controller" | "handler" | "repository" | "rest-controller" | "service"
  mappings?: string[]
  /** False when the class-level mapping came from an unresolved constant. */
  mappingsResolved?: boolean
  endpoints?: SpringEndpoint[]
  transactional?: boolean
  injected?: string[]
}

export type FrameworkMetadata = ReactFramework | SpringFramework

/**
 * A declaration with a stable identity for incremental indexing.
 *
 * `id` is derived from the language, file path, and qualified name rather than
 * from source offsets, so unrelated edits above a symbol do not change it. Two
 * declarations that share a qualified name (Java overloads, for example) get a
 * deterministic `@n` suffix in document order.
 */
export type CodeSymbol = {
  id: string
  filePath: string
  language: LanguageName
  name: string
  qualifiedName: string
  kind: SymbolKind
  parentID?: string
  signature: string
  visibility: Visibility
  exported: ExportStatus
  /** User-visible, one-based coordinates converted from Tree-sitter's zero-based positions. */
  line: number
  column: number
  endLine: number
  endColumn: number
  decorators?: string[]
  framework?: FrameworkMetadata
  /** Import specifiers referenced anywhere inside this symbol. */
  imports: string[]
}

export type CodeImport = {
  specifier: string
  kind: "export-from" | "import" | "require"
  /** Local binding names introduced by this import, used to link symbol references. */
  names: string[]
  /** Local-to-imported name pairs, used to resolve aliased references. */
  bindings?: { local: string; imported: string }[]
  line: number
  column: number
}

export const referenceKinds = [
  "annotation",
  "call",
  "decorator",
  "extends",
  "implements",
  "instantiation",
  "jsx",
  "type",
] as const

export type ReferenceKind = (typeof referenceKinds)[number]

/**
 * A reference candidate extracted from syntax. `specifier` is set only when the
 * name came from an import binding, so name matches alone are never treated as
 * resolved references. `member` is the accessed member for a qualified use such
 * as `service.find` or `Context.Provider`.
 */
export type CodeReference = {
  name: string
  member?: string
  kind: ReferenceKind
  specifier?: string
  /** True when `name` imports a module (namespace import or Go package). */
  namespace?: boolean
  line: number
  column: number
  endLine: number
  endColumn: number
  /** Qualified name of the innermost declaration containing this reference. */
  enclosing?: string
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
  /** Reference candidates; resolution against the project happens in the index. */
  references: CodeReference[]
  diagnostics: ParseDiagnostic[]
  /** Constructs the bundled grammar cannot represent, reported instead of guessed. */
  unsupported: string[]
}
