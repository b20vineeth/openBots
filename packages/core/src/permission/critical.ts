export * as CriticalAction from "./critical.js"

import path from "path"
import { Permission } from "@openbots/schema/permission"

/**
 * One backend-owned classifier for operations whose effect outlives a tool call. It reads a
 * permission request's structured action, resources and tool metadata, so a caller cannot avoid it
 * by presenting a different command string than the one it will run.
 *
 * The classifier is deliberately conservative in one direction only: anything it cannot inspect is
 * marked `unknown`, which caps the answer at "ask" even when a project allows the category.
 */
export interface Input {
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown>
  /** The session location, used to recognize deletion of the project itself. */
  readonly directory?: string
}

export interface Classification {
  readonly categories: readonly Permission.CriticalCategory[]
  readonly unknown: boolean
}

const DELETE = new Set(["rm", "del", "erase", "rd", "rmdir", "remove-item", "ri", "unlink", "srm"])
const DATABASE = new Set([
  "sqlite3",
  "psql",
  "mysql",
  "mariadb",
  "mongo",
  "mongosh",
  "redis-cli",
  "dropdb",
  "sqlcmd",
  "drizzle-kit",
  "prisma",
  "flyway",
  "liquibase",
])
const DESTRUCTIVE = new Set([
  "kill",
  "killall",
  "pkill",
  "taskkill",
  "shutdown",
  "reboot",
  "halt",
  "mkfs",
  "dd",
  "diskpart",
  "format",
  "takeown",
  "icacls",
  "reg",
])
/** Deterministic, and only ever the `if` half of a script that cannot be inspected. */
const SCRIPT = /\.(?:sh|bash|zsh|ps1|bat|cmd|py|rb|js|mjs|cjs)$/i
const DESTRUCTIVE_SCRIPT = /(?:^|[-_.])(?:clean|purge|wipe|delete|remove|rm|reset|nuke|destroy|drop|teardown)(?:[-_.]|$)/i

const INTERPRETERS = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "fish",
  "cmd",
  "powershell",
  "pwsh",
  "python",
  "python3",
  "node",
  "deno",
  "bun",
  "perl",
  "ruby",
  "php",
])
const DATABASE_SQL =
  /\b(drop\s+(table|database|schema|index|view)|truncate\s+(table|\w+)|delete\s+from|insert\s+into|update\s+\w+\s+set|alter\s+table|create\s+table)\b/i
