#!/usr/bin/env bun
// Local mirror of .github/workflows/check.yml and test.yml, for machines where Actions cannot start jobs.
// Every step names the workflow job it reproduces, and every step is classified rather than collapsed into a
// single pass: a check that cannot run here is reported as blocked or skipped, never as success.
//
// The pipeline is ordered as the twelve verification stages of WP-R01: preflight, dependencies, lint,
// typecheck, unit, integration, security, CLI build, desktop build, Electron e2e, packaged application and
// process/resource cleanup. A step that the selected groups exclude is reported as NOT RUN, so a report can
// never be read as if an omitted stage passed.
//
// Usage:
//   bun run verify:local                  core stages: preflight, deps, lint, typecheck, unit, integration, security
//   bun run verify:local --all            adds the build, desktop, e2e, packaged and cleanup stages
//   bun run verify:local --group unit     only the named groups (repeat the flag or comma-separate)
//   bun run verify:local --list           print the stages and exit
//   bun run verify:local --affected=false run unit tests for every package instead of affected ones
//   bun run verify:local --concurrency=1  turbo package concurrency (the memory lever; 3 matches CI)
//   bun run verify:local --sequential     same as --concurrency=1
//   bun run verify:local --timeout=1800   per-command timeout in seconds (default 1800)
//   bun run verify:local --json <path>    where to write the machine-readable report
//   bun run verify:local --markdown <path> where to write the human-readable report
//
// Exit status: 0 every selected mandatory step passed, 1 a mandatory step failed, 2 a mandatory step was
// blocked or skipped (verification is incomplete), 3 the invocation was unusable.
//
// Steps CI guards with `if: runner.os == 'Linux'` are marked linuxOnly and reported as skipped elsewhere, so a
// Windows or macOS run is always incomplete rather than green. That mirrors CI: it does not make the check pass.
import { existsSync, readdirSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { newResources, snapshotResources, type ResourceSnapshot } from "@openbots/script/environment-doctor"

type Group = "preflight" | "deps" | "check" | "unit" | "integration" | "security" | "build" | "desktop" | "e2e" | "packaged" | "cleanup"
type Status = "passed" | "failed" | "blocked" | "skipped" | "not-run"

type Command = { file: string; args: string[]; cwd?: string; env?: Record<string, string> }

// A step yields the commands to run, or explains why it cannot run on this machine.
type Plan = Command[] | { skip: string } | { blocked: string }

type Context = {
  base: string
  affectedBase: string
  affected: boolean
  platform: NodeJS.Platform
  nodeVersion: string | undefined
  playwright: boolean
  concurrency: number
  timeoutSeconds: number
}

type Step = {
  id: string
  stage: number
  group: Group
  title: string
  source: string
  /** CI guards this step with `if: runner.os == 'Linux'`; elsewhere it is skipped, never passed. */
  linuxOnly?: boolean
  /** Compared against the resource snapshot taken before the run instead of spawning a command. */
  cleanup?: boolean
  plan: (context: Context) => Plan
}

type Result = {
  stage: number
  id: string
  group: Group
  title: string
  source: string
  status: Status
  detail: string
  command?: string
  seconds: number
}

const STAGES = [
  "preflight",
  "dependencies",
  "lint",
  "typecheck",
  "unit tests",
  "integration tests",
  "security tests",
  "CLI build",
  "desktop build",
  "Electron e2e",
  "packaged application",
  "process and resource cleanup",
] as const

const CORE_GROUPS: Group[] = ["preflight", "deps", "check", "unit", "integration", "security"]
const EXTENDED_GROUPS: Group[] = ["build", "desktop", "e2e", "packaged", "cleanup"]
const ALL_GROUPS: Group[] = [...CORE_GROUPS, ...EXTENDED_GROUPS]

const USAGE = `bun run verify:local [options]

  --all                 run every group (${ALL_GROUPS.join(", ")})
  --group <names>       run only these groups; comma-separate or repeat the flag
  --affected=false      run unit tests for every package instead of only affected ones
  --concurrency=<n>     turbo package concurrency (default 3, as CI; 1 is the low-memory mode)
  --sequential          same as --concurrency=1
  --timeout=<seconds>   per-command timeout (default 1800; a timeout is BLOCKED, never FAILED)

Environment:
  OPENBOTS_BUILD_MEMORY_MB     NODE_OPTIONS heap budget for Node-based build steps
  OPENBOTS_TURBO_CONCURRENCY   default for --concurrency (typecheck reads it through script/typecheck.ts)
  OPENBOTS_VERIFY_TIMEOUT      default for --timeout

  --json <path>         write the JSON report here (default .audit/verify-local.json)
  --markdown <path>     write the Markdown report here (default: the JSON path with .md)
  --list                print the stage table and exit

Stages: ${STAGES.map((stage, index) => `${index + 1} ${stage}`).join(", ")}.
Core groups are mandatory by default; extended groups are mandatory when --all or --group selects them.
A blocked or skipped mandatory step exits 2, never 0.

A low-memory oxlint panic is not tunable with its --threads flag: a measured single-file run with one thread
still panicked. It needs free memory or a larger host.`

const args = process.argv.slice(2)
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE)
  process.exit(0)
}

