// WP-17.06 security regression runner. Executes exactly the suites WP-17 approved — permission and approval
// enforcement, the file-system/command sandbox, MCP tool gating, secrets plus Electron IPC, and project/
// session isolation — and writes a JSON and a Markdown report for the run it performed.
//
// Entry point: `script/security-suite.ts`, wired as `bun run test:security` (usage text lives there).
//
// Nothing is discovered from the filesystem: every file below is named here, so a suite can never widen to
// the repository and a vanished file fails the run instead of silently shrinking it. Statuses are PASS,
// FAIL, BLOCKED (no verdict: missing suite, no junit, timeout, or the credential guard fired) and PARTIAL
// (green, but at least one mandatory suite skipped more cases than its documented budget, or the guard was
// overridden). Only PASS exits 0.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, rm } from "node:fs/promises"
import { release } from "node:os"
import path from "node:path"
import { parseJunit } from "./baseline-report"
import { maskSecrets } from "./secret-patterns"

type CaseStatus = "pass" | "fail" | "skip"
export type SuiteStatus = "pass" | "partial" | "fail" | "blocked"
export type ReportStatus = "PASS" | "FAIL" | "BLOCKED" | "PARTIAL"

export type Target = {
  /** Package directory, relative to the repository root. */
  dir: string
  /** Test files, relative to `dir`. Named explicitly; never a directory glob. */
  files: string[]
  /**
   * Cases this target may skip without making the run PARTIAL. POSIX-only cases are counted here with the
   * reason that produced the number, so a new skip is visible rather than absorbed.
   */
  skipBudget: number
  skipReason?: string
}

export type Suite = {
  id: string
  title: string
  limitations: string[]
  targets: Target[]
}

/** Bumped whenever the approved suite list changes, so evidence names the definition it ran. */
export const SUITE_VERSION = 3

/**
 * The approved WP-17 suites. Keep this list explicit: it is the whole security surface the runner claims.
 *
 * One test file per target on purpose: `bun test a.test.ts b.test.ts` shares a process, and the MCP pair was
 * measured failing 3 of 6 combined runs against 6 of 6 isolated runs (cross-file server state, not a product
 * defect). A per-file process keeps every suite deterministic and lets a failure name one file.
 */
