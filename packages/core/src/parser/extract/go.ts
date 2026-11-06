export * as GoExtract from "./go.js"

import type { Node } from "web-tree-sitter"
import { named, unquote } from "../ast.js"
import type { CodeImport, CodeSymbol, ExportStatus, SymbolKind, Visibility } from "../symbol.js"
import { create, type ExtractInput, type ExtractResult } from "./outline.js"

export function extract(input: ExtractInput): ExtractResult {
  const outline = create(input.filePath, "go", input.maxSymbols)
  const imports: CodeImport[] = []
  const types = new Map<string, CodeSymbol>()

  for (const node of named(input.root)) {
    if (node.type === "package_clause") {
      const name = named(node).find((child) => child.type === "package_identifier")?.text
      if (name !== undefined) outline.add({ node, name, kind: "package", visibility: "public" })
      continue
    }
    if (node.type === "import_declaration") {
      imports.push(...importSpecifiers(node))
      continue
    }
    if (node.type === "type_declaration") {
      for (const spec of named(node).filter((child) => child.type === "type_spec")) {
        const name = spec.childForFieldName("name")?.text
        if (name === undefined) continue
        const type = spec.childForFieldName("type")
        const kind: SymbolKind =
          type?.type === "struct_type" ? "struct" : type?.type === "interface_type" ? "interface" : "type"
        const symbol = outline.add({
          node: spec,
          name,
          kind,
          body: type,
          visibility: visibilityOf(name),
          exported: exportOf(name),
        })
        if (symbol !== undefined) types.set(name, symbol)
      }
    }
  }

  for (const node of named(input.root)) {
    if (node.type === "function_declaration") {
      const name = node.childForFieldName("name")?.text
      if (name === undefined) continue
      outline.add({
        node,
        name,
        kind: "function",
        body: node.childForFieldName("body"),
        visibility: visibilityOf(name),
        exported: exportOf(name),
      })
      continue
    }
    if (node.type !== "method_declaration") continue
    const name = node.childForFieldName("name")?.text
    if (name === undefined) continue
    const receiver = receiverType(node)
    outline.add({
      node,
      name,
      kind: "method",
      parent: receiver === undefined ? undefined : types.get(receiver),
      body: node.childForFieldName("body"),
      visibility: visibilityOf(name),
      exported: exportOf(name),
    })
  }

  return outline.finish({ root: input.root, imports })
}

function visibilityOf(name: string): Visibility {
  return /^[A-Z]/.test(name) ? "public" : "package"
}

function exportOf(name: string): ExportStatus {
  return /^[A-Z]/.test(name) ? "named" : "none"
}

function receiverType(node: Node) {
  const receiver = node.childForFieldName("receiver")
  if (receiver === null) return
  const parameter = named(receiver).find((child) => child.type === "parameter_declaration")
  const text = parameter?.childForFieldName("type")?.text
  if (text === undefined) return
  return text.replace(/^\*/, "").replace(/^.*\./, "")
}

function importSpecifiers(node: Node): CodeImport[] {
  const entries = named(node).flatMap((child) => (child.type === "import_spec_list" ? named(child) : [child]))
  return entries.flatMap((child): CodeImport[] => {
    const line = child.startPosition.row + 1
    if (child.type === "import_spec") {
      const specifier = unquote(child.childForFieldName("path")?.text)
      if (specifier === undefined) return []
      const local = packageName(child, specifier)
      return [
        {
          specifier,
          kind: "import",
          names: [local],
          line,
          column: child.startPosition.column + 1,
        },
      ]
    }
    if (child.type === "interpreted_string_literal" || child.type === "raw_string_literal") {
      const specifier = unquote(child.text)
      if (specifier === undefined) return []
      const local = specifier.split("/").at(-1) ?? specifier
      return [
        {
          specifier,
          kind: "import",
          names: [local],
          line,
          column: child.startPosition.column + 1,
        },
      ]
    }
    return []
  })
}

function packageName(spec: Node, specifier: string) {
  const alias = named(spec).find((child) => child.type === "package_identifier")?.text
  return alias ?? specifier.split("/").at(-1) ?? specifier
}
