/**
 * JavaScript, TypeScript, JSX, and TSX outline extraction.
 *
 * React detection is heuristic and deliberately conservative:
 * - A function or arrow component needs a capitalized name and JSX in its own
 *   body. A function that only returns a value stays `function`.
 * - A class component must extend `Component` or `PureComponent`.
 * - Hooks are `use[A-Z]` declarations. Their framework metadata lists the
 *   canonical React hook names they call, resolving aliases imported from
 *   `react`, `react/*`, or `react-*` packages.
 * - Props come from a type annotation on the first parameter, type arguments on
 *   class heritage, or an interface whose name ends in `Props`.
 * - Routes are literal `path` attributes on React Router elements only.
 * - Event handlers are `handle*`/`on*` functions and variables.
 *
 * Known limits: `memo`, `forwardRef`, `observer`, and `with*` higher-order
 * component calls are unwrapped when the wrapped value is a function in the same
 * file; components that only return JSX from another module are not
 * detected; JSX spread props, computed element names, and route paths built from
 * expressions are not resolved; imports are linked within the parsed file only,
 * so cross-file references are not followed.
 */
export * as JavaScriptExtract from "./javascript.js"

import type { Node } from "web-tree-sitter"
import { collapse, hasJsx, named, unquote, visibilityFromModifiers, walk } from "../ast.js"
import type {
  CodeImport,
  CodeSymbol,
  ExportStatus,
  FrameworkMetadata,
  ReactFramework,
  SymbolKind,
} from "../symbol.js"
import { create, type ExtractInput, type ExtractResult } from "./outline.js"

const reactHooks = new Set([
  "useActionState",
  "useCallback",
  "useContext",
  "useDebugValue",
  "useDeferredValue",
  "useEffect",
  "useId",
  "useImperativeHandle",
  "useInsertionEffect",
  "useLayoutEffect",
  "useMemo",
  "useOptimistic",
  "useReducer",
  "useRef",
  "useState",
  "useSyncExternalStore",
  "useTransition",
])

const routerHooks = new Set(["useLocation", "useMatches", "useNavigate", "useParams", "useRouteError", "useSearchParams"])

const routerElements = new Set([
  "BrowserRouter",
  "HashRouter",
  "Link",
  "MemoryRouter",
  "NavLink",
  "Navigate",
  "Outlet",
  "Route",
  "RouterProvider",
  "Routes",
])

const typeKinds: Record<string, SymbolKind> = {
  abstract_class_declaration: "class",
  enum_declaration: "enum",
  function_signature: "function",
  interface_declaration: "interface",
  method_signature: "method",
  module: "namespace",
  type_alias_declaration: "type",
}

type Binding = { specifier: string; imported: string; local: string }
type ExportRequest = { name: string; status: ExportStatus }