const requested: string[] = []
let all = false
let list = false
let affected = true
let reportPath = join(".audit", "verify-local.json")
let markdownPath = ""
let concurrency = Number(process.env.OPENBOTS_TURBO_CONCURRENCY ?? 3)
let timeoutSeconds = Number(process.env.OPENBOTS_VERIFY_TIMEOUT ?? 1800)

for (let index = 0; index < args.length; index++) {
  const arg = args[index]!
  if (arg === "--all") all = true
  if (arg === "--list") list = true
  if (arg === "--sequential") concurrency = 1
  if (arg === "--group") {
    requested.push(...(args[index + 1] ?? "").split(","))
    index++
  }
  if (arg.startsWith("--group=")) requested.push(...arg.slice("--group=".length).split(","))
  if (arg === "--json") {
    reportPath = args[index + 1] ?? reportPath
    index++
  }
  if (arg.startsWith("--json=")) reportPath = arg.slice("--json=".length)
  if (arg === "--markdown") {
    markdownPath = args[index + 1] ?? markdownPath
    index++
  }
  if (arg.startsWith("--markdown=")) markdownPath = arg.slice("--markdown=".length)
  if (arg.startsWith("--concurrency=")) concurrency = Number(arg.slice("--concurrency=".length))
  if (arg.startsWith("--timeout=")) timeoutSeconds = Number(arg.slice("--timeout=".length))
  if (arg.startsWith("--affected=")) affected = arg.slice("--affected=".length) !== "false"
  const known =
    arg === "--all" ||
    arg === "--list" ||
    arg === "--sequential" ||
    arg === "--group" ||
    arg.startsWith("--group=") ||
    arg === "--json" ||
    arg.startsWith("--json=") ||
    arg === "--markdown" ||
    arg.startsWith("--markdown=") ||
    arg.startsWith("--concurrency=") ||
    arg.startsWith("--timeout=") ||
    arg.startsWith("--affected=")
  if (!known) {
    console.error(`verify-local: unknown option ${arg}\n\n${USAGE}`)
    process.exit(3)
  }
}

if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error("verify-local: --concurrency must be a positive integer")
  process.exit(3)
}
if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
  console.error("verify-local: --timeout must be a positive number of seconds")
  process.exit(3)
}

const names = requested.map((name) => name.trim()).filter((name) => name.length > 0)
const invalid = names.filter((name) => !ALL_GROUPS.includes(name as Group))
if (invalid.length > 0) {
  console.error(`verify-local: unknown group(s) ${invalid.join(", ")}; valid: ${ALL_GROUPS.join(", ")}`)
  process.exit(3)
}

const groups: Group[] = all ? ALL_GROUPS : names.length > 0 ? (names as Group[]) : CORE_GROUPS

const git = async (gitArgs: string[]) => {
  const proc = Bun.spawn({ cmd: ["git", ...gitArgs], stdout: "pipe", stderr: "ignore" })
  const text = await new Response(proc.stdout).text()
  await proc.exited
  return text.trim()
}

const base = (await git(["rev-parse", "--verify", "--quiet", "origin/main"]))
  ? "origin/main"
  : (await git(["rev-parse", "--verify", "--quiet", "main"]))
    ? "main"
    : "HEAD"
const affectedBase = (await git(["merge-base", "HEAD", base])) || (await git(["rev-parse", "HEAD"]))

const nodeVersion = (() => {
  const proc = Bun.spawnSync({ cmd: ["node", "--version"], stdout: "pipe", stderr: "ignore" })
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : undefined
})()

// Playwright keeps browsers in a per-platform cache; without it the e2e steps cannot start at all.
const playwrightCache = () => {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) return process.env.PLAYWRIGHT_BROWSERS_PATH
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? "", "ms-playwright")
  if (process.platform === "darwin") return join(process.env.HOME ?? "", "Library", "Caches", "ms-playwright")
  return join(process.env.HOME ?? "", ".cache", "ms-playwright")
}
const playwright = (() => {
  const cache = playwrightCache()
  if (!existsSync(cache)) return false
  return readdirSync(cache).some((entry) => entry.startsWith("chromium"))
})()

