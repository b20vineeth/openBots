/**
 * Resolves reference candidates against project declarations.
 *
 * Resolution uses language rules, not name matching:
 * - an imported name is resolved through its module specifier to a project file
 *   and then to a declaration in that file;
 * - a Java receiver resolves through its declared type in the same file or in
 *   the same package directory;
 * - a Go local call resolves within the same package directory;
 * - a JavaScript/TypeScript/Python local call resolves within the same file.
 *
 * A result is never `confirmed` because a declaration with the same name exists
 * somewhere; it is confirmed only when exactly one declaration satisfies the
 * language's lookup rule. Multiple candidates are reported as `ambiguous`, and a
 * specifier pointing outside the project as `external`.
 */
export * as CodeIndexResolve from "./resolve.js"

import path from "node:path"
import type { LanguageName } from "../parser/symbol.js"

export type SymbolRow = {
  readonly id: string
  readonly path: string
  readonly name: string
  readonly qualifiedName: string
  readonly kind: string
  readonly exported: string
}

export type ReferenceRow = {
  readonly path: string
  readonly name: string
  readonly member: string | null
  readonly specifier: string | null
  readonly namespace: boolean
  readonly kind: string
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
  readonly enclosing: string | null
}

export type Candidate = {
  readonly id: string
  readonly path: string
  readonly qualifiedName: string
}

export type Resolution = {
  readonly resolution: "ambiguous" | "confirmed" | "external" | "unresolved"
  readonly targetId?: string
  readonly targetPath?: string
  readonly candidates: Candidate[]
}

const MAX_CANDIDATES = 5

export function makeResolver(input: {
  readonly files: ReadonlyMap<string, LanguageName>
  readonly symbols: readonly SymbolRow[]
}) {
  const byPath = new Map<string, SymbolRow[]>()
  const byDirectory = new Map<string, SymbolRow[]>()
  for (const symbol of input.symbols) {
    byPath.set(symbol.path, [...(byPath.get(symbol.path) ?? []), symbol])
    const directory = path.posix.dirname(symbol.path)
    byDirectory.set(directory, [...(byDirectory.get(directory) ?? []), symbol])
  }

  return (reference: ReferenceRow, language: LanguageName): Resolution => {
    const name = reference.member ?? reference.name
    const specifier = reference.specifier ?? undefined
    let targets: string[] = []
    if (specifier !== undefined) {
      targets = moduleTargets({ language, fromPath: reference.path, specifier, files: input.files })
      if (targets.length === 0) return external()
    } else {
      targets = localTargets({ language, path: reference.path, files: input.files })
    }

    const pool = targets.flatMap((target) => byPath.get(target) ?? [])
    const matches =
      name === "default"
        ? pool.filter((symbol) => symbol.exported === "default")
        : pool.filter((symbol) => symbol.name === name)
    return resolutionOf(matches)
  }
}

function resolutionOf(matches: readonly SymbolRow[]): Resolution {
  if (matches.length === 1) {
    const target = matches[0]!
    return { resolution: "confirmed", targetId: target.id, targetPath: target.path, candidates: [candidate(target)] }
  }
  if (matches.length > 1)
    return { resolution: "ambiguous", candidates: matches.slice(0, MAX_CANDIDATES).map(candidate) }
  return { resolution: "unresolved", candidates: [] }
}

const external = (): Resolution => ({ resolution: "external", candidates: [] })

function candidate(symbol: SymbolRow): Candidate {
  return { id: symbol.id, path: symbol.path, qualifiedName: symbol.qualifiedName }
}

/**
 * Candidate files a specifier points at. Only existing project files are
 * returned, so a bare package specifier is `external` rather than a guess.
 */
export function moduleTargets(input: {
  readonly language: LanguageName
  readonly fromPath: string
  readonly specifier: string
  readonly files: ReadonlyMap<string, LanguageName>
}) {
  const specifier = input.specifier.trim()
  if (specifier === "") return []
  if (input.language === "java") return javaTargets(specifier, input.files)
  if (input.language === "go") return goTargets(specifier, input.files)
  if (input.language === "python") return pythonTargets(input.fromPath, specifier, input.files)
  if (input.language === "sql") return []
  return javascriptTargets(input.fromPath, specifier, input.files)
}

function javascriptTargets(fromPath: string, specifier: string, files: ReadonlyMap<string, LanguageName>) {
  if (!specifier.startsWith(".")) return []
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), specifier))
  const extensions = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]
  const candidates = [
    ...extensions.map((extension) => `${base}${extension}`),
    ...extensions.slice(1).map((extension) => `${base}/index${extension}`),
  ]
  return candidates.filter((candidate) => files.has(candidate))
}

function pythonTargets(fromPath: string, specifier: string, files: ReadonlyMap<string, LanguageName>) {
  const leading = specifier.match(/^\.+/)?.[0].length ?? 0
  const rest = specifier.slice(leading).replaceAll(".", "/")
  const base =
    leading === 0
      ? rest
      : path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), ...Array.from({ length: leading - 1 }, () => ".."), rest))
  if (base === "") return []
  return [`${base}.py`, `${base}/__init__.py`].filter((candidate) => files.has(candidate))
}

function javaTargets(specifier: string, files: ReadonlyMap<string, LanguageName>) {
  const packagePath = specifier.replaceAll(".", "/")
  const last = specifier.split(".").at(-1) ?? specifier
  const exact = [`${packagePath}.java`].filter((candidate) => files.has(candidate))
  if (exact.length > 0) return exact
  return [...files.keys()].filter((candidate) => candidate.endsWith(`/${last}.java`) || candidate === `${last}.java`)
}

function goTargets(specifier: string, files: ReadonlyMap<string, LanguageName>) {
  const directories = new Map<string, string[]>()
  for (const file of files.keys()) {
    const directory = path.posix.dirname(file)
    directories.set(directory, [...(directories.get(directory) ?? []), file])
  }
  return [...directories.entries()]
    .filter(([directory]) => directory !== "." && (specifier === directory || specifier.endsWith(`/${directory}`)))
    .flatMap(([, entries]) => entries.filter((file) => file.endsWith(".go")))
}

/** Lookup scope when the reference carries no module specifier. */
function localTargets(input: {
  readonly language: LanguageName
  readonly path: string
  readonly files: ReadonlyMap<string, LanguageName>
}) {
  if (input.language === "java" || input.language === "go") {
    const directory = path.posix.dirname(input.path)
    return [...input.files.keys()].filter(
      (file) => path.posix.dirname(file) === directory && file.endsWith(input.language === "java" ? ".java" : ".go"),
    )
  }
  return [input.path]
}
