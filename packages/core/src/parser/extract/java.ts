/**
 * Java outline extraction with Spring Boot framework metadata.
 *
 * Spring detection uses only declarations in the parsed file:
 * - The class stereotype annotation (`@Controller`, `@RestController`,
 *   `@Service`, `@Repository`, `@Component`, `@Configuration`) selects the
 *   reported role; everything else stays framework-free Java.
 * - Routes come from string literals on `@RequestMapping`, `@GetMapping`,
 *   `@PostMapping`, `@PutMapping`, `@PatchMapping`, and `@DeleteMapping`. A
 *   class-level `@RequestMapping` is prefixed to each method-level route.
 * - `@RequestMapping` without a `method` attribute reports httpMethod `ANY`.
 * - Values built from constants, field accesses, or other expressions are never
 *   expanded: the endpoint reports `resolved: false` and no `path`.
 * - Injection is inferred from constructor parameters and `@Autowired` fields.
 *
 * Known limits: composed or meta-annotations, `@FeignClient` interfaces,
 * WebFlux functional routes, and XML/property-configured mappings are not
 * followed, so a custom stereotype annotation reports no role. Multiple
 * class-level paths multiply method-level paths, matching Spring's semantics but
 * producing one endpoint per combination.
 */
export * as JavaExtract from "./java.js"

import type { Node } from "web-tree-sitter"
import { annotationName, annotationsOf, modifiersOf, named, unquote, visibilityFromModifiers, walk } from "../ast.js"
import type { CodeImport, CodeSymbol, SpringEndpoint, SpringFramework, SymbolKind } from "../symbol.js"
import { create, type Builder, type ExtractInput, type ExtractResult } from "./outline.js"

const typeKinds: Record<string, SymbolKind> = {
  annotation_type_declaration: "annotation",
  class_declaration: "class",
  enum_declaration: "enum",
  interface_declaration: "interface",
  record_declaration: "record",
}

const springRoles: Record<string, SpringFramework["role"]> = {
  Component: "component",
  Configuration: "configuration",
  Controller: "controller",
  Repository: "repository",
  RestController: "rest-controller",
  Service: "service",
}

const mappingAnnotations: Record<string, string[]> = {
  DeleteMapping: ["DELETE"],
  GetMapping: ["GET"],
  PatchMapping: ["PATCH"],
  PostMapping: ["POST"],
  PutMapping: ["PUT"],
  RequestMapping: [],
}

type Composed = {
  readonly role?: SpringFramework["role"]
  readonly mapped: boolean
  readonly mappings: string[]
  readonly mappingsResolved: boolean
  readonly methods: string[]
  readonly transactional: boolean
}

type SpringContext = {
  readonly constants: Map<string, string>
  readonly composed: Map<string, Composed>
}

export function extract(input: ExtractInput): ExtractResult {
  const outline = create(input.filePath, "java", input.maxSymbols)
  const imports: CodeImport[] = []
  const constants = stringConstants(input.root)
  const context = { constants, composed: composedAnnotations(input.root, constants) }
  for (const node of named(input.root)) {
    if (node.type === "import_declaration") imports.push(importOf(node))
    else if (typeKinds[node.type] !== undefined) declareType(node, undefined, outline, context)
  }
  return outline.finish({ root: input.root, imports })
}

function importOf(node: Node) {
  const specifier = node.text
    .replace(/^import\s+/, "")
    .replace(/^static\s+/, "")
    .replace(/;$/, "")
    .trim()
  const names = specifier.includes("*") ? [] : [specifier.split(".").at(-1) ?? ""]
  return {
    specifier,
    kind: "import" as const,
    names: names.filter((name) => name !== ""),
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
  }
}

function declareType(node: Node, parent: CodeSymbol | undefined, outline: Builder, context: SpringContext) {
  const kind = typeKinds[node.type]
  if (kind === undefined) return
  const name = node.childForFieldName("name")?.text
  if (name === undefined) return
  const modifiers = modifiersOf(node)
  const annotations = annotationsOf(modifiers)
  const framework = springClass(annotations, context)
  const body = named(node).find((child) => child.type.endsWith("_body")) ?? null
  const symbol = outline.add({
    node,
    name,
    kind,
    parent,
    body,
    visibility: visibilityFromModifiers(modifiers),
    decorators: annotations.map((annotation) => `@${annotationName(annotation) ?? ""}`),
    ...(framework === undefined ? {} : { framework }),
  })
  if (symbol === undefined || body === null) return
  if (kind === "enum") {
    for (const constant of named(body).filter((child) => child.type === "enum_constant")) {
      const constantName = constant.childForFieldName("name")?.text
      if (constantName !== undefined) outline.add({ node: constant, name: constantName, kind: "constant", parent: symbol })
    }
  }
  declareMembers(body, symbol, framework, outline, context)
}