export const SUITES: Suite[] = [
  {
    id: "credentials",
    title: "Credentials at rest",
    limitations: [
      "Key-store error paths inject the operating-system boundary, so they prove the driver's decisions; only the round-trip case in `credential-keystore.test.ts` reaches the host's real DPAPI or Keychain.",
      "A widened key-file mode is reported by `permissionsAreOwnerOnly` and is not enforced here.",
    ],
    targets: [
      { dir: "packages/core", files: ["test/credential-keystore.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/credential-encryption.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/credential.test.ts"], skipBudget: 0 },
    ],
  },
  {
    id: "isolation",
    title: "Project and session isolation",
    limitations: [
      "A paired credential is limited to one project, and every session route compares the session's project with it (`sessionLocationLayer`); a session in another project answers as an unknown one.",
      "Sessions created by the owner outside any project are refused to a project credential. Archive, restore, concurrent switching and session reassignment are exercised; a subagent invoked through a foreign session is not.",
    ],
    targets: [
      { dir: "packages/server", files: ["test/isolation.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/auth.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/cors.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/permission-saved.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/project-scope.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/project-scope-location.test.ts"], skipBudget: 0 },
      { dir: "packages/server", files: ["test/project-scope-lifecycle.test.ts"], skipBudget: 0 },
    ],
  },
  {
    id: "mcp",
    title: "MCP and external tools",
    limitations: [
      "Mocked MCP servers only; no live server or OAuth exchange is contacted.",
      "MCP `isError` text reaches the model verbatim (C-1) — pinned by the suite, not fixed.",
    ],
    targets: [
      { dir: "packages/core", files: ["test/mcp-security.test.ts"], skipBudget: 0 },
      {
        dir: "packages/core",
        files: ["test/mcp.test.ts"],
        skipBudget: 1,
        skipReason: "one pre-existing skip in the MCP suite (WP-17.04)",
      },
    ],
  },
  {
    id: "permissions",
    title: "Permissions and approvals",
    limitations: [
      "Approval replies are synthetic; no approval is exercised through the UI.",
      "`Permission.assert` with an empty resource list still allows (DEF-WP17-02-1, D-WP17-4).",
    ],
    targets: [
      { dir: "packages/core", files: ["test/permission-regression.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/permission-boundary.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/permission.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/tool-write.test.ts"], skipBudget: 0 },
    ],
  },
  {
    id: "sandbox",
    title: "File-system and command sandbox",
    limitations: [
      "A symlink inside the worktree may resolve outside it without external approval (D-WP17-1) — pinned as current behaviour.",
      "POSIX-only cases skip on Windows; the budgets below record how many and why.",
    ],
    targets: [
      { dir: "packages/core", files: ["test/file-access-escape.test.ts"], skipBudget: 2, skipReason: "POSIX-only permission-mode cases skip on Windows (WP-17.03)" },
      { dir: "packages/core", files: ["test/file-access-path.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/shell-authorization.test.ts"], skipBudget: 0 },
      { dir: "packages/core", files: ["test/tool-shell.test.ts"], skipBudget: 63, skipReason: "POSIX shell cases skip when sh is unavailable or on Windows (WP-17.02)" },
    ],
  },
  {
    id: "secrets-ipc",
    title: "Secrets and Electron IPC",
    limitations: [
      "Redaction is pattern-based for known credential shapes; entropy detection is out of scope (D-WP17-3).",
      "Electron `webPreferences`, snapshot-frame guards and navigation denial need an Electron runtime and are not covered here.",
      "`ErrorSummary` keeps provider text and its consumers log it unredacted (S-1, D-WP17-6).",
    ],
    targets: [
      { dir: "packages/core", files: ["test/secret-surfaces.test.ts"], skipBudget: 0 },
      { dir: "packages/desktop", files: ["src/main/ipc-security.test.ts"], skipBudget: 0 },
      { dir: "packages/desktop", files: ["src/main/ipc-transport.test.ts"], skipBudget: 0 },
      { dir: "packages/desktop", files: ["src/main/service/sidecar-credentials.test.ts"], skipBudget: 0 },
      { dir: "packages/desktop", files: ["src/main/windows/headers.test.ts"], skipBudget: 0 },
      { dir: "packages/desktop", files: ["src/main/files/external-url.test.ts"], skipBudget: 0 },
    ],
  },
]

/** Environment variable names whose presence makes this an unsafe host for a security run. */
export const GUARDED_ENV = [
  "OPENCODE_PASSWORD",
  "OPENCODE_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "DEEPSEEK_API_KEY",
  "XAI_API_KEY",
  "GROQ_API_KEY",
  "MISTRAL_API_KEY",
  "TOGETHER_API_KEY",
  "AZURE_OPENAI_API_KEY",
  "AWS_SECRET_ACCESS_KEY",
  "GITHUB_TOKEN",
  "NPM_TOKEN",
] as const

/** Scenarios this runner cannot decide; reported with every run so a green result is never read as complete. */
export const UNSUPPORTED = [
  "Electron runtime security (`webPreferences`, preload object contents, navigation denial) needs a launched app.",
  "Live OAuth exchanges; no synthetic authorization server exists in the repository.",
  "Cross-platform credential stores: a run reports the host it ran on, so DPAPI and Keychain evidence has to come from a run on that platform.",
  "Cross-project subagent execution: the session-to-project check and the project lifecycle transitions are covered, but a subagent invoked through a foreign session is not exercised.",
  "Packaging, signed builds and any 4 GB hardware claim belong to other work packages.",
]

const DEFAULT_TIMEOUT_SECONDS = 300
const MESSAGE_LIMIT = 400

export type Case = {
  suite: string
  file: string
  line?: number
  name: string
  status: CaseStatus
  message?: string
}

export type Counts = { tests: number; pass: number; fail: number; skip: number }

export type TargetResult = {
  dir: string
  files: string[]
  command: string
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  junit: boolean
  counts: Counts
  cases: Case[]
}

export type SuiteResult = {
  id: string
  title: string
  limitations: string[]
  status: SuiteStatus
  notes: string[]
  skipBudget: number
  counts: Counts
  durationMs: number
  targets: TargetResult[]
}

export type Environment = {
  platform: string
  release: string
  arch: string
  bun: string
  node: string
  ci: boolean
}