const SENSITIVE_FILE = [
  /(^|\/)\.env$/, // secrets live here
  /(^|\/)\.env\.(?!example$)[^/]+$/, // not the checked-in example
  /(^|\/)\.git-credentials$/,
  /(^|\/)\.netrc$/,
  /(^|\/)\.npmrc$/,
  /(^|\/)\.pypirc$/,
  /(^|\/)\.ssh\//,
  /(^|\/)\.aws\/credentials$/,
  /(^|\/)\.kube\/config$/,
  /(^|\/)\.docker\/config\.json$/,
  /(^|\/)\.config\/gh\/hosts\.yml$/,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /(^|\/)auth\.json$/,
  /(^|\/)application_default_credentials\.json$/,
  /(^|\/)credentials\.json$/,
  /\.(pem|key|p12|pfx|keystore|jks)$/,
]
const SECURITY_CONFIG = [/(^|\/)\.openbots\//, /(^|\/)\.git\/config$/, /(^|\/)\.gitconfig$/]

/**
 * A staged script is code, not a command line. Its source is read for the effects a per-language
 * adapter can name, but it is never tokenized as shell text: a first word like `import` says nothing
 * about what the script does, and treating it as an unknown executable would understate a deletion
 * in the same file.
 */
const SCRIPT_REMOVE = [
  /\bshutil\.rmtree\s*\(/,
  /\bos\.(?:remove|unlink|rmdir)\s*\(/,
  /\bPath\s*\([^)]*\)\s*\.\s*(?:unlink|rmdir)\s*\(/,
  /\.(?:unlink|rmdir)\s*\(\s*\)/,
  /\bsend2trash\s*\(/,
  /\bsubprocess\.[a-z_]+\s*\([^)]*\b(?:rm|del|erase|rd|rmdir)\b/i,
  /\bos\.(?:system|popen|execv?[a-z]*)\s*\([^)]*\b(?:rm|del|erase|rd|rmdir)\b/i,
]
const SCRIPT_DIRECTORY_REMOVE = [/\bshutil\.rmtree\s*\(/, /\bos\.rmdir\s*\(/, /\brimraf\b/, /\brm\s+-[a-z]*r/i]
const SCRIPT_DATABASE = [
  /\b(?:sqlite3|psycopg2?|pymysql|MySQLdb|sqlalchemy|asyncpg|pymongo)\b/,
  /\b(?:drop\s+(?:table|database|schema)|truncate\s+table|delete\s+from|alter\s+table)\b/i,
]
const SCRIPT_CREDENTIAL = [
  /\.env\b/,
  /\.ssh[\\/]/,
  /id_(?:rsa|dsa|ecdsa|ed25519)\b/,
  /\.aws[\\/]/,
  /\.npmrc\b/,
  /\.netrc\b/,
  /\.git-credentials\b/,
  /\b(?:keyring|keychain)\b/i,
]

/**
 * Whether this request describes a staged script. Both identifying fields are required, so a caller
 * cannot have ordinary shell text downgraded by naming only one of them.
 */
const isScript = (metadata: Record<string, unknown>) =>
  metadata.kind === "script_execute" && isRecord(metadata.script)

/**
 * The conservative classification for arbitrary script source: execution itself is unknown, and an
 * operation the source names explicitly adds its own category. Deliberately never low: the source
 * can load modules, evaluate text and reach the host, so a successful scan is not a promise.
 */
function classifyScript(metadata: Record<string, unknown>): Classification {
  const source = typeof metadata.command === "string" ? metadata.command : ""
  const categories = new Set<Permission.CriticalCategory>(["destructive_shell"])
  if (SCRIPT_REMOVE.some((pattern) => pattern.test(source))) {
    categories.add("file_delete")
    if (SCRIPT_DIRECTORY_REMOVE.some((pattern) => pattern.test(source))) categories.add("folder_delete")
  }
  if (SCRIPT_DATABASE.some((pattern) => pattern.test(source))) categories.add("database_change")
  if (SCRIPT_CREDENTIAL.some((pattern) => pattern.test(source))) categories.add("security_credential_change")
  return { categories: Array.from(categories), unknown: true }
}

export function classify(input: Input): Classification | undefined {
  const metadata = input.metadata ?? {}
  if (input.action === "shell" && isScript(metadata)) return classifyScript(metadata)
  if (input.action === "shell") return classifyShell(input, metadata)
  if (input.action === "edit" || input.action === "write" || input.action === "patch")
    return classifyPaths(input.resources)
  if (input.action === "browser.sensitive") return { categories: ["browser_action"], unknown: false }
  if (input.action === "external_cli" || input.action === "cli")
    return { categories: ["external_cli_operation"], unknown: true }
  if (typeof metadata.server === "string" && typeof metadata.tool === "string") return classifyMcp(metadata)
  return undefined
}

/**
 * Whether this project's policy refuses to run an external CLI agent at all. OpenBots hands the
 * whole turn to that process, so it cannot review the file, shell, or Git operations the agent
 * performs on its own: only an explicit deny is enforceable, and everything else is an unmediated
 * boundary rather than a protected one.
 */
export function externalCli(settings: Permission.ApprovalSettings): { blocked: false } | { blocked: true; message: string } {
  const classification = classify({ action: "external_cli", resources: [] })
  if (!classification || resolve(classification, settings) !== "deny") return { blocked: false }
  return {
    blocked: true,
    message:
      "This project's permission settings deny external CLI operations. OpenBots cannot review the file, shell, or Git actions an external agent performs on its own, so it will not start one here. Allow external CLI operations in Edit Project → Permissions to run it.",
  }
}

/** The project answer for a classified action, independent of the agent's own authorization. */
export function resolve(
  classification: Classification,
  settings: Permission.ApprovalSettings,
): Permission.CategoryPermission {
  const answer = (category: Permission.CriticalCategory): Permission.CategoryPermission => {
    if (settings.mode === "allow") return "allow"
    if (settings.mode === "ask") return "ask"
    return settings.categories[category] ?? "ask"
  }
  const answers = classification.categories.map(answer)
  const effect = answers.includes("deny") ? "deny" : answers.includes("ask") ? "ask" : "allow"
  return effect === "allow" && classification.unknown ? "ask" : effect
}

function classifyPaths(resources: readonly string[]): Classification | undefined {
  const paths = resources.map((resource) => resource.replaceAll("\\", "/").toLowerCase())
  const sensitive = paths.some((resource) => SENSITIVE_FILE.some((pattern) => pattern.test(resource)))
  const security = paths.some((resource) => SECURITY_CONFIG.some((pattern) => pattern.test(resource)))
  const categories: Permission.CriticalCategory[] = []
  if (sensitive) categories.push("sensitive_overwrite")
  if (security || sensitive) categories.push("security_credential_change")
  if (categories.length === 0) return undefined
  return { categories, unknown: false }
}

function classifyShell(input: Input, metadata: Record<string, unknown>): Classification | undefined {
  const command = typeof metadata.command === "string" ? metadata.command : undefined
  // A shell assertion without its command cannot be inspected, so it may not be auto-approved.
  if (command === undefined) return { categories: ["destructive_shell"], unknown: true }
  const directory =
    typeof metadata.workdir === "string" ? metadata.workdir : typeof input.directory === "string" ? input.directory : undefined
  const categories = new Set<Permission.CriticalCategory>()
  let unknown = false

  // A payload piped into an interpreter is not the command the tokenizer sees.
  if (/\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\|\s*(?:python[0-9.]*|perl|ruby|node|iex|invoke-expression)\b/i.test(command))
    unknown = true

  for (const segment of segments(expandSubstitutions(command))) {
    const words = tokenize(segment)
    if (words.length === 0) continue
    const result = classifySegment(words, directory)
    result.categories.forEach((category) => categories.add(category))
    unknown = unknown || result.unknown
    // `echo TOKEN=x > .env` writes the same file the edit tool would, so a redirection is judged by
    // the path it writes; otherwise the category a credential file protects is bypassed by spelling
    // the write as a shell command.
    for (const category of classifyPaths(writeTargets(segment))?.categories ?? []) categories.add(category)
  }

  if (unknown && categories.size === 0) categories.add("destructive_shell")
  if (categories.size === 0 && !unknown) return undefined
  return { categories: Array.from(categories), unknown }
}

function classifySegment(words: readonly string[], directory: string | undefined): Classification {
  const normalized = [...words]
  let unknown = false
  // Leading assignments, wrappers and privilege escalations do not change what runs; they only make
  // the effective environment harder to predict.
  while (normalized.length > 0) {
    const head = normalized[0]!.toLowerCase()
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(head)) {
      normalized.shift()
      continue
    }
    if (["env", "command", "builtin"].includes(head)) {
      normalized.shift()
      continue
    }
    // Timing and scheduling wrappers do not change what runs, so inspect the wrapped command instead.
    if (["time", "timeout", "nice", "nohup", "stdbuf", "coproc"].includes(head)) {
      normalized.shift()
      while (normalized.length > 0 && /^(?:-\S*|\+\S*|\d+(?:\.\d+)?[smhd]?)$/.test(normalized[0]!)) normalized.shift()
      continue
    }
    if (["sudo", "doas", "runas", "su"].includes(head)) {
      unknown = true
      normalized.shift()
      continue
    }
    break
  }
  if (normalized.length === 0) return { categories: [], unknown }

  const result = classifyWords(normalized, directory)
  // A wrapper that hid part of the command makes every verdict less certain, even a specific one.
  return { categories: result.categories, unknown: result.unknown || unknown }
}

function classifyWords(words: readonly string[], directory: string | undefined): Classification {
  const name = executable(words[0]!)
  const args = words.slice(1)
  const flags = args.filter((arg) => arg.startsWith("-") || arg.startsWith("/"))
  const targets = args.filter((arg) => !arg.startsWith("-"))
  const joined = args.join(" ")

  // A script runs code this classifier cannot read, so it is trusted only when its own name says
  // what it does. `./gradlew build` stays ordinary; `./scripts/clean.sh` and `sh ./nuke.sh` ask.
  const script =
    SCRIPT.test(words[0]!) && !INTERPRETERS.has(name)
      ? words[0]!
      : INTERPRETERS.has(name)
        ? args.find((arg) => !arg.startsWith("-") && SCRIPT.test(arg))
        : undefined
  if (script && DESTRUCTIVE_SCRIPT.test(path.basename(script)))
    return { categories: ["destructive_shell", "file_delete"], unknown: true }
  if (INTERPRETERS.has(name) && inlineCode(name, args)) return { categories: ["destructive_shell"], unknown: true }
  if (["eval", "exec", "xargs", "iex", "invoke-expression"].includes(name))
    return { categories: ["destructive_shell"], unknown: true }
  if (name === "find" && args.some((arg) => arg === "-exec" || arg === "-execdir" || arg === "-delete"))
    return { categories: ["destructive_shell"], unknown: true }
  if (/(?:base64\s+(?:-d|--decode))|certutil\s+-decode|frombase64string/i.test(joined))
    return { categories: ["destructive_shell"], unknown: true }

  if (DELETE.has(name)) return classifyDelete(targets, flags, directory)
  if (name === "git") return classifyGit(args, directory)
  if (classifyDatabase(name, args)) return { categories: ["database_change"], unknown: false }
  if (DESTRUCTIVE.has(name)) {
    const security = ["reg", "takeown", "icacls"].includes(name) && args.some((arg) => /delete|add|set|grant/i.test(arg))
    if (security) return { categories: ["security_credential_change"], unknown: false }
    return { categories: ["destructive_shell"], unknown: false }
  }
  if ((name === "chmod" || name === "chown" || name === "attrib") && flags.some((flag) => /^-r/i.test(flag)))
    return { categories: ["destructive_shell"], unknown: false }
  if (["ssh-keygen", "ssh-add", "cmdkey", "keytool", "security", "certutil"].includes(name))
    return { categories: ["security_credential_change"], unknown: false }
  if (name === "gh" && args[0] === "auth") return { categories: ["security_credential_change"], unknown: false }
  if (["aws", "gcloud", "az"].includes(name) && args.some((arg) => /^(login|configure|auth)$/.test(arg)))
    return { categories: ["security_credential_change"], unknown: false }
  if (name === "npm" && args[0] === "config" && args[1] === "set")
    return { categories: ["security_credential_change"], unknown: false }
  // A command that names the file it writes is judged by that file, exactly as the edit tool is.
  const write = classifyPaths(writtenPaths(name, flags, targets))
  if (write) return write
  return { categories: [], unknown: false }
}

const COPIERS = new Set(["cp", "mv", "install", "copy", "move"])
const WRITERS = new Set(["tee", "truncate", "set-content", "add-content", "out-file", "clear-content", "new-item"])

/** Files a command writes in place, which this classifier has to read from its arguments. */
function writtenPaths(name: string, flags: readonly string[], targets: readonly string[]): string[] {
  if (name === "tee") return [...targets]
  // A copy writes its destination; the source it reads is not what the command changes.
  if (COPIERS.has(name)) return targets.slice(-1)
  if (WRITERS.has(name)) return [...targets]
  // Only an in-place edit rewrites the file; a filtered read leaves every path untouched.
  if (name === "sed" && flags.some((flag) => flag.startsWith("-i") || flag.startsWith("--in-place")))
    return targets.slice(1)
  return []
}

/**
 * Files a segment writes through a redirection. The tokenizer reads `>` as its own word, so the target
 * after it is a bare path the command classifier would otherwise never see. A file descriptor
 * (`2>&1`) names no file and is skipped.
 */
function writeTargets(segment: string): string[] {
  return Array.from(
    segment.matchAll(/(?:^|[^>|&])>{1,2}\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g),
    (match) => match[1] ?? match[2] ?? match[3]!,
  )
}

function classifyDelete(
  targets: readonly string[],
  flags: readonly string[],
  directory: string | undefined,
): Classification {
  const recursive = flags.some((flag) => /^-{0,2}(?:r|rf|fr|recursive|recurse)\b/i.test(flag) || /^\/s$/i.test(flag))
  const bulk = targets.length > 1 || targets.some((target) => /[*?]|\{.*,.*\}/.test(target))
  const categories = new Set<Permission.CriticalCategory>(["file_delete"])
  if (recursive) categories.add("folder_delete")
  if (bulk) categories.add("bulk_delete")
  const project = targets.some((target) => removesProject(target, directory))
  if (project) categories.add("project_worktree_delete")
  return { categories: Array.from(categories), unknown: false }
}

function removesProject(target: string, directory: string | undefined): boolean {
  if (directory === undefined) return false
  const project = path.resolve(directory)
  const resolved = path.resolve(project, target)
  const relative = path.relative(resolved, project)
  // The project itself, or one of its ancestors, goes with the target.
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) return true
  return path.basename(resolved) === ".git" || resolved === path.join(project, ".git")
}

function classifyDatabase(name: string, args: readonly string[]): boolean {
  if (name === "dropdb" || name === "createdb") return true
  if (name === "prisma") return args.some((arg, index) => arg === "reset" || (arg === "push" && args[index - 1] === "db"))
  if (name === "drizzle-kit") return args[0] === "drop" || args[0] === "push"
  // A database client only changes data when its statement does; a plain query stays read-only.
  return DATABASE.has(name) && DATABASE_SQL.test(args.join(" "))
}

function classifyGit(args: readonly string[], directory: string | undefined): Classification {
  // `git -C repo clean -fd` and `git --no-pager reset --hard` are the same operations as their
  // unflagged spellings, so the subcommand is read past the global options that precede it.
  const index = firstGitWord(args)
  const sub = args[index]
  const rest = args.slice(index + 1)
  const flags = rest.filter((arg) => arg.startsWith("-"))
  const targets = rest.filter((arg) => !arg.startsWith("-"))
  if (sub === "reset" && flags.some((flag) => flag === "--hard" || flag === "--merge"))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "clean" && flags.some((flag) => /^-[a-z]*f/i.test(flag)))
    return { categories: ["destructive_git", "file_delete"], unknown: false }
  // `--delete` removes a remote ref, a leading `:` is the same deletion spelled as a refspec, and a
  // leading `+` forces one the way `-f` does.
  if (
    sub === "push" &&
    (flags.some((flag) => /^(--force|--force-with-lease|-f)/.test(flag)) ||
      flags.includes("--delete") ||
      targets.some((target) => target.startsWith(":") || target.startsWith("+")))
  )
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "branch" && flags.some((flag) => /^-(?:D|d|--delete)$/.test(flag)))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "tag" && flags.some((flag) => /^-(?:d|--delete)$/.test(flag)))
    return { categories: ["destructive_git"], unknown: false }
  // These discard tracked work even though they do not rewrite history. Unstaging from the index
  // alone keeps the worktree's bytes, so it is not classified.
  if (sub === "restore" && !(flags.includes("--staged") && !flags.includes("--worktree")))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "checkout" && (rest.includes("--") || targets.some((target) => target === "." || target.startsWith("./"))))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "stash" && targets.some((target) => target === "drop" || target === "clear"))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "worktree" && targets[0] === "remove") {
    const categories: Permission.CriticalCategory[] = ["destructive_git", "project_worktree_delete"]
    if (targets.some((target) => removesProject(target, directory))) categories.push("folder_delete")
    return { categories, unknown: false }
  }
  if (sub === "filter-branch") return { categories: ["destructive_git"], unknown: false }
  if (sub === "credential" && targets.length > 0) return { categories: ["security_credential_change"], unknown: false }
  return { categories: [], unknown: false }
}