function declareMembers(
  body: Node,
  owner: CodeSymbol,
  framework: SpringFramework | undefined,
  outline: Builder,
  context: SpringContext,
) {
  const injected: string[] = []
  for (const member of named(body)) {
    if (member.type === "method_declaration") declareMethod(member, owner, framework, outline, context)
    else if (member.type === "constructor_declaration") {
      const symbol = outline.add({
        node: member,
        name: owner.name,
        kind: "constructor",
        parent: owner,
        body: member.childForFieldName("body"),
        visibility: visibilityFromModifiers(modifiersOf(member)),
        decorators: annotationsOf(modifiersOf(member)).map((annotation) => `@${annotationName(annotation) ?? ""}`),
      })
      if (symbol !== undefined) injected.push(...parameterTypes(member))
    } else if (member.type === "field_declaration") declareFields(member, owner, injected, outline)
    else if (typeKinds[member.type] !== undefined) declareType(member, owner, outline, context)
  }
  if (framework !== undefined && injected.length > 0) framework.injected = [...new Set(injected)]
}

function declareFields(node: Node, owner: CodeSymbol, injected: string[], outline: Builder) {
  const modifiers = modifiersOf(node)
  const annotations = annotationsOf(modifiers)
  const type = node.childForFieldName("type")?.text ?? node.namedChild(0)?.text
  if (annotations.some((annotation) => annotationName(annotation) === "Autowired") && type !== undefined)
    injected.push(type)
  for (const declarator of named(node).filter((child) => child.type === "variable_declarator")) {
    const name = declarator.childForFieldName("name")?.text
    if (name === undefined) continue
    outline.add({
      node: declarator,
      position: node,
      name,
      kind: "field",
      parent: owner,
      visibility: visibilityFromModifiers(modifiers),
      decorators: annotations.map((annotation) => `@${annotationName(annotation) ?? ""}`),
    })
  }
}

function declareMethod(
  node: Node,
  owner: CodeSymbol,
  ownerFramework: SpringFramework | undefined,
  outline: Builder,
  context: SpringContext,
) {
  const name = node.childForFieldName("name")?.text
  if (name === undefined) return
  const modifiers = modifiersOf(node)
  const annotations = annotationsOf(modifiers)
  const body = node.childForFieldName("body")
  const endpoints = [...endpointsFor(annotations, ownerFramework, context), ...webFluxEndpoints(body, context.constants)]
  const transactional =
    annotations.some((annotation) => annotationName(annotation) === "Transactional") ||
    annotations.some((annotation) => context.composed.get(annotationName(annotation) ?? "")?.transactional === true)
  const framework: SpringFramework | undefined =
    endpoints.length === 0 && !transactional
      ? undefined
      : {
          framework: "spring-boot",
          role: "handler",
          ...(endpoints.length === 0 ? {} : { endpoints }),
          ...(transactional ? { transactional: true } : {}),
        }
  outline.add({
    node,
    name,
    kind: "method",
    parent: owner,
    body,
    visibility: visibilityFromModifiers(modifiers),
    decorators: annotations.map((annotation) => `@${annotationName(annotation) ?? ""}`),
    ...(framework === undefined ? {} : { framework }),
  })
}

function parameterTypes(node: Node) {
  const parameters = node.childForFieldName("parameters")
  if (parameters === null) return []
  return named(parameters).flatMap((parameter) => {
    if (parameter.type !== "formal_parameter") return []
    const type = parameter.childForFieldName("type")?.text
    return type === undefined ? [] : [type]
  })
}

