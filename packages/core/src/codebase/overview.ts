export * as RepositoryOverview from "./overview.js"

import { lstatSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

/**
 * Bounded, read-only repository discovery for Java projects.
 *
 * It answers the two questions the symbol index does not: which build modules exist, and which
 * configuration keys an application reads. Configuration values are never returned - only key
 * names, duplicate keys and `${REFERENCE}` names - so a report cannot leak a secret. Build output,
 * dependency directories and symlinks are skipped, and both the file walk and each file's key list
 * are capped so a large enterprise repository cannot exhaust the agent's context or memory.
 */

/** Directories that never contain first-party sources or configuration. */
const ignored = new Set([
  ".git",
  ".gradle",
  ".idea",
  ".mvn",
  ".settings",
  "bin",
  "build",
  "coverage",
  "dist",
  "generated-sources",
  "generated-test-sources",
  "node_modules",
  "out",
  "target",
  "vendor",
])

const MAX_FILE_BYTES = 256 * 1024
const MAX_CONFIG_KEYS = 400
const MAX_REFERENCES = 200
const DEFAULT_MAX_FILES = 20_000

export interface Module {
  /** Project-relative POSIX path of the directory holding the build file. */
  readonly path: string
  readonly kind: "maven" | "gradle"
  /** Maven artifactId when the POM declares one. */
  readonly name?: string
}

export interface ConfigFile {
  readonly path: string
  readonly format: "properties" | "yaml"
  /** Dotted key names in file order, capped. Values are never read into the result. */
  readonly keys: ReadonlyArray<string>
  /** Keys declared more than once in the same file, where the last declaration wins. */
  readonly duplicates: ReadonlyArray<string>
  /** `${NAME}` placeholders the file references. */
  readonly references: ReadonlyArray<string>
}

export interface Overview {
  readonly modules: ReadonlyArray<Module>
  readonly configs: ReadonlyArray<ConfigFile>
  /** The walk stopped at `maxFiles`; the inventory is incomplete. */
  readonly truncated: boolean
  readonly skipped: { readonly symlinks: number; readonly large: number }
  /** Files that look like build or configuration but could not be read. */
  readonly unreadable: ReadonlyArray<string>
}

export function analyze(input: { readonly root: string; readonly maxFiles?: number }): Overview {
  const maxFiles = Math.min(Math.max(1, Math.trunc(input.maxFiles ?? DEFAULT_MAX_FILES)), DEFAULT_MAX_FILES)
  const modules: Module[] = []
  const configs: ConfigFile[] = []
  const unreadable: string[] = []
  const skipped = { symlinks: 0, large: 0 }
  let visited = 0
  let truncated = false

  const walk = (directory: string) => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (truncated) return
      if (visited >= maxFiles) {
        truncated = true
        return
      }
      const absolute = path.join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        skipped.symlinks += 1
        continue
      }
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue
        walk(absolute)
        continue
      }
      if (!entry.isFile()) continue
      visited += 1
      const relative = path.relative(input.root, absolute).split(path.sep).join("/")
      if (entry.name === "pom.xml" || entry.name === "build.gradle" || entry.name === "build.gradle.kts") {
        const module = moduleOf(absolute, relative, entry.name)
        if (module !== undefined) modules.push(module)
        continue
      }
      if (!/^application(-[A-Za-z0-9_.-]+)?\.(properties|ya?ml)$/.test(entry.name)) continue
      const config = configOf(absolute, relative, entry.name.endsWith(".properties") ? "properties" : "yaml", skipped, unreadable)
      if (config !== undefined) configs.push(config)
    }
  }

  walk(input.root)
  return { modules, configs, truncated, skipped, unreadable }
}

function moduleOf(absolute: string, relative: string, name: string): Module | undefined {
  const directory = relative === name ? "." : relative.slice(0, -(name.length + 1))
  if (name === "pom.xml") {
    const content = readText(absolute)
    if (content === undefined) return { path: directory, kind: "maven" }
    // A module's own artifactId is not the parent's: strip the <parent> block, which otherwise
    // supplies the first artifactId in the document.
    const artifact = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(content.replace(/<parent>[\s\S]*?<\/parent>/g, ""))?.[1]
    return { path: directory, kind: "maven", ...(artifact === undefined ? {} : { name: artifact }) }
  }
  return { path: directory, kind: "gradle" }
}

function configOf(
  absolute: string,
  relative: string,
  format: ConfigFile["format"],
  skipped: { large: number },
  unreadable: string[],
): ConfigFile | undefined {
  let stats
  try {
    stats = lstatSync(absolute)
  } catch {
    unreadable.push(relative)
    return undefined
  }
  if (stats.size > MAX_FILE_BYTES) {
    skipped.large += 1
    return undefined
  }
  const content = readText(absolute)
  if (content === undefined) {
    unreadable.push(relative)
    return undefined
  }
  const entries = format === "properties" ? propertiesOf(content) : yamlOf(content)
  const seen = new Map<string, number>()
  for (const key of entries) seen.set(key, (seen.get(key) ?? 0) + 1)
  const references = [...new Set([...content.matchAll(/\$\{([A-Za-z0-9_.-]+)\}/g)].map((match) => match[1]!))]
  return {
    path: relative,
    format,
    keys: [...new Set(entries)].slice(0, MAX_CONFIG_KEYS),
    duplicates: [...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key).slice(0, MAX_CONFIG_KEYS),
    references: references.slice(0, MAX_REFERENCES),
  }
}

/** Keys of a `.properties` file, without reader-side interpolation or values. */
function propertiesOf(content: string) {
  return content.split(/\r?\n/).flatMap((line) => {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("!")) return []
    const separator = trimmed.search(/[=:]/)
    const key = (separator === -1 ? trimmed : trimmed.slice(0, separator)).trim()
    return key === "" ? [] : [key]
  })
}

/**
 * Keys of a YAML file, flattened with indentation so `spring: datasource: url:` becomes
 * `spring.datasource.url`. Sequences and anchors are not expanded; a key that cannot be read
 * unambiguously is skipped rather than guessed.
 */
function yamlOf(content: string) {
  const keys: string[] = []
  const stack: Array<{ indent: number; key: string }> = []
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("-")) continue
    const match = /^(\s*)([A-Za-z0-9_.-]+)\s*:/.exec(line)
    if (match === null) continue
    const indent = match[1]!.replaceAll("\t", "  ").length
    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop()
    const key = match[2]!
    keys.push([...stack.map((item) => item.key), key].join("."))
    stack.push({ indent, key })
  }
  return keys
}

function readText(file: string) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return undefined
  }
}