/**
 * The subcommand's position, skipping global options and the values they consume. A global option
 * that is not recognized still moves past its `-X` spelling, so an unknown wrapper cannot hide the
 * word that decides what runs.
 */
function firstGitWord(args: readonly string[]): number {
  const takesValue = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"])
  let index = 0
  while (index < args.length) {
    const arg = args[index]!
    if (arg === "--") return index + 1
    if (takesValue.has(arg)) {
      index += 2
      continue
    }
    if (!arg.startsWith("-")) return index
    index += 1
  }
  return index
}

function classifyMcp(metadata: Record<string, unknown>): Classification {
  const tool = typeof metadata.tool === "string" ? metadata.tool : ""
  const input = isRecord(metadata.input) ? metadata.input : {}
  const name = tool.toLowerCase().replace(/[^a-z0-9]+/g, "_")
  const paths = mcpPaths(input)
  const categories = new Set<Permission.CriticalCategory>(["mcp_operation"])
  let unknown = false

  // A server runs whatever its own tool does internally, so the tool name and its arguments are the
  // only trustworthy signal. A read-only-sounding name does not lower the risk on its own, and a
  // description written by the server is never consulted.
  if (/(?:^|_)(?:shell|bash|powershell|cmd|exec|spawn|terminal|command)(?:_|$)/.test(name) && /(?:run|exec|command|shell|spawn)/.test(name)) {
    categories.add("destructive_shell")
    unknown = true
  }
  const removes = /(?:^|_)(?:delete|remove|unlink|rm|rmdir|trash|erase|purge|wipe)(?:_|$)/.test(name)
  const namesPath = /(?:file|files|path|paths|dir|directory|folder|tree|entry|entries|resource)/.test(name)
  if (removes && (namesPath || paths.length > 0)) {
    categories.add("file_delete")
    if (/(?:dir|directory|folder|tree|recursive|all|batch|bulk)/.test(name)) categories.add("folder_delete")
    if (paths.length > 1) categories.add("bulk_delete")
  }
  if (/(?:write|edit|update|create|save|patch|overwrite|append|upload|put)/.test(name)) {
    for (const category of classifyPaths(paths)?.categories ?? []) categories.add(category)
  }
  if (/(?:sql|query|database|db)(?:_|$)/.test(name) && mcpStatements(input).some((statement) => DATABASE_SQL.test(statement)))
    categories.add("database_change")
  if (/(?:credential|credentials|secret|secrets|token|tokens|api_key|apikey|password|ssh_key)/.test(name) && !/^(?:get|read|list|search|find|fetch)/.test(name))
    categories.add("security_credential_change")

  return { categories: Array.from(categories), unknown }
}