const context: Context = {
  base,
  affectedBase,
  affected,
  platform: process.platform,
  nodeVersion,
  playwright,
  concurrency,
  timeoutSeconds,
}

const turboEnv = () => ({ TURBO_SCM_BASE: context.affectedBase, TURBO_SCM_HEAD: "HEAD" })
const unitEnv = () => ({
  GITHUB_ACTIONS: "false",
  ...(context.platform === "win32" ? { openbots_EXPERIMENTAL_DISABLE_FILEWATCHER: "true" } : {}),
  ...(context.affected ? turboEnv() : {}),
})
// An explicit heap budget makes an out-of-memory failure reproducible instead of host-dependent.
const heapEnv = (): Record<string, string> =>
  process.env.OPENBOTS_BUILD_MEMORY_MB === undefined ? {} : { NODE_OPTIONS: `--max-old-space-size=${process.env.OPENBOTS_BUILD_MEMORY_MB}` }
const turbo = (task: string, extra: string[]) => ["turbo", task, ...extra, `--concurrency=${context.concurrency}`]

const noPlaywright = { blocked: "no Playwright browsers; run `bunx playwright install chromium`" }
const cliDist = () => {
  const target = `cli-${context.platform === "win32" ? "windows" : context.platform}-${process.arch}`
  const binary = join("packages", "cli", "dist", target, "bin", context.platform === "win32" ? "openbots.exe" : "openbots")
  return { target, binary, dir: join("packages", "cli", "dist", target) }
}
const desktopArtifact = () =>
  context.platform === "win32"
    ? join("packages", "desktop", "dist", "win-unpacked", "OpenBots.exe")
    : join("packages", "desktop", "dist", context.platform === "darwin" ? "mac" : "linux-unpacked")

