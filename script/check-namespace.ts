#!/usr/bin/env bun
/**
 * Repository validation: no unauthorized OpenCode namespace references.
 *
 * The migration is finished for the runtime namespaces, so a new reference is a regression rather than
 * debt. Only rules recorded in `script/namespace-allowlist.json` are accepted: the legacy data the
 * migration reads, identifiers owned by an external service or package, and the public `OpenCode`
 * client aliases OpenBots keeps for embedders. The allowlist is deliberately explicit per file and
 * reason, so widening it requires a deliberate edit.
 */
import { stat } from "node:fs/promises"
import path from "node:path"

const root = path.resolve(import.meta.dir, "..")
const allowlistFile = path.join(root, "script", "namespace-allowlist.json")

// Runtime namespaces only. Component and website copy is tracked by the migration inventory; it is
// user-facing content rather than an identifier and is migrated separately.
const directories = [
  "packages/core/src",
  "packages/util/src",
  "packages/server/src",
  "packages/protocol/src",
  "packages/cli/src",
  "packages/desktop/src",
  "packages/sdk/src",
  "packages/client/src",
  "script",
  "sdks",
]
const extensions = new Set([".ts", ".tsx", ".json", ".jsonc", ".md", ".txt", ".mjs", ".cjs", ".yml", ".yaml", ".cs"])
const skip = new Set(["node_modules", "dist", "build", "vendor", ".turbo", "coverage"])

interface Rule {
  /** Glob matched against the repository-relative path; `**` and `*` follow Bun's glob semantics. */
  readonly path: string
  /** A line is accepted only when it also matches this pattern. */
  readonly pattern: string
  readonly reason: string
}

const allowlist: { rules: Rule[] } = await Bun.file(allowlistFile).json()
const rules = allowlist.rules.map((rule) => ({
  ...rule,
  glob: new Bun.Glob(rule.path),
  regex: new RegExp(rule.pattern, "i"),
}))

const violations: { file: string; line: number; text: string }[] = []
const files: string[] = []

const collect = async (relative: string) => {
  const glob = new Bun.Glob("**/*")
  for await (const entry of glob.scan({ cwd: path.join(root, relative), onlyFiles: true })) {
    const parts = entry.split(/[\\/]/)
    if (parts.some((part) => skip.has(part))) continue
    if (!extensions.has(path.extname(entry))) continue
    files.push(path.posix.join(relative, entry.replaceAll("\\", "/")))
  }
}

for (const directory of directories) {
  const present = await stat(path.join(root, directory)).then(
    (info) => info.isDirectory(),
    () => false,
  )
  if (present) await collect(directory)
}

for (const file of files.sort()) {
  const text = await Bun.file(path.join(root, file)).text()
  if (!/opencode/i.test(text)) continue
  const lines = text.split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    if (!/opencode/i.test(line)) continue
    if (rules.some((rule) => rule.glob.match(file) && rule.regex.test(line))) continue
    violations.push({ file, line: index + 1, text: line.trim().slice(0, 160) })
  }
}

if (violations.length === 0) {
  console.log(`namespace: ok (${files.length} files, ${rules.length} allowlisted compatibility rules)`)
  process.exit(0)
}

const byFile = Map.groupBy(violations, (violation) => violation.file)
console.error(`namespace: ${violations.length} unauthorized OpenCode references in ${byFile.size} files`)
for (const [file, entries] of byFile) {
  console.error(`\n${file}`)
  for (const entry of entries) console.error(`  ${entry.line}: ${entry.text}`)
}
console.error("\nMigrate these to the OpenBots namespace, or record why compatibility requires them in")
console.error("script/namespace-allowlist.json with a reason.")
process.exit(1)
