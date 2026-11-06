/**
 * Reference-candidate extraction.
 *
 * This layer records what the syntax says, not what it resolves to. A candidate
 * carries the name used and, when that name came from an import, the module
 * specifier and the imported name. Resolution against project declarations
 * happens in the code index, so a same-named symbol is never enough on its own.
 *
 * Language coverage is deliberately narrow and documented:
 * - Java: type uses in fields, parameters, returns, heritage, annotations,
 *   `new`, and method calls whose receiver type is declared in the file.
 * - JavaScript/TypeScript: calls, `new`, JSX elements, heritage, decorators, and
 *   imported aliases. Bare value identifiers are not recorded.
 * - Python: calls through imported names, module attributes, class bases, and
 *   decorators. Calls on untyped local receivers are not recorded.
 * - Go: calls through imported package selectors, local calls, and composite
 *   literals.
 */
export * as CodeReference from "./reference.js"
export type { CodeReference as Reference }

import path from "node:path"
import type { Node } from "web-tree-sitter"
import { annotationName, named, walk } from "./ast.js"
import type { CodeImport, CodeReference, CodeSymbol, LanguageName, ReferenceKind } from "./symbol.js"

type Input = {
  readonly language: LanguageName
  readonly root: Node
  readonly imports: readonly CodeImport[]
  readonly symbols: readonly CodeSymbol[]
}

type Draft = Omit<CodeReference, "enclosing">

export function collect(input: Input) {
  const drafts =
    input.language === "java"
      ? java(input)
      : input.language === "python"
        ? python(input)
        : input.language === "go"
          ? go(input)
          : javascript(input)
  return drafts.map((draft) => ({ ...draft, ...enclosingOf(input.symbols, draft.line) }))
}

function enclosingOf(symbols: readonly CodeSymbol[], line: number) {
  const owner = symbols
    .filter((symbol) => symbol.line <= line && symbol.endLine >= line)
    .sort((left, right) => left.endLine - left.line - (right.endLine - right.line))[0]
  return owner === undefined ? {} : { enclosing: owner.qualifiedName }
}

function site(node: Node, name: string, kind: ReferenceKind, extra: Partial<Draft> = {}): Draft {
  return {
    name,
    kind,
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
    endLine: node.endPosition.row + 1,
    endColumn: node.endPosition.column + 1,
    ...extra,
  }
}

/** Local name to its imported name and module, from recorded import bindings. */
function importedBy(imports: readonly CodeImport[]) {
  const bindings = new Map<string, { imported: string; specifier: string }>()
  for (const item of imports) {
    if (item.bindings !== undefined)
      for (const binding of item.bindings)
        bindings.set(binding.local, { imported: binding.imported, specifier: item.specifier })
    // A plain import has no alias row, but its specifier is still what makes
    // the reference resolvable across files.
    for (const name of item.names)
      if (!bindings.has(name)) bindings.set(name, { imported: name, specifier: item.specifier })
  }
  return bindings
}

function baseType(value: string) {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/\[\]/g, "")
    .replace(/\?/g, "")
    .trim()
    .split(".")
    .at(-1)
    ?.trim()
}

// ---------------------------------------------------------------------------
// Java
// ---------------------------------------------------------------------------

function java(input: Input): Draft[] {
  const imports = importedBy(input.imports)
  const types = new Map<string, string>()
  const drafts: Draft[] = []

  walk(input.root, (node) => {
    if (node.type === "field_declaration" || node.type === "local_variable_declaration") {
      const type = node.childForFieldName("type")?.text
      if (type === undefined) return
      const base = baseType(type)
      if (base === undefined) return
      for (const declarator of named(node).filter((child) => child.type === "variable_declarator")) {
        const name = declarator.childForFieldName("name")?.text
        if (name !== undefined) types.set(name, base)
      }
      drafts.push(site(node, base, "type", specifierOf(imports, base)))
      return
    }
    if (node.type === "formal_parameter") {
      const type = node.childForFieldName("type")?.text
      const name = node.childForFieldName("name")?.text
      if (type === undefined) return
      const base = baseType(type)
      if (base === undefined) return
      if (name !== undefined) types.set(name, base)
      drafts.push(site(node, base, "type", specifierOf(imports, base)))
      return
    }
    if (node.type === "method_declaration") {
      const type = node.childForFieldName("type")?.text
      const base = type === undefined ? undefined : baseType(type)
      if (base !== undefined && base !== "void") drafts.push(site(node, base, "type", specifierOf(imports, base)))
      return
    }
    if (node.type === "superclass" || node.type === "super_interfaces") {
      const names = new Set<string>()
      walk(node, (child) => {
        if (child.type === "type_identifier") names.add(child.text)
      })
      for (const name of names) drafts.push(site(node, name, node.type === "superclass" ? "extends" : "implements", specifierOf(imports, name)))
      return
    }
    if (node.type === "annotation" || node.type === "marker_annotation") {
      const name = annotationName(node)
      if (name !== undefined) drafts.push(site(node, name, "annotation", specifierOf(imports, name)))
      return
    }
    if (node.type === "object_creation_expression") {
      const type = node.childForFieldName("type")?.text
      const base = type === undefined ? undefined : baseType(type)
      if (base !== undefined) drafts.push(site(node, base, "instantiation", specifierOf(imports, base)))
      return
    }
    if (node.type !== "method_invocation") return
    const method = node.childForFieldName("name")?.text
    if (method === undefined) return
    const object = node.childForFieldName("object")
    const receiver = object === null ? undefined : receiverType(object, types)
    if (receiver === undefined) {
      drafts.push(site(node, method, "call"))
      return
    }
    drafts.push(site(node, receiver, "call", { member: method, ...specifierOf(imports, receiver) }))
  })

  return drafts
}