const steps: Step[] = [
  {
    id: "environment",
    stage: 1,
    group: "preflight",
    title: "Environment doctor",
    source: "WP-R01 preflight (no workflow job)",
    plan: () => [{ file: "bun", args: ["script/environment-doctor.ts", "--json", join(".audit", "environment.json")] }],
  },
  {
    id: "dependencies",
    stage: 2,
    group: "deps",
    title: "Dependency installation and vendored archives",
    source: "setup-bun action / desktop vendor job",
    plan: () => [
      { file: "bun", args: ["install", "--frozen-lockfile", "--dry-run"] },
      { file: "bun", args: ["run", "verify:vendor"] },
    ],
  },
  {
    id: "lint",
    stage: 3,
    group: "check",
    title: "Lint (oxlint, ast-grep GUI rules, SDK docs)",
    source: "check.yml / typecheck",
    // `bun run lint` carries oxlint's `OPENBOTS_OXLINT_THREADS` lever, so the pipeline passes the environment
    // through instead of duplicating the three-command chain.
    plan: () => [{ file: "bun", args: ["run", "lint"], env: heapEnv() }],
  },
  {
    id: "lint-changed",
    stage: 3,
    group: "check",
    title: "Lint changed GUI files, warn-level rules included",
    source: "check.yml / lint changed files",
    plan: () => [{ file: "bun", args: ["run", "lint:changed", context.base], env: heapEnv() }],
  },
  {
    id: "typecheck-tsc",
    stage: 4,
    group: "check",
    title: "Typecheck with the official compiler, which is the source of truth",
    source: "check.yml / typecheck",
    plan: () => [{ file: "bun", args: turbo("typecheck:tsc", []), env: { ...heapEnv(), ...(context.affected ? turboEnv() : {}) } }],
  },
  {
    id: "effect-rule-tests",
    stage: 5,
    group: "unit",
    title: "Effect simplification rule tests",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "test:effect-simplification-rules"] }],
  },
  {
    id: "effect-simplifications",
    stage: 5,
    group: "unit",
    title: "Check Effect simplifications",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "lint:effect-simplifications"] }],
  },
  {
    id: "unit-tests",
    stage: 5,
    group: "unit",
    title: context.affected ? "Unit tests (affected packages)" : "Unit tests (all packages)",
    source: "test.yml / unit",
    plan: () => [
      {
        file: "bun",
        args: turbo("test", context.affected ? ["--affected"] : []),
        env: unitEnv(),
      },
    ],
  },
  {
    id: "codemode-publish",
    stage: 5,
    group: "unit",
    title: "Verify published codemode package (dry run)",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "script/publish.ts", "--dry-run"], cwd: "packages/codemode" }],
  },
  {
    id: "sdk-package",
    stage: 5,
    group: "unit",
    title: "Verify packed workerd SDK",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [
      {
        file: "bun",
        args: ["turbo", "verify:package", ...(context.affected ? ["--affected"] : []), "--filter=@openbots/sdk"],
        env: context.affected ? turboEnv() : {},
      },
    ],
  },
  {
    id: "client-generated",
    stage: 5,
    group: "unit",
    title: "Check generated client",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "check:generated"], cwd: "packages/client" }],
  },
  {
    id: "protocol-generated",
    stage: 5,
    group: "unit",
    title: "Check generated OpenAPI document",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "check:generated"], cwd: "packages/protocol" }],
  },
  {
    id: "integration-session",
    stage: 6,
    group: "integration",
    title: "Server session admission and inbox ordering",
    source: "server integration suites (no workflow job)",
    plan: () => [
      {
        file: "bun",
        args: ["test", "test/session-create.test.ts", "test/session-inbox-reorder.test.ts", "--timeout", "60000"],
        cwd: "packages/server",
      },
    ],
  },
  {
    id: "integration-task-events",
    stage: 6,
    group: "integration",
    title: "Server task lifecycle and event feed",
    source: "server integration suites (no workflow job)",
    plan: () => [
      {
        file: "bun",
        args: ["test", "test/task.test.ts", "test/event-feed.test.ts", "--timeout", "60000"],
        cwd: "packages/server",
      },
    ],
  },
  {
    id: "search-core",
    stage: 6,
    group: "integration",
    title: "Managed ripgrep and ordered search",
    source: "test.yml / search",
    plan: () => [
      {
        file: "bun",
        args: ["test", "test/ripgrep-binary.test.ts", "test/ripgrep.test.ts", "test/search-targets.test.ts"],
        cwd: "packages/core",
      },
    ],
  },
  {
    id: "security-suite",
    stage: 7,
    group: "security",
    title: "Security regression suites",
    source: "test.yml / security (Windows launcher step first)",
    // The gate needs a launcher the driver verifies, not merely a compiled file: without it every agent
    // command is refused and the sandbox suite reports dozens of failures that look like product defects.
    // This is the same preparation step the suite runs on its own — reuse a verified artifact, rebuild a
    // stale or invalid one — and a blocked prerequisite exits 2, which this step reports as blocked.
    plan: () => [
      ...(context.platform === "win32"
        ? [{ file: "bun", args: ["run", "packages/core/script/prepare-sandbox-launcher.ts"] }]
        : []),
      { file: "bun", args: ["run", "test:security"] },
    ],
  },
  {
    id: "isolation",
    stage: 7,
    group: "security",
    title: "Session and project isolation regressions",
    source: "server isolation suites",
    plan: () => [
      {
        file: "bun",
        args: [
          "test",
          "test/project-scope.test.ts",
          "test/project-scope-location.test.ts",
          "test/project-scope-enumeration.test.ts",
          "test/isolation.test.ts",
        ],
        cwd: "packages/server",
      },
    ],
  },
  {
    id: "cli-build",
    stage: 8,
    group: "build",
    title: "Compiled service lifecycle",
    source: "test.yml / build",
    plan: () => [
      {
        file: "bun",
        args: ["run", "script/build.ts", "--single", "--skip-install"],
        cwd: "packages/cli",
        env: { ...heapEnv(), NODE_OPTIONS: heapEnv().NODE_OPTIONS ?? "--max-old-space-size=4096" },
      },
      { file: "bun", args: ["run", "script/service-smoke.ts"], cwd: "packages/cli" },
    ],
  },
  {
    id: "workspace-libraries",
    stage: 8,
    group: "build",
    title: "Build workspace libraries used by tested packages",
    source: "test.yml / build (linux)",
    linuxOnly: true,
    plan: () => [
      {
        file: "bun",
        args: [
          ...turbo("build", context.affected ? ["--affected"] : []),
          "--filter=@openbots/cli^...",
          "--filter=@openbots/app^...",
        ],
        env: { ...heapEnv(), ...(context.affected ? turboEnv() : {}) },
      },
    ],
  },
  {
    id: "node-build",
    stage: 8,
    group: "build",
    title: "Node build and its service smoke test",
    source: "test.yml / build (Node 26.4.0)",
    plan: () => {
      const parts = (context.nodeVersion ?? "v0.0.0").replace(/^v/, "").split(".")
      const major = Number(parts[0] ?? 0)
      const minor = Number(parts[1] ?? 0)
      if (major < 26 || (major === 26 && minor < 4)) {
        return { blocked: `needs Node >= 26.4.0, found ${context.nodeVersion ?? "none"}` }
      }
      return [
        {
          file: "bun",
          args: ["run", "script/build-node.ts", "--single", "--skip-install", "--outdir=dist/node"],
          cwd: "packages/cli",
          env: { ...heapEnv(), NODE_OPTIONS: heapEnv().NODE_OPTIONS ?? "--max-old-space-size=4096" },
        },
        { file: "bun", args: ["run", "script/service-smoke.ts", "--node"], cwd: "packages/cli" },
      ]
    },
  },
  {
    id: "desktop-build",
    stage: 9,
    group: "desktop",
    title: "Build the desktop application",
    source: "test.yml / desktop and desktop vendor",
    plan: () => {
      if (context.platform !== "win32") {
        return { skip: "CI builds and packages Electron on Windows; other platforms differ" }
      }
      return [
        {
          file: "bun",
          args: ["run", "build"],
          cwd: "packages/desktop",
          env: { ...heapEnv(), NODE_OPTIONS: heapEnv().NODE_OPTIONS ?? "--max-old-space-size=4096" },
        },
      ]
    },
  },
  {
    id: "desktop-splash",
    stage: 9,
    group: "desktop",
    title: "Verify startup splash and spinner",
    source: "test.yml / desktop (windows)",
    plan: () => {
      if (context.platform !== "win32") return { skip: "the startup splash suite runs on Windows in CI" }
      return [{ file: "bun", args: ["test", "test/startup-splash.test.ts", "--timeout", "30000"], cwd: "packages/desktop" }]
    },
  },
  {
    id: "desktop-vendor",
    stage: 9,
    group: "desktop",
    title: "Vendored ghostty-web archive and terminal tests",
    source: "test.yml / desktop vendor (windows, macOS)",
    plan: () => {
      if (context.platform === "linux") return { skip: "CI runs the desktop vendor job on Windows and macOS" }
      return [
        { file: "bun", args: ["run", "verify:vendor"] },
        { file: "bun", args: ["test", "src/terminal", "--timeout", "60000"], cwd: "packages/gui-extensions" },
      ]
    },
  },
  {
    id: "e2e-app",
    stage: 10,
    group: "e2e",
    title: "App e2e against the production build",
    source: "test.yml / e2e suite",
    plan: () =>
      context.playwright
        ? [{ file: "bun", args: ["--cwd", "packages/app", "test:e2e:built"], env: { CI: "true" } }]
        : noPlaywright,
  },
  {
    id: "e2e-session-ui",
    stage: 10,
    group: "e2e",
    title: "Session UI component tests",
    source: "test.yml / e2e suite",
    plan: () =>
      context.playwright
        ? [{ file: "bun", args: ["--cwd", "packages/session-ui", "test:components"], env: { CI: "true" } }]
        : noPlaywright,
  },
  {
    id: "e2e-app-components",
    stage: 10,
    group: "e2e",
    title: "App component tests",
    source: "test.yml / e2e suite",
    plan: () =>
      context.playwright
        ? [{ file: "bun", args: ["--cwd", "packages/app", "test:components"], env: { CI: "true" } }]
        : noPlaywright,
  },
  {
    id: "packaged-cli",
    stage: 11,
    group: "packaged",
    title: "Packaged CLI artifact",
    source: "WP-R01 packaged application stage",
    plan: () => {
      const dist = cliDist()
      if (!existsSync(dist.binary)) {
        return { blocked: `no compiled CLI at ${dist.binary}; run the build group first` }
      }
      return [{ file: "bun", args: ["run", "script/verify-artifact.ts", dist.dir], cwd: "packages/cli" }]
    },
  },
  {
    id: "packaged-desktop",
    stage: 11,
    group: "packaged",
    title: "Packaged desktop artifact",
    source: "WP-R01 packaged application stage",
    plan: () => {
      if (context.platform !== "win32") {
        return { skip: "CI packages Electron on Windows; packaging on other hosts is not verified here" }
      }
      const artifact = desktopArtifact()
      if (!existsSync(artifact)) {
        return {
          blocked: `no packaged desktop build at ${artifact}; run \`bun run --cwd packages/desktop package:win\` first`,
        }
      }
      return [{ file: "bun", args: ["test", "e2e/lifecycle", "--timeout", "120000"], cwd: "packages/desktop", env: { CI: "true" } }]
    },
  },
  {
    id: "resource-cleanup",
    stage: 12,
    group: "cleanup",
    title: "Process and temporary resource cleanup",
    source: "WP-R01 cleanup stage",
    cleanup: true,
    plan: () => [],
  },
]