export function extract(input: ExtractInput): ExtractResult {
  const outline = create(input.filePath, input.language, input.maxSymbols)
  const { imports, bindings } = collectImports(input.root)
  const aliases = new Map(
    bindings
      .filter((binding) => reactsSpecifier(binding.specifier))
      .map((binding) => [binding.local, binding.imported] as const),
  )
  const declared: CodeSymbol[] = []
  const pending: ExportRequest[] = []

  const track = (symbol: CodeSymbol | undefined) => {
    if (symbol !== undefined) declared.push(symbol)
    return symbol
  }

  function visit(node: Node, parent: CodeSymbol | undefined, exported: ExportStatus) {
    if (node.type === "export_statement") {
      declareExport(node, parent)
      return
    }
    if (node.type === "function_declaration" || node.type === "generator_function_declaration") {
      declareFunction(node, parent, exported)
      return
    }
    if (node.type === "class_declaration" || node.type === "abstract_class_declaration") {
      declareClass(node, parent, exported)
      return
    }
    if (typeKinds[node.type] !== undefined) {
      declareType(node, parent, exported)
      return
    }
    if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
      declareVariables(node, parent, exported)
      return
    }
    for (const child of named(node)) visit(child, parent, exported)
  }

  function declareExport(node: Node, parent: CodeSymbol | undefined) {
    const status: ExportStatus = /^export\s+default\b/.test(node.text) ? "default" : "named"
    const declaration = node.childForFieldName("declaration")
    if (declaration !== null) {
      const wrapped = isFunctionValue(declaration) ? declaration : unwrapComponent(declaration)
      if (wrapped !== undefined) {
        const usage = reactUsage(wrapped, aliases)
        track(
          outline.add({
            node: declaration,
            name: "default",
            kind: hasJsx(wrapped) ? "component" : "function",
            parent,
            body: wrapped.childForFieldName("body"),
            exported: status,
            ...(hasJsx(wrapped)
              ? {
                  framework: reactComponent(
                    wrapped.type === "arrow_function" ? "arrow" : "function",
                    usage,
                    propsOf(wrapped),
                  ),
                }
              : {}),
          }),
        )
        return
      }
      visit(declaration, parent, status)
      return
    }
    const clause = named(node).find((child) => child.type === "export_clause")
    if (clause !== undefined) {
      for (const specifier of named(clause)) {
        if (specifier.type !== "export_specifier") continue
        const name = specifier.childForFieldName("name")?.text
        if (name !== undefined) pending.push({ name, status })
      }
      return
    }
    const identifier = named(node).find((child) => child.type === "identifier")
    if (identifier !== undefined) pending.push({ name: identifier.text, status })
  }

  function declareType(node: Node, parent: CodeSymbol | undefined, exported: ExportStatus) {
    const kind = typeKinds[node.type]
    const name = node.childForFieldName("name")?.text
    if (kind === undefined || name === undefined) return
    const framework: FrameworkMetadata | undefined = /Props$/.test(name)
      ? { framework: "react", role: "props" }
      : undefined
    const symbol = track(
      outline.add({
        node,
        name,
        kind,
        parent,
        body: named(node).find((child) => child.type.endsWith("_body")) ?? null,
        exported,
        visibility: visibilityFromModifiers(named(node).find((child) => child.type === "modifiers") ?? null),
        ...(framework === undefined ? {} : { framework }),
      }),
    )
    if (symbol === undefined) return
    const body = named(node).find((child) => child.type.endsWith("_body"))
    if (body === undefined) return
    for (const member of named(body)) {
      if (member.type !== "method_signature" && member.type !== "property_signature") continue
      const memberName = member.childForFieldName("name")?.text
      if (memberName === undefined) continue
      track(
        outline.add({
          node: member,
          name: memberName,
          kind: member.type === "method_signature" ? "method" : "field",
          parent: symbol,
        }),
      )
    }
  }

  function declareFunction(node: Node, parent: CodeSymbol | undefined, exported: ExportStatus) {
    const name = node.childForFieldName("name")?.text
    if (name === undefined) return
    const usage = reactUsage(node, aliases)
    const component = /^[A-Z]/.test(name) && hasJsx(node)
    const hook = /^use[A-Z0-9]/.test(name)
    const kind: SymbolKind = component ? "component" : hook ? "hook" : "function"
    const framework = component
      ? reactComponent("function", usage, propsOf(node))
      : hook
        ? reactHook(usage)
        : handlerFramework(name)
    const symbol = track(
      outline.add({
        node,
        name,
        kind,
        parent,
        body: node.childForFieldName("body"),
        exported,
        ...(framework === undefined ? {} : { framework }),
      }),
    )
    if (symbol === undefined) return
    const body = node.childForFieldName("body")
    if (body !== null) for (const child of named(body)) visit(child, symbol, "none")
  }

  function declareClass(node: Node, parent: CodeSymbol | undefined, exported: ExportStatus) {
    const name = node.childForFieldName("name")?.text
    if (name === undefined) return
    const body = node.childForFieldName("body")
    const component = extendsReactComponent(node)
    const usage = reactUsage(node, aliases)
    const symbol = track(
      outline.add({
        node,
        name,
        kind: component ? "component" : "class",
        parent,
        body,
        exported,
        visibility: visibilityFromModifiers(named(node).find((child) => child.type === "modifiers") ?? null),
        ...(component ? { framework: reactComponent("class", usage, propsFromHeritage(node)) } : {}),
      }),
    )
    if (symbol === undefined || body === null) return
    for (const member of named(body)) {
      if (member.type === "method_definition") {
        const methodName = member.childForFieldName("name")?.text
        if (methodName === undefined) continue
        const method = track(
          outline.add({
            node: member,
            name: methodName,
            kind: "method",
            parent: symbol,
            body: member.childForFieldName("body"),
            visibility: visibilityFromModifiers(named(member).find((child) => child.type === "modifiers") ?? null),
          }),
        )
        const methodBody = member.childForFieldName("body")
        if (method !== undefined && methodBody !== null)
          for (const child of named(methodBody)) visit(child, method, "none")
        continue
      }
      if (member.type === "method_signature" || member.type === "property_signature") {
        const memberName = member.childForFieldName("name")?.text
        if (memberName !== undefined)
          track(
            outline.add({
              node: member,
              name: memberName,
              kind: member.type === "method_signature" ? "method" : "field",
              parent: symbol,
            }),
          )
        continue
      }
      visit(member, symbol, "none")
    }
  }

  function declareVariables(node: Node, parent: CodeSymbol | undefined, exported: ExportStatus) {
    for (const declarator of named(node)) {
      if (declarator.type !== "variable_declarator") continue
      const nameNode = declarator.childForFieldName("name")
      if (nameNode === null || nameNode.type !== "identifier") continue
      const name = nameNode.text
      const value = declarator.childForFieldName("value")
      const wrapped = value === null ? undefined : isFunctionValue(value) ? value : unwrapComponent(value)
      if (wrapped !== undefined) {
        const usage = reactUsage(wrapped, aliases)
        const component = /^[A-Z]/.test(name) && hasJsx(wrapped)
        const hook = /^use[A-Z0-9]/.test(name)
        const kind: SymbolKind = component ? "component" : hook ? "hook" : "function"
        const framework = component
          ? reactComponent(wrapped.type === "arrow_function" ? "arrow" : "function", usage, propsOf(wrapped))
          : hook
            ? reactHook(usage)
            : handlerFramework(name)
        const symbol = track(
          outline.add({
            node: declarator,
            position: node,
            name,
            kind,
            parent,
            body: wrapped.childForFieldName("body"),
            exported,
            ...(framework === undefined ? {} : { framework }),
          }),
        )
        const body = wrapped.childForFieldName("body")
        if (symbol !== undefined && body !== null) for (const child of named(body)) visit(child, symbol, "none")
        continue
      }
      const context = value !== null && value.type === "call_expression" && calledName(value) === "createContext"
      track(
        outline.add({
          node: declarator,
          position: node,
          name,
          kind: context ? "constant" : isConstantName(name) ? "constant" : "variable",
          parent,
          exported,
          ...(context ? { framework: { framework: "react", role: "context" } as ReactFramework } : {}),
        }),
      )
    }
  }

  visit(input.root, undefined, "none")

  for (const request of pending) {
    for (const symbol of declared) {
      if (symbol.name !== request.name || symbol.exported !== "none") continue
      symbol.exported = request.status
    }
  }

  return outline.finish({ root: input.root, imports })
}