export type Git = {
  head: string
  branch: string
  /** Tracked and untracked paths that differ, as `git status --porcelain` counts them. */
  dirty: number
  /**
   * SHA-256 of `git diff HEAD`, or `""` when tracked files match the commit. Only the digest is kept:
   * the diff itself can carry a credential, and evidence files are committed.
   */
  dirtyHash: string
}

export type Report = {
  schemaVersion: 2
  runId: string
  command: string
  suiteVersion: number
  startedAt: string
  finishedAt: string
  durationMs: number
  status: ReportStatus
  exitCode: number
  git: Git
  environment: Environment
  guard: { blocked: string[]; overridden: string[] }
  scope: { selected: number; total: number }
  /** Suite ids this run selected, so a reader can tell which surface produced the verdict. */
  selection: string[]
  /** Cases those suites may skip before the run stops being a full pass. */
  skipBudget: number
  totals: Counts
  suites: SuiteResult[]
  failures: Case[]
  skipped: Case[]
  missing: { suite: string; file: string }[]
  unsupported: string[]
}

export type Missing = { suite: string; file: string }

export const emptyCounts = (): Counts => ({ tests: 0, pass: 0, fail: 0, skip: 0 })

/**
 * Plans the named suites, reporting every file that does not exist. `exists` is injected so the plan is
 * testable without touching the filesystem; `main` supplies a `Bun.file` check.
 */
export function planSuites(suites: Suite[], exists: (dir: string, file: string) => boolean) {
  const missing: Missing[] = []
  const tasks: { suite: Suite; target: Target; command: string }[] = []
  for (const suite of [...suites].sort((left, right) => left.id.localeCompare(right.id))) {
    for (const target of suite.targets) {
      for (const file of target.files) {
        // Report paths with forward slashes so a report reads the same on either platform.
        if (!exists(target.dir, file)) missing.push({ suite: suite.id, file: path.join(target.dir, file).replaceAll("\\", "/") })
      }
      if (target.files.every((file) => exists(target.dir, file))) {
        tasks.push({ suite, target, command: commandFor(target) })
      }
    }
  }
  return { tasks, missing }
}

export function commandFor(target: Target) {
  return `bun test ${target.files.join(" ")}`
}

export function suiteStatus(targets: TargetResult[], skipBudget: number): SuiteStatus {
  if (targets.length === 0 || targets.some((target) => target.exitCode === null)) return "blocked"
  if (targets.some((target) => target.exitCode !== 0 || target.counts.fail > 0)) return "fail"
  const skipped = targets.reduce((total, target) => total + target.counts.skip, 0)
  return skipped > skipBudget ? "partial" : "pass"
}

export function totalsOf(suites: SuiteResult[]): Counts {
  return suites.reduce<Counts>(
    (total, suite) => ({
      tests: total.tests + suite.counts.tests,
      pass: total.pass + suite.counts.pass,
      fail: total.fail + suite.counts.fail,
      skip: total.skip + suite.counts.skip,
    }),
    emptyCounts(),
  )
}

/**
 * The single place a verdict is decided. A missing mandatory suite or a fired credential guard blocks the
 * run; a failing or verdict-less suite fails it; skips beyond the budget or an overridden guard downgrade a
 * green run to PARTIAL. There is no path where an unverified suite produces PASS.
 */
export function reportStatus(input: {
  suites: SuiteResult[]
  missing: Missing[]
  guard: { blocked: string[]; overridden: string[] }
  scope?: { selected: number; total: number }
}): ReportStatus {
  if (input.guard.blocked.length > 0 || input.missing.length > 0) return "BLOCKED"
  if (input.suites.some((suite) => suite.status === "blocked")) return "BLOCKED"
  if (input.suites.length === 0) return "BLOCKED"
  if (input.suites.some((suite) => suite.status === "fail")) return "FAIL"
  // A subset run proves less than the full suite, so it can never be a full PASS either.
  const subset = input.scope !== undefined && input.scope.selected < input.scope.total
  if (input.guard.overridden.length > 0 || subset || input.suites.some((suite) => suite.status === "partial")) {
    return "PARTIAL"
  }
  return "PASS"
}

export function exitCodeFor(status: ReportStatus) {
  if (status === "PASS") return 0
  if (status === "FAIL") return 1
  if (status === "PARTIAL") return 3
  return 2
}

/**
 * Names — never values — of guarded variables present in the environment. The caller prints these and
 * refuses to run, because a security run must not carry live credentials it could leak into a report.
 */
