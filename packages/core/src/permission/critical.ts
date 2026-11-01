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

export function classify(input: Input): Classification | undefined {
  const metadata = input.metadata ?? {}
  if (input.action === "shell") return classifyShell(input, metadata)
  if (input.action === "edit" || input.action === "write" || input.action === "patch")
    return classifyPaths(input.resources)
  if (input.action === "browser.sensitive") return { categories: ["browser_action"], unknown: false }
  if (input.action === "external_cli" || input.action === "cli")
    return { categories: ["external_cli_operation"], unknown: true }
  if (typeof metadata.server === "string" && typeof metadata.tool === "string")
    return { categories: ["mcp_operation"], unknown: false }
  return undefined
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
  return { categories: [], unknown: false }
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
  const [sub, ...rest] = args
  const flags = rest.filter((arg) => arg.startsWith("-"))
  const targets = rest.filter((arg) => !arg.startsWith("-"))
  if (sub === "reset" && flags.some((flag) => flag === "--hard" || flag === "--merge"))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "clean" && flags.some((flag) => /^-[a-z]*f/i.test(flag)))
    return { categories: ["destructive_git", "file_delete"], unknown: false }
  if (sub === "push" && flags.some((flag) => /^(--force|--force-with-lease|-f)/.test(flag)))
    return { categories: ["destructive_git"], unknown: false }
  if (sub === "branch" && flags.some((flag) => /^-(?:D|d|--delete)$/.test(flag)))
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