function isFunctionValue(node: Node) {
  return node.type === "arrow_function" || node.type === "function" || node.type === "function_expression"
}

const componentWrappers = new Set(["forwardRef", "memo", "observer"])

/** Unwraps memo/forwardRef/observer and `with*` HOC calls to the component function. */
function unwrapComponent(node: Node): Node | undefined {
  let current = node
  for (let depth = 0; depth < 5; depth++) {
    if (isFunctionValue(current)) return current
    if (current.type !== "call_expression") return undefined
    const fn = current.childForFieldName("function")
    const name =
      fn?.type === "identifier"
        ? fn.text
        : fn?.type === "member_expression"
          ? fn.childForFieldName("property")?.text
          : undefined
    if (name === undefined || (!componentWrappers.has(name) && !/^with[A-Z]/.test(name))) return undefined
    const args = named(current).find((child) => child.type === "arguments")
    const inner = args === undefined ? undefined : named(args).find((child) => isFunctionValue(child) || child.type === "call_expression")
    if (inner === undefined) return undefined
    current = inner
  }
  return undefined
}

function isConstantName(name: string) {
  return /^[A-Z][A-Z0-9_]*$/.test(name) && name.length > 1
}

function calledName(node: Node) {
  const fn = node.childForFieldName("function")
  return fn?.type === "identifier" ? fn.text : undefined
}