// The workflow's `search` job is not one of the twelve stages, so its step reports inside the integration
// stage; the existing search coverage is preserved without inventing a thirteenth stage.
const selected = steps.filter((step) => groups.includes(step.group))

if (list) {
  selected.forEach((step) =>
    console.log(`${String(step.stage).padStart(2)}  ${step.group.padEnd(10)} ${step.id.padEnd(22)} ${step.source}`),
  )
  process.exit(0)
}

const describe = (step: Step) => ({
  stage: step.stage,
  id: step.id,
  group: step.group,
  title: step.title,
  source: step.source,
})

type Execution = { code: number | null; timedOut: boolean; tail: string; seconds: number }

const OUT_OF_MEMORY =
  /javascript heap out of memory|reached heap limit|allocation failed|out of memory|cannot allocate memory|failed to reserve virtual memory|panic: out of memory|insufficient memory/i

// Turbo never forwards a stop to its test children, so a plain `proc.kill()` left `bun test` trees running after an
// interrupted gate: they kept whole cores busy and made the next run look like it was failing under host contention.
// Stopping the tree the command owns is what makes a cancelled run release the machine. Descendants are resolved by
// parent pid instead of a process group, because the gate's own group must never be a signal target.
const childrenOf = () => {
  const listing = Bun.spawnSync({ cmd: ["ps", "-A", "-o", "pid=", "-o", "ppid="], stdout: "pipe", stderr: "ignore" })
  const byParent = new Map<number, number[]>()
  for (const row of listing.stdout.toString().trim().split("\n")) {
    const [child, parent] = row.trim().split(/\s+/).map(Number)
    if (!child || parent === undefined) continue
    byParent.set(parent, [...(byParent.get(parent) ?? []), child])
  }
  return byParent
}

