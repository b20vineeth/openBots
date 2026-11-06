export * as PythonExtract from "./python.js"

import type { Node } from "web-tree-sitter"
import { collapse, named, signature } from "../ast.js"
import type { CodeImport, CodeSymbol, SymbolKind } from "../symbol.js"
import { create, type ExtractInput, type ExtractResult } from "./outline.js"

export function extract(input: ExtractInput): ExtractResult {
  const outline = create(input.filePath, "python", input.maxSymbols)
  const imports: CodeImport[] = []
  for (const node of named(input.root)) {
    if (node.type === "import_statement") imports.push(...imported(node))
    else if (node.type === "import_from_statement") imports.push(importedFrom(node))
    else visit(node, undefined)
  }
  return outline.finish({ root: input.root, imports })

  function visit(node: Node, parent: CodeSymbol | undefined) {
    if (node.type === "decorated_definition") {
      const decorators = named(node)
        .filter((child) => child.type === "decorator")
        .map((child) => collapse(child.text))
      const definition = node.childForFieldName("definition")
      if (definition !== null) declare(definition, parent, decorators)
      return
    }
    declare(node, parent, [])
  }

  function declare(node: Node, parent: CodeSymbol | undefined, decorators: string[]) {
    if (node.type === "class_definition") {
      const name = node.childForFieldName("name")?.text
      if (name === undefined) return
      const body = node.childForFieldName("body")
      const symbol = outline.add({
        node: decorators.length === 0 ? node : (node.parent ?? node),
        name,
        kind: "class",
        parent,
        body,
        signature: signature(node, body),
        decorators,
        visibility: name.startsWith("_") ? "private" : "public",
      })
      if (symbol === undefined || body === null) return
      for (const child of named(body)) visit(child, symbol)
      return
    }
    if (node.type !== "function_definition") return
    const name = node.childForFieldName("name")?.text
    if (name === undefined) return
    const kind: SymbolKind = parent?.kind === "class" ? "method" : "function"
    const body = node.childForFieldName("body")
    const symbol = outline.add({
      node: decorators.length === 0 ? node : (node.parent ?? node),
      name,
      kind,
      parent,
      body,
      signature: signature(node, body),
      decorators,
      visibility: name.startsWith("_") ? "private" : "public",
    })
    if (symbol === undefined || body === null) return
    for (const child of named(body)) visit(child, symbol)
  }
}

function imported(node: Node) {
  const line = node.startPosition.row + 1
  const column = node.startPosition.column + 1
  return named(node).flatMap((child): CodeImport[] => {
    if (child.type === "dotted_name") {
      const local = child.text.split(".")[0] ?? child.text
      return [
        {
          specifier: child.text,
          kind: "import",
          names: [local],
          line,
          column,
        },
      ]
    }
    if (child.type === "aliased_import") {
      const specifier = child.childForFieldName("name")?.text
      const alias = child.childForFieldName("alias")?.text
      if (specifier === undefined) return []
      const local = alias ?? specifier.split(".")[0] ?? specifier
      return [
        {
          specifier,
          kind: "import",
          names: [local],
          ...(alias === undefined ? {} : { bindings: [{ local, imported: "*" }] }),
          line,
          column,
        },
      ]
    }
    return []
  })
}

function importedFrom(node: Node): CodeImport {
  const module = node.childForFieldName("module_name")
  const specifier = module?.text ?? ""
  const names = named(node)
    .filter((child) => child.startIndex !== module?.startIndex && child.type !== "relative_import")
    .flatMap((child) => {
      if (child.type === "dotted_name") return [child.text.split(".")[0] ?? child.text]
      if (child.type === "aliased_import")
        return [child.childForFieldName("alias")?.text ?? child.childForFieldName("name")?.text ?? ""]
      return []
    })
    .filter((name) => name !== "")
  const bindings = named(node)
    .filter((child) => child.startIndex !== module?.startIndex && child.type === "aliased_import")
    .flatMap((child) => {
      const imported = child.childForFieldName("name")?.text
      const local = child.childForFieldName("alias")?.text
      return imported === undefined || local === undefined ? [] : [{ local, imported }]
    })
  return {
    specifier,
    kind: "import",
    names,
    ...(bindings.length === 0 ? {} : { bindings }),
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
  }
}