function receiverType(node: Node, types: Map<string, string>) {
  if (node.type === "identifier") return types.get(node.text) ?? (/^[A-Z]/.test(node.text) ? node.text : undefined)
  if (node.type === "field_access") {
    const field = node.childForFieldName("field")?.text
    return field === undefined ? undefined : types.get(field)
  }
  return undefined
}

function specifierOf(imports: Map<string, { imported: string; specifier: string }>, name: string) {
  const binding = imports.get(name)
  return binding === undefined ? {} : { specifier: binding.specifier }
}

// ---------------------------------------------------------------------------
// JavaScript / TypeScript / JSX / TSX
// ---------------------------------------------------------------------------

function javascript(input: Input): Draft[] {
  const imports = importedBy(input.imports)
  const types = new Map<string, string>()
  const drafts: Draft[] = []

  // A typed receiver is the only reliable link from `service.find()` to the
  // declaring class, so collect annotations before visiting calls.
  walk(input.root, (node) => {
    if (node.type === "required_parameter" || node.type === "optional_parameter") {
      const pattern = node.childForFieldName("pattern")
      const type = node.childForFieldName("type")
      if (pattern?.type === "identifier" && type !== null) {
        const base = baseType(type.text.replace(/^:\s*/, ""))
        if (base !== undefined) types.set(pattern.text, base)
      }
      return
    }
    if (node.type === "variable_declarator" || node.type === "public_field_definition") {
      const name = node.childForFieldName("name")
      const type = node.childForFieldName("type")
      if (name !== null && name !== undefined && type !== null) {
        const base = baseType(type.text.replace(/^:\s*/, ""))
        if (base !== undefined) types.set(name.text, base)
      }
    }
  })

  walk(input.root, (node) => {
    if (node.type === "call_expression") {
      const fn = node.childForFieldName("function")
      if (fn === null) return
      drafts.push(...callTarget(fn, imports, types, "call", node))
      return
    }
    if (node.type === "new_expression") {
      const constructor = node.childForFieldName("constructor")
      if (constructor === null) return
      drafts.push(...callTarget(constructor, imports, types, "instantiation", node))
      return
    }
    if (node.type === "jsx_opening_element" || node.type === "jsx_self_closing_element") {
      const name = node.childForFieldName("name")
      if (name === null) return
      if (name.type === "identifier") {
        const binding = imports.get(name.text)
        drafts.push(
          site(node, binding?.imported ?? name.text, "jsx", binding === undefined ? {} : { specifier: binding.specifier }),
        )
        return
      }
      if (name.type === "member_expression") {
        const object = name.childForFieldName("object")?.text
        const property = name.childForFieldName("property")?.text
        if (object === undefined || property === undefined) return
        const binding = imports.get(object)
        drafts.push(
          site(node, binding?.imported ?? object, "jsx", {
            member: property,
            ...(binding === undefined ? {} : { specifier: binding.specifier }),
          }),
        )
      }
      return
    }
    if (node.type === "class_heritage") {
      walk(node, (child) => {
        if (child.type !== "identifier" && child.type !== "type_identifier") return
        if (child.parent?.type === "member_expression") return
        const binding = imports.get(child.text)
        drafts.push(
          site(child, binding?.imported ?? child.text, "extends", binding === undefined ? {} : { specifier: binding.specifier }),
        )
      })
      return
    }
    if (node.type === "decorator") {
      const identifier = named(node).find((child) => child.type === "identifier")
      if (identifier === undefined) return
      const binding = imports.get(identifier.text)
      drafts.push(
        site(node, binding?.imported ?? identifier.text, "decorator", binding === undefined ? {} : { specifier: binding.specifier }),
      )
    }
  })

  return drafts
}