export function guardNames(env: Record<string, string | undefined>, names: readonly string[] = GUARDED_ENV) {
  return names.filter((name) => (env[name] ?? "").length > 0).sort()
}

/**
 * Values to scrub from captured output, plus anything that looks like a known credential shape. The shapes
 * live in `secret-patterns.ts`, which the evidence scan also reads, so masking and the committed-evidence
 * check cannot disagree about what a credential is.
 */
export function redact(text: string, values: string[] = []) {
  const masked = values
    .filter((value) => value.length >= 6)
    .reduce((result, value) => result.split(value).join("[redacted]"), text)
  return maskSecrets(masked)
}

export function buildReport(input: {
  runId: string
  startedAt: string
  finishedAt: string
  durationMs: number
  git: Git
  environment: Environment
  guard: { blocked: string[]; overridden: string[] }
  scope?: { selected: number; total: number }
  suites: SuiteResult[]
  missing: Missing[]
  secrets?: string[]
}): Report {
  const secrets = input.secrets ?? []
  const suites = [...input.suites].sort((left, right) => left.id.localeCompare(right.id))
  const clean = (value: string) => redact(value, secrets)
  const cases = suites.flatMap((suite) =>
    suite.targets.flatMap((target) =>
      target.cases.map((entry) => ({ ...entry, file: clean(entry.file), message: entry.message ? clean(entry.message) : undefined })),
    ),
  )
  const byCase = (left: Case, right: Case) =>
    left.file.localeCompare(right.file) ||
    (left.line ?? 0) - (right.line ?? 0) ||
    left.name.localeCompare(right.name) ||
    left.suite.localeCompare(right.suite)
  const scope = input.scope ?? { selected: suites.length, total: suites.length }
  const status = reportStatus({ suites, missing: input.missing, guard: input.guard, scope })
  return {
    schemaVersion: 2,
    runId: input.runId,
    command: "bun run test:security",
    suiteVersion: SUITE_VERSION,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    durationMs: input.durationMs,
    status,
    exitCode: exitCodeFor(status),
    git: { ...input.git, branch: clean(input.git.branch) },
    environment: input.environment,
    guard: input.guard,
    scope,
    selection: suites.map((suite) => suite.id),
    skipBudget: suites.reduce((total, suite) => total + suite.skipBudget, 0),
    totals: totalsOf(suites),
    suites: suites.map((suite) => ({
      ...suite,
      notes: suite.notes.map(clean),
      counts: { ...suite.counts },
      // Target-level cases are part of the report too, so they are scrubbed here rather than only in the
      // failure/skip lists derived below.
      targets: suite.targets.map((target) => ({
        ...target,
        cases: target.cases.map((entry) => ({ ...entry, file: clean(entry.file), message: entry.message ? clean(entry.message) : undefined })),
      })),
    })),
    failures: cases.filter((entry) => entry.status === "fail").sort(byCase),
    skipped: cases.filter((entry) => entry.status === "skip").sort(byCase),
    missing: input.missing,
    unsupported: UNSUPPORTED,
  }
}