/** Only aliases need a binding; a plain import already uses its imported name. */
function aliasBindings(bindings: readonly Omit<Binding, "specifier">[]) {
  const aliases = bindings
    .filter((binding) => binding.local !== binding.imported)
    .map((binding) => ({ local: binding.local, imported: binding.imported }))
  return aliases.length === 0 ? {} : { bindings: aliases }
}

function collectImports(root: Node) {
  const imports: CodeImport[] = []
  const bindings: Binding[] = []
  for (const node of named(root)) {
    if (node.type === "import_statement") {
      const specifier = unquote(node.childForFieldName("source")?.text)
      if (specifier === undefined) continue
      const clause = named(node).find((child) => child.type === "import_clause")
      const clauseBindings = clause === undefined ? [] : bindingsOf(clause)
      bindings.push(...clauseBindings.map((binding) => ({ ...binding, specifier })))
      imports.push({
        specifier,
        kind: "import",
        names: clauseBindings.map((binding) => binding.local),
        ...aliasBindings(clauseBindings),
        line: node.startPosition.row + 1,
        column: node.startPosition.column + 1,
      })
      continue
    }
    if (node.type === "export_statement") {
      const specifier = unquote(node.childForFieldName("source")?.text)
      if (specifier === undefined) continue
      const clause = named(node).find((child) => child.type === "export_clause")
      const clauseBindings = clause === undefined ? [] : bindingsOf(clause)
      imports.push({
        specifier,
        kind: "export-from",
        names: clauseBindings.map((binding) => binding.local),
        ...aliasBindings(clauseBindings),
        line: node.startPosition.row + 1,
        column: node.startPosition.column + 1,
      })
    }
  }
  return { imports, bindings }
}

function bindingsOf(clause: Node): Omit<Binding, "specifier">[] {
  return named(clause).flatMap((child): Omit<Binding, "specifier">[] => {
    if (child.type === "identifier") return [{ imported: "default", local: child.text }]
    if (child.type === "namespace_import") {
      const local = named(child).find((item) => item.type === "identifier")?.text
      return local === undefined ? [] : [{ imported: "*", local }]
    }
    if (child.type === "named_imports" || child.type === "export_clause") {
      return named(child).flatMap((specifier) => {
        if (specifier.type !== "import_specifier" && specifier.type !== "export_specifier") return []
        const imported = specifier.childForFieldName("name")?.text
        if (imported === undefined) return []
        return [{ imported, local: specifier.childForFieldName("alias")?.text ?? imported }]
      })
    }
    return []
  })
}

function reactsSpecifier(specifier: string) {
  return specifier === "react" || specifier.startsWith("react/") || specifier.startsWith("react-")
}

