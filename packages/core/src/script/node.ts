export * as ScriptNode from "./node.js"

import { Runtime } from "../process/runtime.js"
import { ScriptValidate } from "./validate.js"

/**
 * The JavaScript and TypeScript adapter for `script_execute`.
 *
 * The interpreter is one the confinement model already grants, and TypeScript needs Bun because Node
 * cannot read it without a loader the tool must not install. Both languages share one runner so there
 * is a single digest check and a single execution boundary to audit.
 */

export const DEFAULT_TIMEOUT_MS = ScriptValidate.DEFAULT_TIMEOUT_MS
export const MAX_TIMEOUT_MS = ScriptValidate.MAX_TIMEOUT_MS

export type Language = "javascript" | "typescript"
export type Resolved = { readonly executable: string; readonly version?: string }

/**
 * TypeScript is only offered where Bun can run it: Node refuses a `.ts` file without a loader, and
 * the tool never provisions one. A host without Bun therefore reports the missing runtime instead
 * of approving a script it cannot execute.
 */
export function resolve(language: Language, host: NodeJS.ProcessEnv = process.env): Resolved | undefined {
  const located = Runtime.locate(host)
  const executable = (language === "typescript" ? located.get("bun") : (located.get("node") ?? located.get("bun"))) ?? undefined
  if (executable === undefined) return undefined
  return { executable }
}

export const DIGEST_EXIT = 65
export const SYNTAX_EXIT = 66

/**
 * The execution boundary for approved bytes.
 *
 * The runner reads the staged file once, hashes those exact bytes against the approved digest,
 * compiles them and runs the compiled function. Reading, hashing and compiling one byte string is
 * what removes the window in which the file could be replaced after approval. JavaScript is compiled
 * by the engine's own function constructor and TypeScript through Bun's transpiler, which parses
 * before it emits, so a syntax error is reported as such instead of surfacing as a runtime failure.
 */
const runner = (typescript: boolean) =>
  [
    'const fs = require("node:fs")',
    'const crypto = require("node:crypto")',
    'const path = require("node:path")',
    'const { createRequire } = require("node:module")',
    "const [file, approved, ...rest] = process.argv.slice(1)",
    "const bytes = fs.readFileSync(file)",
    "if (crypto.createHash('sha256').update(bytes).digest('hex') !== approved) {",
    "  console.error('[openbots] the staged script does not match the approved digest')",
    `  process.exit(${DIGEST_EXIT})`,
    "}",
    "const source = bytes.toString('utf8')",
    "let compiled = source",
    "try {",
    ...(typescript ? ["  compiled = new Bun.Transpiler({ loader: 'ts' }).transformSync(source)"] : []),
    "} catch (error) {",
    "  console.error(error && error.message ? error.message : String(error))",
    `  process.exit(${SYNTAX_EXIT})`,
    "}",
    "process.argv = [file, ...rest]",
    "const module_ = { exports: {} }",
    "try {",
    "  const factory = new Function('exports', 'require', 'module', '__filename', '__dirname', compiled)",
    "  factory(module_.exports, createRequire(file), module_, file, path.dirname(file))",
    "} catch (error) {",
    "  if (error instanceof SyntaxError) {",
    "    console.error(error.stack || error.message)",
    `    process.exit(${SYNTAX_EXIT})`,
    "  }",
    "  throw error",
    "}",
  ].join("\n")

/** The argv a script process receives: interpreter, runner source, then the staged file and argv. */
export function runArgs(language: Language, file: string, hash: string, args: readonly string[], dryRun: boolean) {
  return ["-e", runner(language === "typescript"), file, hash, ...(dryRun ? ["--dry-run"] : []), ...args]
}

export const command = ScriptValidate.command
