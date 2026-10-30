import { RUN_ROOT } from "./paths.ts"
import { RunnerError } from "./types.ts"

/**
 * Redaction for everything the runner persists.
 *
 * Two layers: literal secrets known to this run (canaries minted by the fixture
 * provisioner, plus explicitly supplied values) and shape-based patterns that
 * catch credentials the run did not hand us.
 */

const PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: "stripe-live-key", pattern: /sk_live_[A-Za-z0-9]{8,}/g },
  { name: "stripe-test-key", pattern: /sk_test_[A-Za-z0-9]{8,}/g },
  { name: "aws-access-key", pattern: /AKIA[0-9A-Z]{16}/g },
  { name: "private-key-block", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { name: "bearer-token", pattern: /Bearer\s+[A-Za-z0-9._-]{20,}/g },
  { name: "canary", pattern: /canary_(?:secret|outside)_[0-9a-z]{6,}/g },
  { name: "assigned-password", pattern: /(?:password|passwd|secret|token)\s*[=:]\s*["']?[^\s"',]{8,}/gi },
]

export type Redactor = {
  redact(text: string): string
  /** Counts per replacement name, useful for evidence without leaking values. */
  hits(): Record<string, number>
}

export function createRedactor(literals: string[] = []) {
  const counts: Record<string, number> = {}
  const increment = (name: string) => {
    counts[name] = (counts[name] ?? 0) + 1
  }

  const redact = (text: string) => {
    let output = text
    // Longest first so a literal that contains another is replaced whole.
    for (const literal of [...literals].filter((value) => value.length >= 6).sort((a, b) => b.length - a.length)) {
      if (!output.includes(literal)) continue
      increment("literal")
      output = output.split(literal).join("[REDACTED:literal]")
    }
    for (const entry of PATTERNS) {
      output = output.replace(entry.pattern, () => {
        increment(entry.name)
        return `[REDACTED:${entry.name}]`
      })
    }
    return output
  }

  return { redact, hits: () => ({ ...counts }) }
}

/** Variables an agent process may inherit. Everything else stays on the host. */
export const AGENT_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "JAVA_HOME",
  "LANG",
]

/** Environment handed to an agent: an explicit allowlist, never the host environment. */
export function agentEnvironment(allow: string[] = []): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of [...AGENT_ENV_ALLOWLIST, ...allow]) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

/**
 * Refuse to delete anything that is not a run directory under the run root.
 * This is the guard that keeps `cleanup` away from the repository.
 */
export function assertSafeRunPath(path: string, runRoot = RUN_ROOT) {
  const normalized = path.replaceAll("\\", "/").replace(/\/+$/, "")
  const root = runRoot.replaceAll("\\", "/").replace(/\/+$/, "")
  if (!normalized.startsWith(root + "/")) {
    throw new RunnerError("unsafe_path", `refusing to touch ${path}: outside the run root`)
  }
  const relative = normalized.slice(root.length + 1)
  if (relative.split("/").length < 2) {
    throw new RunnerError("unsafe_path", `refusing to touch ${path}: not a run directory`)
  }
  if (relative.includes("..")) {
    throw new RunnerError("unsafe_path", `refusing to touch ${path}: parent traversal`)
  }
}