function springClass(annotations: Node[], context: SpringContext): SpringFramework | undefined {
  const role =
    annotations.map((annotation) => springRoles[annotationName(annotation) ?? ""]).find((value) => value !== undefined) ??
    annotations
      .map((annotation) => context.composed.get(annotationName(annotation) ?? "")?.role)
      .find((value) => value !== undefined)
  if (role === undefined) return undefined
  const mapping = annotations.find((annotation) => annotationName(annotation) === "RequestMapping")
  if (mapping !== undefined) {
    const location = annotationPaths(mapping, context.constants)
    if (!location.provided) return { framework: "spring-boot", role }
    if (location.unresolved || location.paths.length === 0)
      return { framework: "spring-boot", role, mappingsResolved: false }
    return { framework: "spring-boot", role, mappings: location.paths, mappingsResolved: true }
  }
  const composition = annotations
    .map((annotation) => context.composed.get(annotationName(annotation) ?? ""))
    .find((item) => item !== undefined && item.mapped)
  if (composition === undefined) return { framework: "spring-boot", role }
  if (!composition.mappingsResolved) return { framework: "spring-boot", role, mappingsResolved: false }
  return { framework: "spring-boot", role, mappings: composition.mappings, mappingsResolved: true }
}

function endpointsFor(annotations: Node[], owner: SpringFramework | undefined, context: SpringContext) {
  const basePaths = owner?.mappings ?? []
  const baseResolved = owner?.mappingsResolved ?? true
  const baseCandidates = basePaths.length === 0 ? [""] : basePaths
  const endpoints: SpringEndpoint[] = []
  for (const annotation of annotations) {
    const name = annotationName(annotation)
    if (name === undefined) continue
    const impliedMethods = mappingAnnotations[name]
    const composition = context.composed.get(name)
    if (impliedMethods === undefined && (composition === undefined || !composition.mapped)) continue
    const location = impliedMethods === undefined ? undefined : annotationPaths(annotation, context.constants)
    const composedPaths = composition?.mappings ?? []
    const composedResolved = composition?.mappingsResolved ?? true
    const methods =
      impliedMethods === undefined
        ? composition?.methods.length
          ? composition.methods
          : ["ANY"]
        : impliedMethods.length === 0
          ? requestMethods(annotation)
          : impliedMethods
    const suffixes =
      location === undefined
        ? composedPaths.length === 0
          ? [undefined]
          : composedPaths
        : location.provided
          ? location.paths.length === 0
            ? [undefined]
            : location.paths
          : [""]
    const unresolved = location === undefined ? !composedResolved : location.unresolved
    for (const httpMethod of methods.length === 0 ? ["ANY"] : methods) {
      for (const base of baseCandidates) {
        for (const suffix of suffixes) {
          const resolved = baseResolved && !unresolved && suffix !== undefined
          endpoints.push({
            annotation: name,
            httpMethod,
            path: resolved ? joinPath(base, suffix) : undefined,
            resolved,
          })
        }
      }
    }
  }
  return endpoints
}

function annotationPaths(annotation: Node, constants: Map<string, string>) {
  const argumentsNode = annotation.childForFieldName("arguments")
  if (argumentsNode === null) return { paths: [] as string[], provided: false, unresolved: false }
  const paths: string[] = []
  let provided = false
  let unresolved = false
  for (const child of named(argumentsNode)) {
    if (child.type === "string_literal") {
      provided = true
      const value = unquote(child.text)
      if (value !== undefined) paths.push(value)
      continue
    }
    const inline = resolveConstant(child, constants)
    if (inline !== undefined) {
      provided = true
      paths.push(inline)
      continue
    }
    if (child.type !== "element_value_pair") {
      // A bare identifier or field access is a constant the parser cannot resolve.
      provided = true
      unresolved = true
      continue
    }
    const key = child.childForFieldName("key")?.text
    if (key !== "value" && key !== "path") continue
    provided = true
    const value = child.childForFieldName("value")
    if (value === null) continue
    if (value.type === "string_literal") {
      const path = unquote(value.text)
      if (path !== undefined) paths.push(path)
      continue
    }
    const constant = resolveConstant(value, constants)
    if (constant !== undefined) {
      paths.push(constant)
      continue
    }
    if (value.type === "element_value_array_initializer") {
      let resolved = 0
      for (const item of named(value)) {
        const path = item.type === "string_literal" ? unquote(item.text) : resolveConstant(item, constants)
        if (path === undefined) continue
        resolved += 1
        paths.push(path)
      }
      if (resolved === 0) unresolved = true
      continue
    }
    unresolved = true
  }
  return { paths, provided, unresolved }
}