function reactUsage(node: Node, aliases: Map<string, string>) {
  const hooks = new Set<string>()
  const elements = new Set<string>()
  const routes = new Set<string>()
  const routerHookNames = new Set<string>()
  let provider = false
  let consumer = false
  walk(node, (child) => {
    if (child.type === "call_expression") {
      const name = calledName(child)
      if (name === undefined) return
      const canonical = aliases.get(name) ?? name
      if (reactHooks.has(canonical)) hooks.add(canonical)
      if (routerHooks.has(canonical)) routerHookNames.add(canonical)
      if (canonical === "useContext" || canonical === "createContext") consumer = consumer || canonical === "useContext"
      return
    }
    if (child.type !== "jsx_opening_element" && child.type !== "jsx_self_closing_element") return
    const element = child.childForFieldName("name")?.text
    if (element === undefined) return
    elements.add(element)
    if (element.endsWith(".Provider")) provider = true
    if (element.endsWith(".Consumer")) consumer = true
    if (!routerElements.has(element)) return
    const path = jsxAttribute(child, "path")
    if (path !== undefined) routes.add(path)
  })
  return { hooks, elements, routes, routerHooks: routerHookNames, provider, consumer }
}

function jsxAttribute(node: Node, name: string) {
  for (const attribute of named(node)) {
    if (attribute.type !== "jsx_attribute") continue
    const key = attribute.namedChild(0)
    if (key?.type !== "property_identifier" || key.text !== name) continue
    const value = attribute.namedChild(1)
    if (value?.type !== "string") continue
    return unquote(value.text)
  }
  return undefined
}

function reactComponent(
  component: NonNullable<ReactFramework["component"]>,
  usage: ReturnType<typeof reactUsage>,
  props: string[],
): ReactFramework {
  return {
    framework: "react",
    role: "component",
    component,
    ...(props.length === 0 ? {} : { props }),
    ...(usage.hooks.size === 0 ? {} : { hooks: [...usage.hooks].sort() }),
    ...(usage.elements.size === 0 ? {} : { elements: [...usage.elements].sort() }),
    ...(usage.routes.size === 0 ? {} : { routes: [...usage.routes].sort() }),
    ...(usage.routerHooks.size === 0 ? {} : { routerHooks: [...usage.routerHooks].sort() }),
    ...(usage.provider ? { provider: true } : {}),
    ...(usage.consumer ? { consumer: true } : {}),
  }
}

function reactHook(usage: ReturnType<typeof reactUsage>): ReactFramework {
  return {
    framework: "react",
    role: "custom-hook",
    ...(usage.hooks.size === 0 ? {} : { hooks: [...usage.hooks].sort() }),
  }
}

function handlerFramework(name: string): ReactFramework | undefined {
  if (!/^(handle|on)[A-Z0-9]/.test(name)) return undefined
  return { framework: "react", role: "handler" }
}

function extendsReactComponent(node: Node) {
  const heritage = named(node).find((child) => child.type === "class_heritage")
  if (heritage === undefined) return false
  const value = named(heritage)[0]?.childForFieldName("value") ?? named(heritage)[0]
  const text = collapse(value?.text ?? "")
  return /(^|\.)(Component|PureComponent)$/.test(text)
}

function propsOf(node: Node) {
  const parameters = node.childForFieldName("parameters")
  if (parameters === null) return []
  for (const parameter of named(parameters)) {
    const annotation = named(parameter).find((child) => child.type === "type_annotation")
    const type = annotation === undefined ? undefined : named(annotation).find((child) => child.type === "type_identifier")
    if (type !== undefined) return [type.text]
  }
  return []
}

function propsFromHeritage(node: Node) {
  const heritage = named(node).find((child) => child.type === "class_heritage")
  if (heritage === undefined) return []
  const argumentsNode = named(heritage)
    .flatMap((child) => named(child))
    .find((child) => child.type === "type_arguments")
  if (argumentsNode === undefined) return []
  const type = named(argumentsNode).find((child) => child.type === "type_identifier")
  return type === undefined ? [] : [type.text]
}