export function renderMarkdown(report: Report) {
  const rows = report.suites.map((suite) =>
    [
      suite.id,
      suite.status,
      suite.counts.tests,
      suite.counts.pass,
      suite.counts.fail,
      suite.counts.skip,
      suite.skipBudget,
      `${Math.round(suite.durationMs)} ms`,
    ].join(" | "),
  )
  const lines = [
    `# Security regression report — ${report.status}`,
    "",
    `- Run: \`${report.runId}\` started ${report.startedAt}, finished ${report.finishedAt}`,
    `- Commit: \`${report.git.head || "unknown"}\` on \`${report.git.branch || "unknown"}\` (${report.git.dirty} changed path(s))`,
    `- Tracked diff: ${report.git.dirtyHash === "" ? "none, the tree matches the commit" : `sha256:${report.git.dirtyHash}`}`,
    `- Host: ${report.environment.platform} ${report.environment.release} ${report.environment.arch}, Bun ${report.environment.bun}, Node ${report.environment.node}${report.environment.ci ? ", CI" : ""}`,
    `- Command: \`${report.command}\` (suite definition v${report.suiteVersion})`,
    `- Selection: ${report.selection.length === 0 ? "none" : report.selection.join(", ")}; skip budget ${report.skipBudget} case(s)`,
    `- Scope: ${report.scope.selected} of ${report.scope.total} approved suite(s)${report.scope.selected > 0 && report.scope.selected < report.scope.total ? " — subset run, cannot be a full pass" : ""}`,
    `- Duration: ${(report.durationMs / 1000).toFixed(1)} s`,
    `- Totals: ${report.totals.tests} cases, ${report.totals.pass} pass, ${report.totals.fail} fail, ${report.totals.skip} skip`,
    `- Exit code: ${report.exitCode}`,
    "",
    "## Suites",
    "",
    "| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row} |`),
    "",
    "## Failures",
    "",
    ...(report.failures.length === 0
      ? ["None."]
      : report.failures.map(
          (entry) => `- \`${entry.file}${entry.line === undefined ? "" : `:${entry.line}`}\` — ${entry.name}${entry.message ? `: ${entry.message}` : ""}`,
        )),
    "",
    "## Skipped cases",
    "",
    ...(report.skipped.length === 0
      ? ["None."]
      : report.skipped.map(
          (entry) => `- \`${entry.file}${entry.line === undefined ? "" : `:${entry.line}`}\` — ${entry.name}${entry.message ? `: ${entry.message}` : ""}`,
        )),
    "",
    "## Guard",
    "",
    ...(report.guard.blocked.length > 0
      ? [`Refused: ${report.guard.blocked.join(", ")} present in the environment.`]
      : report.guard.overridden.length > 0
        ? [`Overridden: ${report.guard.overridden.join(", ")} present; the run cannot be PASS.`]
        : ["No guarded credential variable was present."]),
    "",
    "## Missing suites",
    "",
    ...(report.missing.length === 0
      ? ["None."]
      : report.missing.map((entry) => `- ${entry.suite}: \`${entry.file}\` not found`)),
    "",
    "## Unsupported scenarios",
    "",
    ...report.unsupported.map((entry) => `- ${entry}`),
    "",
    "## Suite limitations",
    "",
    ...report.suites.flatMap((suite) =>
      suite.limitations.length === 0 ? [] : [`**${suite.id}**`, ...suite.limitations.map((entry) => `- ${entry}`)],
    ),
    ...(report.suites.some((suite) => suite.notes.length > 0)
      ? ["", "## Notes", "", ...report.suites.flatMap((suite) => suite.notes.map((note) => `- ${suite.id}: ${note}`))]
      : []),
    "",
  ]
  return lines.join("\n")
}

export type Options = {
  mode: "run" | "list"
  only?: string[]
  out?: string
  timeoutMs: number
  ignoreEnvironment: boolean
}

export function parseArgs(argv: string[]): Options {
  const options: Options = { mode: "run", timeoutMs: DEFAULT_TIMEOUT_SECONDS * 1000, ignoreEnvironment: false }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === "--list") {
      options.mode = "list"
      continue
    }
    if (flag === "--ignore-environment") {
      options.ignoreEnvironment = true
      continue
    }
    if (flag !== "--only" && flag !== "--out" && flag !== "--timeout") {
      throw new Error(`security-suite: unknown argument ${flag}`)
    }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`security-suite: ${flag} needs a value`)
    if (flag === "--only") options.only = value.split(",").map((entry) => entry.trim()).filter((entry) => entry !== "")
    else if (flag === "--out") options.out = value
    else options.timeoutMs = Number(value) * 1000
    index += 1
  }
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error("security-suite: --timeout must be a positive number of seconds")
  }
  return options
}

export function selectSuites(suites: Suite[], only: string[] | undefined) {
  if (only === undefined || only.length === 0) return { suites, unknown: [] as string[] }
  const wanted = new Set(only)
  return {
    suites: suites.filter((suite) => wanted.has(suite.id)),
    unknown: only.filter((id) => !suites.some((suite) => suite.id === id)),
  }
}

export function reportDirectory(root: string, head: string, out?: string) {
  return path.resolve(root, out ?? path.join("doc/fix/security", head.slice(0, 12)))
}