const stopTree = (pid: number) => {
  if (process.platform === "win32")
    return Bun.spawnSync({ cmd: ["taskkill", "/pid", String(pid), "/t", "/f"], stdout: "ignore", stderr: "ignore" })
  const byParent = childrenOf()
  const descendants = (parent: number): number[] => (byParent.get(parent) ?? []).flatMap((id) => [id, ...descendants(id)])
  for (const id of [...descendants(pid), pid]) {
    try {
      process.kill(id, "SIGTERM")
    } catch {
      // A child that already exited needs no signal.
    }
  }
}

let running: number | undefined
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    if (running) stopTree(running)
    process.exit(signal === "SIGINT" ? 130 : 143)
  })

const runCommand = async (command: Command, timeoutSeconds: number): Promise<Execution> => {
  const started = Date.now()
  const proc = Bun.spawn({
    cmd: [command.file, ...command.args],
    cwd: command.cwd ?? process.cwd(),
    env: { ...process.env, ...command.env },
    stdout: "pipe",
    stderr: "pipe",
  })
  running = proc.pid
  const decoder = new TextDecoder()
  let tail = ""
  const pump = async (stream: ReadableStream<Uint8Array>, sink: { write: (text: string) => unknown }) => {
    const reader = stream.getReader()
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return
      const text = decoder.decode(chunk.value, { stream: true })
      sink.write(text)
      tail = (tail + text).slice(-16_000)
    }
  }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    stopTree(proc.pid)
  }, timeoutSeconds * 1000)
  await Promise.all([pump(proc.stdout, process.stdout), pump(proc.stderr, process.stderr)])
  clearTimeout(timer)
  running = undefined
  await proc.exited
  return { code: timedOut ? null : proc.exitCode, timedOut, tail, seconds: (Date.now() - started) / 1000 }
}

// The security suite already reports its own verdict: 2 is BLOCKED and 3 is PARTIAL, which is not a pass.
const classify = (step: Step, command: Command, execution: Execution): { status: Status; detail: string } => {
  const invocation = `${command.file} ${command.args.join(" ")}`
  if (execution.timedOut) {
    return {
      status: "blocked",
      detail: `${invocation} exceeded the ${context.timeoutSeconds}s timeout and was stopped; no verdict`,
    }
  }
  if (OUT_OF_MEMORY.test(execution.tail)) {
    return {
      status: "blocked",
      detail: `${invocation} ran out of memory; retry with \`--concurrency=1\` or raise OPENBOTS_BUILD_MEMORY_MB`,
    }
  }
  if (execution.code === 0) return { status: "passed", detail: "commands exited 0" }
  const detail = `${invocation} exited ${execution.code}`
  const prerequisite = command.args.some((arg) => arg.includes("prepare-sandbox-launcher"))
  if (step.id === "security-suite") {
    if (execution.code === 2)
      return {
        status: "blocked",
        detail: prerequisite ? `${detail}; the launcher prerequisite blocked the sandbox suite` : `${detail}; the suite reported BLOCKED`,
      }
    if (execution.code === 3) return { status: "failed", detail: `${detail}; PARTIAL is not a full pass` }
  }
  return { status: "failed", detail }
}

