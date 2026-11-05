export * as CodeIndexIgnore from "./ignore.js"

import path from "path"
import { Effect } from "effect"
import type { FSUtil } from "@openbots/util/fs-util"

/**
 * Gitignore-style exclusion matching.
 *
 * Supported: `#` comments, blank lines, negation with `!`, leading `/` anchoring,
 * trailing `/` for directories, `*`, `**`, and `?` globs, plus nested
 * `.gitignore` files whose rules take precedence over their parents.
 *
 * Not supported: character classes (`[a-z]`), escaped wildcards, and
 * `core.excludesFile`. A pattern it cannot express simply does not match, which
 * only ever indexes more files; it never hides one outside the defaults.
 */
export type Rule = {
  readonly base: string
  readonly negated: boolean
  readonly directoryOnly: boolean
  readonly source: string
  readonly regex: RegExp
}

/** Sensitive or generated paths that are never indexed, whatever git says. */
export const DEFAULT_PATTERNS = [
  ".git/",
  ".hg/",
  ".next/",
  ".venv/",
  "__pycache__/",
  "build/",
  "dist/",
  "node_modules/",
  "target/",
  "vendor/",
  ".env",
  ".env.*",
  ".netrc",
  ".npmrc",
  "*.jks",
  "*.key",
  "*.keystore",
  "*.p12",
  "*.pem",
  "id_ed25519*",
  "id_rsa*",
]

export function parse(text: string, base: string): Rule[] {
  return text.split(/\r?\n/).flatMap((line): Rule[] => {
    const value = line.trim()
    if (value === "" || value.startsWith("#")) return []
    const negated = value.startsWith("!")
    const pattern = negated ? value.slice(1) : value
    if (pattern === "") return []
    const directoryOnly = pattern.endsWith("/")
    const trimmed = directoryOnly ? pattern.slice(0, -1) : pattern
    const anchored = trimmed.startsWith("/")
    const source = anchored ? trimmed.slice(1) : trimmed
    if (source === "") return []
    return [
      {
        base,
        negated,
        directoryOnly,
        source,
        // A pattern containing a slash is relative to its .gitignore directory.
        regex: expression(source, anchored || source.includes("/")),
      },
    ]
  })
}

export function ignored(rules: readonly Rule[], relativePath: string, isDirectory: boolean): boolean {
  let result = false
  for (const rule of rules) {
    if (rule.directoryOnly && !isDirectory) continue
    if (!matches(rule, relativePath)) continue
    result = !rule.negated
  }
  return result
}

/** Tests the path and every ancestor, because an ignored directory hides its files. */
export function ignoredPath(rules: readonly Rule[], relativePath: string): boolean {
  const segments = relativePath.split("/")
  for (let index = 1; index <= segments.length; index++) {
    const candidate = segments.slice(0, index).join("/")
    if (ignored(rules, candidate, index < segments.length)) return true
  }
  return false
}

/** Rules for a directory, without reading any `.gitignore` below it. */
export function rulesForDirectory(excluded: readonly string[] = []): Rule[] {
  return parse([...DEFAULT_PATTERNS, ...excluded].join("\n"), "")
}

/** Reads `.gitignore` files from the project root down to the file's directory. */
export const loadRules = (
  fs: FSUtil.Interface,
  directory: string,
  absoluteFile: string,
  excluded: readonly string[] = [],
): Effect.Effect<Rule[]> =>
  Effect.gen(function* () {
    const rules = rulesForDirectory(excluded)
    const relative = path.relative(directory, path.dirname(absoluteFile))
    const segments = relative === "" ? [] : relative.split(path.sep).filter((segment) => segment !== "")
    let current = directory
    let base = ""
    rules.push(...(yield* gitignore(fs, current, base)))
    for (const segment of segments) {
      current = path.join(current, segment)
      base = base === "" ? segment : `${base}/${segment}`
      rules.push(...(yield* gitignore(fs, current, base)))
    }
    return rules
  })

export const gitignore = (fs: FSUtil.Interface, directory: string, base: string): Effect.Effect<Rule[]> =>
  fs.readFileStringSafe(path.join(directory, ".gitignore")).pipe(
    Effect.map((text) => (text === undefined ? [] : parse(text, base))),
    Effect.orElseSucceed(() => [] as Rule[]),
  )

function expression(pattern: string, anchored: boolean) {
  return new RegExp(`^${anchored ? "" : "(?:[^/]+/)*"}${glob(pattern)}$`)
}

function glob(pattern: string) {
  let output = ""
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index]!
    if (character === "*") {
      if (pattern[index + 1] === "*") {
        if (pattern[index + 2] === "/") {
          output += "(?:[^/]+/)*"
          index += 2
          continue
        }
        output += ".*"
        index += 1
        continue
      }
      output += "[^/]*"
      continue
    }
    if (character === "?") {
      output += "[^/]"
      continue
    }
    if ("\\^$+?.()|{}[]".includes(character)) {
      output += `\\${character}`
      continue
    }
    output += character
  }
  return output
}

function matches(rule: Rule, value: string) {
  if (rule.base === "") return rule.regex.test(value)
  if (!value.startsWith(`${rule.base}/`)) return false
  return rule.regex.test(value.slice(rule.base.length + 1))
}
