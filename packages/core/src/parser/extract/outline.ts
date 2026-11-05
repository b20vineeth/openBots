export * as Outline from "./outline.js"

import type { Node } from "web-tree-sitter"
import { range, signature } from "../ast.js"
import type {
  CodeImport,
  CodeSymbol,
  ExportStatus,
  FrameworkMetadata,
  LanguageName,
  SymbolKind,
  Visibility,
} from "../symbol.js"

export type ExtractInput = {
  filePath: string
  language: LanguageName
  root: Node
  maxSymbols: number
}

export type ExtractResult = {
  symbols: CodeSymbol[]
  imports: CodeImport[]
  unsupported: string[]
}

export type SymbolInit = {
  node: Node
  /** Declaration node used for the reported range when it differs from `node`. */
  position?: Node
  name: string
  kind: SymbolKind
  parent?: CodeSymbol
  body?: Node | null
  exported?: ExportStatus
  framework?: FrameworkMetadata
  decorators?: string[]
  visibility?: Visibility
  signature?: string
}

export type Builder = ReturnType<typeof create>

export function create(filePath: string, language: LanguageName, maxSymbols: number) {
  const symbols: CodeSymbol[] = []
  // Tree-sitter returns fresh wrappers for the same node, so symbols are keyed
  // by source extent instead of object identity.
  const nodes = new Map<string, CodeSymbol>()
  const ordinals = new Map<string, number>()

  const add = (init: SymbolInit) => {
    if (symbols.length >= maxSymbols) return
    const qualifiedName = init.parent === undefined ? init.name : `${init.parent.qualifiedName}.${init.name}`
    const ordinal = (ordinals.get(qualifiedName) ?? 0) + 1
    ordinals.set(qualifiedName, ordinal)
    const symbol: CodeSymbol = {
      id: `${language}:${filePath}#${qualifiedName}${ordinal === 1 ? "" : `@${ordinal}`}`,
      filePath,
      language,
      name: init.name,
      qualifiedName,
      kind: init.kind,
      ...(init.parent === undefined ? {} : { parentID: init.parent.id }),
      signature: init.signature ?? signature(init.node, init.body),
      visibility: init.visibility ?? "public",
      exported: init.exported ?? "none",
      ...range(init.position ?? init.node),
      imports: [],
      ...(init.decorators === undefined || init.decorators.length === 0 ? {} : { decorators: init.decorators }),
      ...(init.framework === undefined ? {} : { framework: init.framework }),
    }
    symbols.push(symbol)
    nodes.set(nodeKey(init.node), symbol)
    return symbol
  }

  const finish = (input: { root: Node; imports: CodeImport[]; unsupported?: string[] }): ExtractResult => {
    linkImports(input.root, nodes, input.imports)
    return { symbols, imports: input.imports, unsupported: input.unsupported ?? [] }
  }

  return { add, finish }
}

const bindingNodes = new Set([
  "field_identifier",
  "identifier",
  "package_identifier",
  "property_identifier",
  "shorthand_property_identifier",
  "type_identifier",
])

/**
 * Attributes each referenced import to every symbol whose source range contains
 * it. One traversal keeps this linear in file size even for files with many
 * symbols.
 */
function linkImports(root: Node, nodes: Map<string, CodeSymbol>, imports: CodeImport[]) {
  const bindings = new Map<string, string>()
  for (const item of imports) for (const name of item.names) bindings.set(name, item.specifier)
  if (bindings.size === 0) return

  const used = new Map<CodeSymbol, Set<string>>()
  const stack: CodeSymbol[] = []
  walkStacked(root, nodes, stack, (node, active) => {
    if (!bindingNodes.has(node.type)) return
    const specifier = bindings.get(node.text)
    if (specifier === undefined) return
    for (const symbol of active) {
      const values = used.get(symbol) ?? new Set<string>()
      values.add(specifier)
      used.set(symbol, values)
    }
  })
  for (const [symbol, values] of used) symbol.imports = [...values].sort()
}

function nodeKey(node: Node) {
  return `${node.type}:${node.startIndex}:${node.endIndex}`
}

function walkStacked(
  node: Node,
  nodes: Map<string, CodeSymbol>,
  stack: CodeSymbol[],
  visit: (node: Node, active: CodeSymbol[]) => void,
) {
  const symbol = nodes.get(nodeKey(node))
  if (symbol !== undefined) stack.push(symbol)
  visit(node, stack)
  for (let index = 0; index < node.namedChildCount; index++) {
    const child = node.namedChild(index)
    if (child !== null) walkStacked(child, nodes, stack, visit)
  }
  if (symbol !== undefined) stack.pop()
}