const execute = async (step: Step, before: ResourceSnapshot | undefined): Promise<Result> => {
  if (step.linuxOnly && context.platform !== "linux") {
    return { ...describe(step), status: "skipped", detail: "CI runs this step on Linux only", seconds: 0 }
  }
  if (step.cleanup) {
    if (before === undefined) {
      return { ...describe(step), status: "blocked", detail: "no resource snapshot was taken before the run", seconds: 0 }
    }
    const after = await snapshotResources(process.cwd())
    const added = newResources(before, after)
    const total = added.processes.length + added.temporary.length + added.drives.length
    return {
      ...describe(step),
      status: total === 0 ? "passed" : "failed",
      detail:
        total === 0
          ? "no OpenBots-owned process, temporary directory or sandbox drive appeared during the run"
          : `resources outlived the run: processes ${added.processes.join(",") || "none"}; temporary ${added.temporary.join(",") || "none"}; drives ${added.drives.join(",") || "none"}; inspect with \`bun run clean:resources\` and remove only task-owned directories with \`--apply\``,
      seconds: 0,
    }
  }
  const plan = step.plan(context)
  if ("skip" in plan) return { ...describe(step), status: "skipped", detail: plan.skip, seconds: 0 }
  if ("blocked" in plan) return { ...describe(step), status: "blocked", detail: plan.blocked, seconds: 0 }

  console.log(`\n=== stage ${step.stage} ${step.id} (${step.group}) — ${step.title}\n    reproduces: ${step.source}`)
  const started = Date.now()
  for (const command of plan) {
    const execution = await runCommand(command, context.timeoutSeconds)
    const classified = classify(step, command, execution)
    if (classified.status !== "passed") {
      return { ...describe(step), ...classified, seconds: (Date.now() - started) / 1000 }
    }
  }
  return {
    ...describe(step),
    status: "passed",
    detail: "commands exited 0",
    seconds: (Date.now() - started) / 1000,
  }
}

const startedAt = new Date()
// The cleanup stage compares against the state before the first command, not before the last one.
const before = groups.includes("cleanup") ? await snapshotResources(process.cwd()) : undefined

const results: Result[] = []
for (const step of selected) {
  const result = await execute(step, before)
  results.push(result)
  console.log(`    ${result.status.toUpperCase().replace("-", " ")}${result.status === "passed" ? "" : ` — ${result.detail}`}`)
}

// Every stage the invocation did not select is recorded as NOT RUN: an omitted stage is never a pass.
const unselected: Result[] = steps
  .filter((step) => !selected.includes(step))
  .map((step) => ({
    ...describe(step),
    status: "not-run" as Status,
    detail: `not selected; run with --group ${step.group}`,
    seconds: 0,
  }))
const allResults = [...results, ...unselected].sort((left, right) => left.stage - right.stage || left.id.localeCompare(right.id))

const count = (status: Status) => results.filter((result) => result.status === status).length
const failed = results.filter((result) => result.status === "failed")
const incomplete = results.filter((result) => result.status === "blocked" || result.status === "skipped")
const verdict: "passed" | "failed" | "blocked" = failed.length > 0 ? "failed" : incomplete.length > 0 ? "blocked" : "passed"

console.log("\n=== verify:local summary")
console.log(`  groups      ${groups.join(",")}`)
console.log(`  base        ${base} (merge base ${affectedBase.slice(0, 10)})`)
console.log(`  platform    ${context.platform} node=${context.nodeVersion ?? "none"} playwright=${playwright ? "yes" : "no"}`)
console.log(`  concurrency ${context.concurrency} timeout=${context.timeoutSeconds}s`)
console.log(`  passed      ${count("passed")}`)
console.log(`  failed      ${count("failed")}`)
console.log(`  blocked     ${count("blocked")}`)
console.log(`  skipped     ${count("skipped")}`)
console.log(`  not run     ${unselected.length}`)

const flagged = results.filter((result) => result.status !== "passed")
if (flagged.length > 0) {
  console.log("\n=== not passed")
  flagged.forEach((result) => {
    console.log(`  ${result.status.toUpperCase().replace("-", " ").padEnd(9)} ${result.id.padEnd(22)} ${result.detail}`)
  })
}

