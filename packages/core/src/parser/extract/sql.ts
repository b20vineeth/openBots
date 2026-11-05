export * as SqlExtract from "./sql.js"

import type { Node } from "web-tree-sitter"
import { collapse, named, unquote, walk } from "../ast.js"
import type { CodeImport, SymbolKind } from "../symbol.js"
import { create, type ExtractInput, type ExtractResult } from "./outline.js"

const createKinds: Record<string, SymbolKind> = {
  create_index: "index",
  create_schema: "schema",
  create_table: "table",
  create_trigger: "trigger",
  create_type: "type",
  create_view: "view",
}

// The bundled grammar is PostgreSQL-flavoured. MySQL and T-SQL statements it
// cannot represent surface as ERROR nodes and are reported through
// `ParsedFile.unsupported` instead of being guessed at or silently dropped.
// Constructs recognised so far:
const dialectMarkers: { marker: string; message: string }[] = [
  { marker: "AUTO_INCREMENT", message: "AUTO_INCREMENT is a MySQL-only column attribute" },
  { marker: "CREATE EXTENSION", message: "CREATE EXTENSION is not supported by the bundled grammar" },
  { marker: "CREATE PROCEDURE", message: "CREATE PROCEDURE is not supported by the bundled grammar" },
  { marker: "DELIMITER", message: "DELIMITER is a MySQL client directive and is not SQL" },
  { marker: "ENGINE=", message: "ENGINE= is a MySQL table option" },
  { marker: "ON CONFLICT", message: "ON CONFLICT is not supported by the bundled grammar" },
]

export function extract(input: ExtractInput): ExtractResult {
  const outline = create(input.filePath, "sql", input.maxSymbols)
  const imports: CodeImport[] = []

  for (const node of named(input.root)) {
    if (node.type !== "statement") continue
    const statement = named(node)[0]
    if (statement === undefined) continue
    const kind = createKinds[statement.type]
    if (kind !== undefined) {
      const name = objectName(statement)
      if (name !== undefined) outline.add({ node: statement, name, kind })
      continue
    }
    if (statement.type === "create_function") {
      const name = objectName(statement)
      if (name !== undefined) outline.add({ node: statement, name, kind: "function" })
      continue
    }
    if (statement.type === "select" || statement.type === "with")
      outline.add({ node: statement, name: "query", kind: "query", signature: collapse(statement.text).slice(0, 120) })
  }

  return outline.finish({ root: input.root, imports, unsupported: unsupportedConstructs(input.root) })
}

function objectName(node: Node) {
  const reference = named(node).find((child) => child.type === "object_reference")
  const name = reference?.childForFieldName("name")?.text ?? reference?.text
  if (name !== undefined) return unquote(name)
  return named(node).find((child) => child.type === "identifier")?.text
}

function unsupportedConstructs(root: Node) {
  const found = new Set<string>()
  walk(root, (node) => {
    if (node.type !== "ERROR" && !node.isMissing) return
    const text = collapse(node.text).toUpperCase()
    if (text === "") return
    for (const { marker, message } of dialectMarkers) if (text.includes(marker)) found.add(message)
  })
  return [...found].sort()
}