function callTarget(
  node: Node,
  imports: ReturnType<typeof importedBy>,
  types: ReadonlyMap<string, string>,
  kind: ReferenceKind,
  position: Node,
) {
  if (node.type === "identifier") {
    const binding = imports.get(node.text)
    return [
      site(position, binding?.imported ?? node.text, kind, binding === undefined ? {} : { specifier: binding.specifier }),
    ]
  }
  if (node.type !== "member_expression") return []
  const object = node.childForFieldName("object")?.text
  const property = node.childForFieldName("property")?.text
  if (object === undefined || property === undefined) return []
  const binding = imports.get(object)
  if (binding === undefined) {
    const declared = types.get(object)
    if (declared === undefined) return []
    const declaredBinding = imports.get(declared)
    return [
      site(position, declared, kind, {
        member: property,
        ...(declaredBinding === undefined ? {} : { specifier: declaredBinding.specifier }),
      }),
    ]
  }
  if (binding.imported === "*") return [site(position, property, kind, { specifier: binding.specifier, namespace: true })]
  return [site(position, binding.imported, kind, { member: property, specifier: binding.specifier })]
}

// ---------------------------------------------------------------------------
// Python
// ---------------------------------------------------------------------------

function python(input: Input): Draft[] {
  const imports = importedBy(input.imports)
  const drafts: Draft[] = []

  walk(input.root, (node) => {
    if (node.type === "call") {
      const fn = node.childForFieldName("function")
      if (fn === null) return
      if (fn.type === "identifier") {
        const binding = imports.get(fn.text)
        drafts.push(
          site(node, binding?.imported ?? fn.text, "call", binding === undefined ? {} : { specifier: binding.specifier }),
        )
        return
      }
      if (fn.type !== "attribute") return
      const object = fn.childForFieldName("object")?.text
      const attribute = fn.childForFieldName("attribute")?.text
      if (object === undefined || attribute === undefined) return
      const binding = imports.get(object)
      if (binding === undefined) return
      if (binding.imported === "*")
        return void drafts.push(site(node, attribute, "call", { specifier: binding.specifier, namespace: true }))
      drafts.push(site(node, binding.imported, "call", { member: attribute, specifier: binding.specifier }))
      return
    }
    if (node.type === "class_definition") {
      const bases = node.childForFieldName("superclasses")
      if (bases === null) return
      for (const base of named(bases)) {
        if (base.type !== "identifier") continue
        const binding = imports.get(base.text)
        drafts.push(
          site(base, binding?.imported ?? base.text, "extends", binding === undefined ? {} : { specifier: binding.specifier }),
        )
      }
      return
    }
    if (node.type !== "decorator") return
    const target = named(node)[0]
    const identifier = target?.type === "identifier" ? target : named(target ?? node).find((child) => child.type === "identifier")
    if (identifier === undefined) return
    const binding = imports.get(identifier.text)
    drafts.push(
      site(node, binding?.imported ?? identifier.text, "decorator", binding === undefined ? {} : { specifier: binding.specifier }),
    )
  })

  return drafts
}

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------

function go(input: Input): Draft[] {
  const imports = importedBy(input.imports)
  const drafts: Draft[] = []

  walk(input.root, (node) => {
    if (node.type === "call_expression") {
      const fn = node.childForFieldName("function")
      if (fn === null) return
      if (fn.type === "identifier") {
        drafts.push(site(node, fn.text, "call"))
        return
      }
      if (fn.type !== "selector_expression") return
      const operand = fn.childForFieldName("operand")?.text
      const field = fn.childForFieldName("field")?.text
      if (operand === undefined || field === undefined) return
      const binding = imports.get(operand)
      if (binding === undefined) return
      drafts.push(site(node, field, "call", { specifier: binding.specifier, namespace: true }))
      return
    }
    if (node.type !== "composite_literal") return
    const type = node.childForFieldName("type")
    if (type === null) return
    const name = type.type === "type_identifier" ? type.text : type.childForFieldName("name")?.text
    if (name !== undefined) drafts.push(site(node, name, "instantiation"))
  })

  return drafts
}

/** Project-relative POSIX path helper shared with the index. */
export function referenceId(input: { path: string; name: string; kind: string; line: number; column: number }) {
  return `${input.path}:${input.line}:${input.column}:${input.kind}:${input.name}`
}

/** Guards against a future extractor emitting absolute paths into the index. */
export function insideProject(directory: string, file: string) {
  const relative = path.relative(directory, file)
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))
}