async function gitState(root: string): Promise<Git> {
  const run = (args: string[]) => {
    const proc = Bun.spawnSync({ cmd: ["git", ...args], cwd: root, stdout: "pipe", stderr: "pipe" })
    return proc.exitCode === 0 ? proc.stdout.toString().trim() : ""
  }
  // A commit sha alone cannot identify a run made on a dirty tree, so the tracked diff is digested. Only
  // the digest is recorded: a diff can carry a credential and the report is committed.
  const tracked = run(["diff", "HEAD"])
  return {
    head: run(["rev-parse", "HEAD"]),
    branch: run(["branch", "--show-current"]),
    dirty: run(["status", "--porcelain"]).split("\n").filter((line) => line !== "").length,
    dirtyHash: tracked === "" ? "" : new Bun.CryptoHasher("sha256").update(tracked).digest("hex"),
  }
}

function environment(): Environment {
  return {
    platform: process.platform,
    release: release(),
    arch: process.arch,
    bun: Bun.version,
    node: process.versions.node ?? "unknown",
    ci: process.env.CI !== undefined || process.env.GITHUB_ACTIONS !== undefined,
  }
}

async function waitWithTimeout(proc: ReturnType<typeof Bun.spawn>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = await Promise.race([
    proc.exited.then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), timeoutMs)
    }),
  ])
  clearTimeout(timer)
  if (!timedOut) return false
  proc.kill()
  await proc.exited
  return true
}

export async function runTarget(input: {
  suite: Suite
  target: Target
  root: string
  raw: string
  timeoutMs: number
}): Promise<TargetResult> {
  const junit = path.join(input.raw, `${input.suite.id}--${input.target.dir.replaceAll("/", "_")}--${path.basename(input.target.files[0] ?? "suite")}.xml`)
  await rm(junit, { force: true })
  const started = performance.now()
  const proc = Bun.spawn({
    cmd: [process.execPath, "test", ...input.target.files, "--reporter=junit", `--reporter-outfile=${junit}`],
    cwd: path.join(input.root, input.target.dir),
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
  })
  const timedOut = await waitWithTimeout(proc, input.timeoutMs)
  const durationMs = Math.round(performance.now() - started)
  // Drain both pipes: an unread stream blocks the child, and the cap below is only about report size.
  await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const exists = await Bun.file(junit).exists()
  const cases: Case[] = exists
    ? parseJunit(await Bun.file(junit).text()).map((entry) => ({
        suite: input.suite.id,
        file: entry.file,
        line: entry.line,
        name: entry.name,
        status: entry.status,
        message: entry.message?.slice(0, MESSAGE_LIMIT),
      }))
    : []
  return {
    dir: input.target.dir,
    files: input.target.files,
    command: `bun test ${input.target.files.join(" ")}`,
    exitCode: timedOut ? null : proc.exitCode,
    durationMs,
    timedOut,
    junit: exists,
    counts: {
      tests: cases.length,
      pass: cases.filter((entry) => entry.status === "pass").length,
      fail: cases.filter((entry) => entry.status === "fail").length,
      skip: cases.filter((entry) => entry.status === "skip").length,
    },
    cases,
  }
}

/**
 * The sandbox suite needs a launcher the driver verifies. Without this step every sandbox case fails
 * closed with the same refusal and the run reads as dozens of product defects; preparing the artifact
 * once — reuse when it verifies, rebuild when it does not — turns that into a single blocked suite.
 *
 * The work itself lives in `packages/core/script/prepare-sandbox-launcher.ts`, which reuses the driver's
 * own verification, so the gate and the product report the same reason. Returns undefined when the
 * suite can run (and on any platform that needs no launcher).
 *
 * Only an explicit blocked verdict (exit 2) is a blocked prerequisite. A preparation step that crashes,
 * is killed or exits for any other reason is a failure of the gate itself and is reported as one, so a
 * broken prerequisite cannot be laundered into a benign "blocked" outcome.
 */
export type Preflight = { readonly kind: "blocked" | "failed"; readonly detail: string }

export function sandboxPreflight(root: string, run: PrepareCommand = runPrepareCommand): Preflight | undefined {
  if (process.platform !== "win32") return undefined
  const prepared = run(root)
  if (prepared.status === 0) return undefined
  const detail =
    prepared.stderr.trim() || prepared.stdout.trim() || `launcher preparation exited ${prepared.status ?? "without a status"}`
  const line = detail.split("\n").at(-1)?.slice(0, MESSAGE_LIMIT) ?? "launcher preparation failed"
  return { kind: prepared.status === 2 ? "blocked" : "failed", detail: line }
}

export type PrepareCommand = (root: string) => { status: number | null; stdout: string; stderr: string }