const MCP_PATH_KEYS = /^(?:path|paths|file|files|filename|filenames|dir|dirs|directory|directories|folder|folders|target|targets|root|roots|source|destination)$/i

/** Paths an MCP tool names explicitly, which is what its category is decided from. */
function mcpPaths(input: Record<string, unknown>): string[] {
  return Object.entries(input).flatMap(([name, value]) => {
    if (isRecord(value)) return mcpPaths(value)
    if (!MCP_PATH_KEYS.test(name)) return []
    if (typeof value === "string") return [value]
    if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string")
    return []
  })
}

/** Statement-shaped arguments, so a query tool is judged by the SQL it would run. */
function mcpStatements(input: Record<string, unknown>): string[] {
  return Object.values(input).flatMap((value) => {
    if (typeof value === "string") return [value]
    if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string")
    return []
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function inlineCode(name: string, args: readonly string[]): boolean {
  if (["sh", "bash", "zsh", "dash", "ksh", "fish", "cmd"].includes(name))
    return args.some((arg) => arg === "-c" || arg === "/c" || arg === "/k")
  if (["powershell", "pwsh"].includes(name))
    return args.some((arg) => /^-(?:c|command|enc|encodedcommand)$/i.test(arg))
  return args.some((arg) => arg === "-c" || arg === "-e" || arg === "--eval")
}

/** One command name without a path, a Windows extension, or PowerShell's case folding. */
function executable(word: string): string {
  return path.basename(word.replaceAll("\\", "/")).toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "")
}

/**
 * Command substitutions, backticks and PowerShell script blocks contain commands the outer
 * tokenizer would otherwise read as one opaque word. Turning their delimiters into separators lets
 * the classifier inspect what they run instead of trusting the wrapper.
 */
function expandSubstitutions(command: string): string {
  return command.replace(/\$\(|[)`{}]/g, ";")
}

function segments(command: string): string[] {
  return command
    .replaceAll("\r\n", "\n")
    .split(/&&|\|\||;|\||&|\n/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
}

function tokenize(segment: string): string[] {
  return (segment.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((word) => word.replace(/^["']|["']$/g, ""))
}
