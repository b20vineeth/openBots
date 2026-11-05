export * as Ast from "./ast.js"

import type { Node } from "web-tree-sitter"
import type { Visibility } from "./symbol.js"

export function named(node: Node) {
  const children: Node[] = []
  for (let index = 0; index < node.namedChildCount; index++) {
    const child = node.namedChild(index)
    if (child !== null) children.push(child)
  }
  return children
}

export function walk(node: Node, visit: (node: Node) => void) {
  visit(node)
  for (let index = 0; index < node.namedChildCount; index++) {
    const child = node.namedChild(index)
    if (child !== null) walk(child, visit)
  }
}

export function collapse(value: string) {
  return value.replace(/\s+/g, " ").trim()
}

export function unquote(value: string | undefined) {
  if (value === undefined) return
  const quote = value[0]
  if ((quote === '"' || quote === "'" || quote === "`") && value.at(-1) === quote) return value.slice(1, -1)
  return value
}

export function range(node: Node) {
  return {
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
    endLine: node.endPosition.row + 1,
    endColumn: node.endPosition.column + 1,
  }
}

/**
 * Declaration header without the body. Passing the body node keeps annotation
 * lines and comments out of the signature for languages that attach them to the
 * declaration node.
 */
export function signature(node: Node, body?: Node | null) {
  if (body === undefined || body === null) return collapse(node.text.split("\n")[0] ?? "").slice(0, 200)
  const header = node.text.slice(0, Math.max(0, body.startIndex - node.startIndex))
  return collapse(header)
    .replace(/[{:=]$/, "")
    .trim()
    .slice(0, 200)
}

export function visibilityFromModifiers(modifiers: Node | null, fallback: Visibility = "public"): Visibility {
  if (modifiers === null) return fallback
  const text = modifiers.text
  if (/\bprivate\b/.test(text)) return "private"
  if (/\bprotected\b/.test(text)) return "protected"
  if (/\bpublic\b/.test(text)) return "public"
  return fallback
}

export function modifiersOf(node: Node) {
  return named(node).find((child) => child.type === "modifiers") ?? null
}

export function annotationsOf(modifiers: Node | null) {
  if (modifiers === null) return []
  return named(modifiers).filter((node) => node.type === "annotation" || node.type === "marker_annotation")
}

export function annotationName(annotation: Node) {
  return annotation.childForFieldName("name")?.text
}

export function hasJsx(node: Node) {
  let found = false
  walk(node, (child) => {
    if (child.type === "jsx_element" || child.type === "jsx_self_closing_element" || child.type === "jsx_fragment")
      found = true
  })
  return found
}