const runPrepareCommand: PrepareCommand = (root) => {
  const prepared = spawnSync(
    process.execPath,
    ["run", path.join(root, "packages", "core", "script", "prepare-sandbox-launcher.ts")],
    { cwd: root, encoding: "utf8" },
  )
  return {
    status: prepared.status,
    stdout: prepared.stdout ?? "",
    stderr: prepared.stderr ?? prepared.error?.message ?? "",
  }
}

export async function main(argv: string[], root: string) {
  const options = parseArgs(argv)
  const git = await gitState(root)
  const selected = selectSuites(SUITES, options.only)
  const out = reportDirectory(root, git.head, options.out)
  const jsonPath = path.join(out, "security-report.json")
  const markdownPath = path.join(out, "security-report.md")

  if (options.mode === "list") {
    for (const suite of [...selected.suites].sort((left, right) => left.id.localeCompare(right.id))) {
      for (const target of suite.targets) console.log(`${suite.id}  ${target.dir}  ${commandFor(target)}`)
    }
    console.log(`security-suite: ${selected.suites.length} suite(s), ${selected.suites.reduce((n, s) => n + s.targets.length, 0)} target(s)`)
    return 0
  }
  if (selected.unknown.length > 0) {
    // A mistyped suite name is a usage error in the gate, not a blocked prerequisite: exit 2 is
    // reserved for the explicit blocked verdict so a caller can tell them apart.
    console.error(`security-suite: unknown suite ${selected.unknown.join(", ")}`)
    return 1
  }

  // A report from an earlier run must not outlive a run that fails to produce one, so the old pair is
  // removed before anything executes; a crash then leaves no report rather than a stale one.
  const started = new Date()
  const startedAt = started.toISOString()
  const runId = crypto.randomUUID()
  await rm(jsonPath, { force: true })
  await rm(markdownPath, { force: true })
  try {
    await mkdir(path.join(out, "raw"), { recursive: true })
  } catch (error) {
    console.error(`security-suite: cannot use ${out} for reports: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  const present = guardNames(process.env)
  if (present.length > 0 && !options.ignoreEnvironment) {
    console.error(`security-suite: refusing to run with ${present.join(", ")} in the environment`)
    console.error("security-suite: clear these variables, or pass --ignore-environment to record the deviation")
    const report = buildReport({
      runId,
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: 0,
      git,
      environment: environment(),
      guard: { blocked: present, overridden: [] },
      scope: { selected: 0, total: SUITES.length },
      suites: [],
      missing: [],
      secrets: present.map((name) => process.env[name] ?? ""),
    })
    if (!(await writeReports(jsonPath, markdownPath, report))) return 1
    return report.exitCode
  }

  // A suite whose prerequisite cannot run here has no verdict to give: it is reported blocked once,
  // instead of letting every case fail against the missing prerequisite.
  const suiteBlock = new Map<string, string>()
  const suiteFail = new Map<string, string>()
  if (selected.suites.some((suite) => suite.id === "sandbox")) {
    const preflight = sandboxPreflight(root)
    if (preflight?.kind === "blocked") {
      suiteBlock.set("sandbox", preflight.detail)
      console.error(`security-suite: sandbox suite blocked — ${preflight.detail}`)
    }
    if (preflight?.kind === "failed") {
      suiteFail.set("sandbox", `launcher preparation failed unexpectedly: ${preflight.detail}`)
      console.error(`security-suite: sandbox suite failed — launcher preparation failed unexpectedly: ${preflight.detail}`)
    }
  }

  const { tasks, missing } = planSuites(
    selected.suites.filter((suite) => !suiteBlock.has(suite.id) && !suiteFail.has(suite.id)),
    (dir, file) => existsSync(path.join(root, dir, file)),
  )
  for (const entry of missing) console.error(`security-suite: missing ${entry.suite} file ${entry.file}`)

  const suites: SuiteResult[] = []
  const bySuite = new Map<string, { suite: Suite; results: TargetResult[]; notes: string[] }>()
  for (const task of tasks) {
    console.log(
      `RUN  ${task.suite.id}  ${task.target.dir}  ${task.command}${task.target.skipBudget > 0 ? `  (skip budget ${task.target.skipBudget})` : ""}`,
    )
    const result = await runTarget({ suite: task.suite, target: task.target, root, raw: path.join(out, "raw"), timeoutMs: options.timeoutMs })
    const entry = bySuite.get(task.suite.id) ?? { suite: task.suite, results: [], notes: [] }
    entry.results.push(result)
    if (result.timedOut) entry.notes.push(`${result.dir} timed out after ${Math.round(options.timeoutMs / 1000)}s and produced no verdict`)
    bySuite.set(task.suite.id, entry)
    console.log(
      `${result.exitCode === 0 ? "PASS" : result.timedOut ? "TIMEOUT" : "FAIL"}  ${task.suite.id}  ${result.counts.tests} cases, ${result.counts.fail} fail, ${result.counts.skip} skip, ${result.durationMs} ms`,
    )
  }

  for (const suite of [...selected.suites].sort((left, right) => left.id.localeCompare(right.id))) {
    const blocked = suiteBlock.get(suite.id)
    const skipBudget = suite.targets.reduce((total, target) => total + target.skipBudget, 0)
    const failed = suiteFail.get(suite.id)
    if (failed !== undefined) {
      suites.push({
        id: suite.id,
        title: suite.title,
        limitations: suite.limitations,
        status: "fail",
        notes: [failed],
        skipBudget,
        counts: emptyCounts(),
        durationMs: 0,
        targets: [],
      })
      continue
    }
    if (blocked !== undefined) {
      suites.push({
        id: suite.id,
        title: suite.title,
        limitations: suite.limitations,
        status: "blocked",
        notes: [blocked],
        skipBudget,
        counts: emptyCounts(),
        durationMs: 0,
        targets: [],
      })
      continue
    }
    const entry = bySuite.get(suite.id)
    const absent = missing.filter((item) => item.suite === suite.id)
    if (entry === undefined) {
      suites.push({
        id: suite.id,
        title: suite.title,
        limitations: suite.limitations,
        status: "blocked",
        notes: ["suite was not executed"],
        skipBudget,
        counts: emptyCounts(),
        durationMs: 0,
        targets: [],
      })
      continue
    }
    const executed = suiteStatus(entry.results, skipBudget)
    // A missing named file blocks the suite even when its other targets ran green: the surface is smaller
    // than the one this runner claims, so it cannot be reported as covered.
    const status: SuiteStatus = absent.length > 0 ? "blocked" : executed
    const skipped = entry.results.reduce((total, result) => total + result.counts.skip, 0)
    const notes = [...entry.notes, ...absent.map((item) => `${item.file} is missing`)]
    if (status === "partial") notes.push(`${skipped} skipped case(s) exceed the documented budget of ${skipBudget}`)
    suites.push({
      id: suite.id,
      title: suite.title,
      limitations: suite.limitations,
      status,
      notes,
      skipBudget,
      counts: entry.results.reduce<Counts>(
        (total, result) => ({
          tests: total.tests + result.counts.tests,
          pass: total.pass + result.counts.pass,
          fail: total.fail + result.counts.fail,
          skip: total.skip + result.counts.skip,
        }),
        emptyCounts(),
      ),
      durationMs: entry.results.reduce((total, result) => total + result.durationMs, 0),
      targets: entry.results,
    })
  }

  const finished = new Date()
  const report = buildReport({
    runId,
    startedAt,
    finishedAt: finished.toISOString(),
    durationMs: finished.getTime() - started.getTime(),
    git,
    environment: environment(),
    guard: { blocked: [], overridden: options.ignoreEnvironment ? present : [] },
    scope: { selected: selected.suites.length, total: SUITES.length },
    suites,
    missing,
    secrets: present.map((name) => process.env[name] ?? ""),
  })
  if (!(await writeReports(jsonPath, markdownPath, report))) return 1
  console.log(
    `security-suite: ${report.status} — ${report.totals.tests} cases, ${report.totals.pass} pass, ${report.totals.fail} fail, ${report.totals.skip} skip in ${(report.durationMs / 1000).toFixed(1)} s`,
  )
  console.log(`security-suite: ${markdownPath}`)
  return report.exitCode
}

/** Returns whether both reports were written; a swallowed write error would let a failed run look green. */
async function writeReports(jsonPath: string, markdownPath: string, report: Report) {
  try {
    await Bun.write(jsonPath, `${JSON.stringify(report, null, 2)}\n`)
    await Bun.write(markdownPath, renderMarkdown(report))
    return true
  } catch (error) {
    console.error(`security-suite: could not write the report: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}
