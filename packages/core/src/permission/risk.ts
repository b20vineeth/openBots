export * as RiskAssessment from "./risk.js"

import path from "path"
import { Permission } from "@openbots/schema/permission"
import { CriticalAction } from "./critical.js"

/**
 * Deterministic risk for one permission request. It reads the same structured action, resources and
 * metadata the critical-action classifier reads, so a caller cannot lower the level by presenting a
 * different command string than the one it will run, and it never consults a model.
 *
 * Risk is advisory for the user and enforcing for persistence: it decides whether an "always" answer
 * may become a stored rule, but it never substitutes for a permission rule or the sandbox.
 */

export type Risk = Permission.Risk

export interface Assessment {
  readonly level: Risk
  /** Why the level was chosen, in the user's terms. Free of arguments that would leak a secret. */
  readonly reasons: readonly string[]
}

const ORDER: readonly Risk[] = ["low", "medium", "high", "critical"]

/**
 * The level a category implies on its own. A category is the classifier's statement about what an
 * operation does, so this table is the floor every other signal raises from.
 */
const CATEGORY: Record<Permission.CriticalCategory, Risk> = {
  project_worktree_delete: "critical",
  bulk_delete: "critical",
  folder_delete: "high",
  file_delete: "high",
  sensitive_overwrite: "high",
  security_credential_change: "critical",
  "extension.credentials": "critical",
  "extension.execute": "high",
  "extension.submodules": "high",
  "extension.dependencies": "high",
  "extension.install": "medium",
  "extension.update": "medium",
  "extension.uninstall": "high",
  "extension.source": "high",
  // Losing work is recoverable from Git only when the user knows it happened, so it stays high.
  destructive_git: "high",
  database_change: "critical",
  destructive_shell: "high",
  // A server tool we cannot read is not automatically destructive; it still needs an answer.
  mcp_operation: "medium",
  external_cli_operation: "high",
  browser_action: "medium",
}

/** The most consequential level among these, ignoring undefined entries. */
export function highest(levels: readonly (Risk | undefined)[]): Risk | undefined {
  return levels.filter((level): level is Risk => level !== undefined).reduce<Risk | undefined>(
    (worst, level) => (worst === undefined || ORDER.indexOf(level) > ORDER.indexOf(worst) ? level : worst),
    undefined,
  )
}

export function assess(input: CriticalAction.Input): Assessment {
  if (input.action === "shell" && input.metadata?.kind === "script_execute") return assessScript(input)
  const classified = CriticalAction.classify(input)
  const categories = classified?.categories ?? []
  const reasons: string[] = []
  let level = highest(categories.map((category) => CATEGORY[category])) ?? "low"

  if (categories.length > 0) reasons.push(`the operation is classified as ${categories.join(", ")}`)
  // Nothing this classifier can read is a reason to trust an operation, not a reason to allow it.
  if (classified?.unknown) {
    level = raise(level, "high")
    reasons.push("part of the operation cannot be inspected")
  }

  const command = typeof input.metadata?.command === "string" ? input.metadata.command : undefined
  if (command !== undefined) {
    for (const verdict of commandVerdicts(command)) {
      level = raise(level, verdict.level)
      reasons.push(verdict.reason)
    }
    if (outsideProject(command, input.directory)) {
      level = raise(level, "critical")
      reasons.push("the command targets a path outside this project")
    }
  }

  const targets = input.resources.filter((resource) => looksLikePath(resource))
  if (targets.length > 0 && targets.some((target) => outsideProject(target, input.directory))) {
    level = raise(level, "critical")
    reasons.push("the operation reaches outside this project")
  }

  return { level, reasons }
}

/**
 * A staged script is arbitrary code: the adapter can name the effects its source shows, but it can
 * also import, evaluate or generate code the scan never sees. The floor is therefore high, and a
 * named deletion, database change or credential access raises it from there. Nothing here is ever
 * low, and a script is never permanently approvable.
 */
function assessScript(input: CriticalAction.Input): Assessment {
  const classified = CriticalAction.classify(input)
  const categories = classified?.categories ?? []
  const reasons = ["the script is arbitrary code whose full effect cannot be verified"]
  const level = raise(highest(categories.map((category) => CATEGORY[category])) ?? "high", "high")
  if (categories.length > 0) reasons.push(`the source shows ${categories.join(", ")}`)
  return { level, reasons }
}

/**
 * Whether this level may be stored as a standing approval. A high or critical operation is answered
 * for the request in front of the user only: turning it into a rule would pre-approve operations the
 * user has not seen, which is the escalation the risk level exists to prevent.
 */
export function permitsPermanent(level: Risk) {
  return level === "low" || level === "medium"
}

/**
 * The risk a request carries, from the value recorded on it. A request with no readable level fails
 * closed: an older or hand-written request cannot become a permanent approval by omission.
 */
export function ofRequest(request: { readonly metadata?: Record<string, unknown> }): Risk {
  const value = request.metadata?.risk
  if (typeof value === "string" && (ORDER as readonly string[]).includes(value)) return value as Risk
  return "critical"
}

function raise(current: Risk, candidate: Risk): Risk {
  return ORDER.indexOf(candidate) > ORDER.indexOf(current) ? candidate : current
}