console.log(`\nverify:local: ${verdict.toUpperCase()}`)
if (verdict === "failed") console.log("  mandatory checks failed; do not merge on this result")
if (verdict === "blocked") console.log("  incomplete: a mandatory check was blocked, skipped or not run")
console.log("  this mirrors the workflow commands, not the GitHub-hosted platform matrix")

const finishedAt = new Date()
const markdown = renderMarkdown({
  verdict,
  groups,
  base,
  affectedBase,
  platform: context.platform,
  nodeVersion: context.nodeVersion,
  playwright,
  concurrency: context.concurrency,
  timeoutSeconds: context.timeoutSeconds,
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  durationMs: finishedAt.getTime() - startedAt.getTime(),
  results: allResults,
})

await mkdir(dirname(reportPath), { recursive: true })
await Bun.write(
  reportPath,
  `${JSON.stringify(
    {
      schemaVersion: 2,
      verdict,
      groups,
      base,
      affectedBase,
      platform: context.platform,
      nodeVersion: context.nodeVersion,
      playwright,
      concurrency: context.concurrency,
      timeoutSeconds: context.timeoutSeconds,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      summary: {
        passed: count("passed"),
        failed: count("failed"),
        blocked: count("blocked"),
        skipped: count("skipped"),
        notRun: unselected.length,
      },
      results: allResults,
    },
    null,
    2,
  )}\n`,
)
const markdownTarget = markdownPath === "" ? reportPath.replace(/\.json$/, ".md") : markdownPath
await mkdir(dirname(markdownTarget), { recursive: true })
await Bun.write(markdownTarget, markdown)
console.log(`  report: ${reportPath}`)
console.log(`  report: ${markdownTarget}`)

process.exit(verdict === "passed" ? 0 : verdict === "failed" ? 1 : 2)

function renderMarkdown(report: {
  verdict: string
  groups: Group[]
  base: string
  affectedBase: string
  platform: string
  nodeVersion: string | undefined
  playwright: boolean
  concurrency: number
  timeoutSeconds: number
  startedAt: string
  finishedAt: string
  durationMs: number
  results: Result[]
}) {
  const row = (result: Result) =>
    `| ${result.stage} | ${result.id} | ${result.status.toUpperCase().replace("-", " ")} | ${Math.round(result.seconds)}s | ${result.source} | ${result.detail.replaceAll("|", "\\|")} |`
  const stageRows = STAGES.map((title, index) => {
    const stage = index + 1
    const entries = report.results.filter((result) => result.stage === stage)
    const statuses = entries.map((entry) => entry.status)
    const status = statuses.includes("failed")
      ? "FAILED"
      : statuses.includes("blocked")
        ? "BLOCKED"
        : statuses.includes("skipped")
          ? "SKIPPED"
          : statuses.length === 0 || statuses.every((entry) => entry === "not-run")
            ? "NOT RUN"
            : "PASSED"
    return `| ${stage} | ${title} | ${status} | ${entries.filter((entry) => entry.status === "passed").length}/${entries.length} |`
  })
  return [
    `# Verification report — ${report.verdict.toUpperCase()}`,
    "",
    `- Groups: ${report.groups.join(", ")}`,
    `- Base: \`${report.base}\` (merge base \`${report.affectedBase.slice(0, 10)}\`)`,
    `- Host: ${report.platform}, Node ${report.nodeVersion ?? "none"}, Playwright ${report.playwright ? "present" : "absent"}`,
    `- Concurrency ${report.concurrency}, per-command timeout ${report.timeoutSeconds}s`,
    `- Started ${report.startedAt}, finished ${report.finishedAt}, duration ${(report.durationMs / 1000).toFixed(1)}s`,
    "",
    "## Stages",
    "",
    "| # | Stage | Status | Passed |",
    "| --- | --- | --- | --- |",
    ...stageRows,
    "",
    "## Steps",
    "",
    "| Stage | Step | Status | Duration | Source | Detail |",
    "| --- | --- | --- | --- | --- | --- |",
    ...report.results.map(row),
    "",
    "## Notes",
    "",
    "- A stage is FAILED if any selected step failed, BLOCKED if any was blocked, SKIPPED if any was skipped,",
    "  and NOT RUN when no step of it was selected. An unselected stage is never reported as passed.",
    "- A timeout is BLOCKED, not FAILED: the command produced no verdict.",
    "- An out-of-memory exit is BLOCKED with the concurrency and heap remediation.",
    "- This mirrors the workflow commands, not the GitHub-hosted platform matrix.",
    "",
  ].join("\n")
}