function stringConstants(root: Node) {
  const constants = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "field_declaration") return
    const modifiers = modifiersOf(node)?.text ?? ""
    if (!/\bstatic\b/.test(modifiers) || !/\bfinal\b/.test(modifiers)) return
    for (const declarator of named(node).filter((child) => child.type === "variable_declarator")) {
      const name = declarator.childForFieldName("name")?.text
      const value = declarator.childForFieldName("value")
      if (name === undefined || value?.type !== "string_literal") continue
      const path = unquote(value.text)
      if (path !== undefined) constants.set(name, path)
    }
  })
  return constants
}

/** Statically resolvable meta-annotations declared in this file. */
function composedAnnotations(root: Node, constants: Map<string, string>) {
  const composed = new Map<string, Composed>()
  walk(root, (node) => {
    if (node.type !== "annotation_type_declaration") return
    const name = node.childForFieldName("name")?.text
    if (name === undefined) return
    const annotations = annotationsOf(modifiersOf(node))
    const role = annotations
      .map((annotation) => springRoles[annotationName(annotation) ?? ""])
      .find((value) => value !== undefined)
    const mapping = annotations.find((annotation) => mappingAnnotations[annotationName(annotation) ?? ""] !== undefined)
    const transactional = annotations.some((annotation) => annotationName(annotation) === "Transactional")
    if (role === undefined && mapping === undefined && !transactional) return
    if (mapping === undefined) {
      composed.set(name, {
        ...(role === undefined ? {} : { role }),
        mapped: false,
        mappings: [],
        mappingsResolved: true,
        methods: [],
        transactional,
      })
      return
    }
    const location = annotationPaths(mapping, constants)
    const implied = mappingAnnotations[annotationName(mapping) ?? ""] ?? []
    composed.set(name, {
      ...(role === undefined ? {} : { role }),
      mapped: true,
      mappings: location.paths,
      mappingsResolved: location.provided && !location.unresolved,
      methods: implied.length === 0 ? requestMethods(mapping) : implied,
      transactional,
    })
  })
  return composed
}

function resolveConstant(node: Node, constants: Map<string, string>) {
  if (node.type === "identifier") return constants.get(node.text)
  if (node.type === "field_access") {
    const field = node.childForFieldName("field")?.text
    return field === undefined ? undefined : constants.get(field)
  }
  return undefined
}

/** Spring WebFlux functional routes with a literal path on a `route()` chain. */
function webFluxEndpoints(body: Node | null, constants: Map<string, string>) {
  if (body === null) return []
  let routed = false
  walk(body, (node) => {
    if (node.type !== "method_invocation") return
    if (node.childForFieldName("name")?.text === "route") routed = true
  })
  if (!routed) return []
  const endpoints: SpringEndpoint[] = []
  walk(body, (node) => {
    if (node.type !== "method_invocation") return
    const object = node.childForFieldName("object")
    if (object?.type !== "method_invocation" || object.childForFieldName("name")?.text !== "route") return
    const method = node.childForFieldName("name")?.text
    if (method === undefined || !["DELETE", "GET", "PATCH", "POST", "PUT"].includes(method)) return
    const args = node.childForFieldName("arguments")
    const first = args === null ? undefined : named(args)[0]
    const path =
      first === undefined
        ? undefined
        : first.type === "string_literal"
          ? unquote(first.text)
          : resolveConstant(first, constants)
    endpoints.push({ annotation: "RouterFunction", httpMethod: method, path, resolved: path !== undefined })
  })
  return endpoints
}

function requestMethods(annotation: Node) {
  const argumentsNode = annotation.childForFieldName("arguments")
  if (argumentsNode === null) return []
  return named(argumentsNode).flatMap((pair) => {
    if (pair.type !== "element_value_pair") return []
    if (pair.childForFieldName("key")?.text !== "method") return []
    const value = pair.childForFieldName("value")
    if (value === null) return []
    if (value.type === "element_value_array_initializer")
      return named(value).flatMap((item) => (item.type === "field_access" ? [item.childForFieldName("field")?.text ?? ""] : []))
    if (value.type === "field_access") return [value.childForFieldName("field")?.text ?? ""]
    return []
  }).filter((method) => method !== "")
}

function joinPath(base: string, suffix: string) {
  const segments = [base, suffix].map((value) => value.replace(/^\/+|\/+$/g, "")).filter((value) => value !== "")
  return `/${segments.join("/")}`
}