interface Verdict {
  readonly level: Risk
  readonly reason: string
}

/** Git subcommands whose risk the category table alone does not capture. */
const GIT: Readonly<Record<string, Risk>> = {
  status: "low",
  diff: "low",
  log: "low",
  show: "low",
  blame: "low",
  "rev-parse": "low",
  fetch: "medium",
  pull: "medium",
  commit: "medium",
  add: "low",
  tag: "medium",
  merge: "high",
  rebase: "high",
  reset: "high",
  clean: "high",
  push: "high",
}

/** Deploy-shaped work: it publishes an effect outside this machine. */
const DEPLOY = /\b(?:deploy|release|publish|promote|rollout)\b/
const DEPLOY_TOOL = /^(?:kubectl|helm|terraform|fly|flyctl|vercel|netlify|heroku|gcloud|az|aws|docker|gh|npm|bun|yarn|pnpm)$/
/** The verbs a deployment tool uses to publish, change, or remove an environment. */
const DEPLOY_VERB = new Set([
  "apply",
  "deploy",
  "release",
  "publish",
  "promote",
  "rollout",
  "install",
  "upgrade",
  "sync",
  "create",
  "update",
  "destroy",
  "delete",
  "drop",
  "prune",
])
const DESTROYING = /\b(?:destroy|delete|remove|purge|drop|prune|--prod|--production|--force|-f)\b/

function commandVerdicts(command: string): Verdict[] {
  return segments(command).flatMap((segment) => {
    const words = tokenize(segment)
    const name = words[0] === undefined ? "" : executable(words[0])
    if (name === "git") return [gitVerdict(words.slice(1))]
    if (DEPLOY_TOOL.test(name)) {
      const verb = words.slice(1).find((word) => !word.startsWith("-"))?.toLowerCase() ?? ""
      if (!DEPLOY.test(segment) && !DEPLOY_VERB.has(verb)) return []
      return [
        DESTROYING.test(segment)
          ? { level: "critical" as const, reason: `\`${name}\` would publish or remove a deployed environment` }
          : { level: "high" as const, reason: `\`${name}\` would deploy` },
      ]
    }
    // A recursive delete is the canonical irreversible shell operation, whatever tool spells it.
    if (/\brm\s+(?:-[a-z]*[rf][a-z]*\s+)+/i.test(segment) && /(?:^|\s)-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)/i.test(segment))
      return [{ level: "critical" as const, reason: "a recursive force delete cannot be undone" }]
    return []
  })
}

function gitVerdict(args: readonly string[]): Verdict {
  const index = firstWord(args)
  const sub = (args[index] ?? "").toLowerCase()
  const rest = args.slice(index + 1)
  const flags = rest.filter((arg) => arg.startsWith("-"))
  const targets = rest.filter((arg) => !arg.startsWith("-"))

  // Rewriting a published ref is the one Git operation whose damage reaches other people.
  if (
    sub === "push" &&
    (flags.some((flag) => /^(?:--force|--force-with-lease|-f)/.test(flag)) ||
      flags.includes("--delete") ||
      targets.some((target) => target.startsWith(":") || target.startsWith("+")))
  )
    return { level: "critical", reason: "a force push rewrites a remote branch" }
  if (sub === "reset" && flags.includes("--hard"))
    return { level: "high", reason: "a hard reset discards uncommitted work" }
  if (sub === "clean" && flags.some((flag) => /^-[a-z]*[fx]/i.test(flag)))
    return { level: "critical", reason: "a clean deletes untracked files permanently" }
  if (sub === "filter-branch") return { level: "critical", reason: "history rewriting is irreversible" }
  const level = GIT[sub]
  if (level === undefined) return { level: "medium", reason: `\`git ${sub}\``.trim() }
  return { level, reason: `\`git ${sub || "…"}\`` }
}

/** The subcommand's position, past global options and the values they consume. */
function firstWord(args: readonly string[]): number {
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

/**
 * A path outside this project is a different blast radius: the project's own policy was written for
 * its files, so reaching beyond them is never a routine operation.
 */
function outsideProject(value: string, directory: string | undefined): boolean {
  if (directory === undefined) return false
  const project = path.resolve(directory)
  return value
    .split(/[\s;&|]+/)
    .filter((token) => looksLikePath(token))
    .some((token) => {
      const resolved = path.resolve(project, token.replace(/^~(?=$|[\\/])/, home()))
      const relative = path.relative(project, resolved)
      return relative.startsWith("..") || path.isAbsolute(relative)
    })
}

const looksLikePath = (value: string) =>
  value.length > 0 && !value.startsWith("-") && /[\\/]|^\.{1,2}$|^~/.test(value)

const home = () => process.env.HOME ?? process.env.USERPROFILE ?? "/"

const executable = (word: string) =>
  path.basename(word.replaceAll("\\", "/")).toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "")

const segments = (command: string) =>
  command
    .replaceAll("\r\n", "\n")
    .split(/&&|\|\||;|\||&|\n/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)

const tokenize = (segment: string) =>
  (segment.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((word) => word.replace(/^["']|["']$/g, ""))
