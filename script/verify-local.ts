#!/usr/bin/env bun
// Local mirror of .github/workflows/check.yml and test.yml, for machines where Actions cannot start jobs.
// Every step names the workflow job it reproduces, and every step is classified rather than collapsed into a
// single pass: a check that cannot run here is reported as blocked or skipped, never as success.
//
// Usage:
//   bun run verify:local                  core gates: check, unit, search, security
//   bun run verify:local --all            adds the build, desktop and e2e gates
//   bun run verify:local --group unit     only the named groups (repeat the flag or comma-separate)
//   bun run verify:local --list           print the steps and exit
//   bun run verify:local --affected=false run unit tests for every package instead of affected ones
//   bun run verify:local --json <path>    where to write the machine-readable report
//
// Exit status: 0 every mandatory step passed, 1 a mandatory step failed, 2 a mandatory step was blocked or
// skipped (verification is incomplete), 3 the invocation was unusable.
//
// Steps CI guards with `if: runner.os == 'Linux'` are marked linuxOnly and reported as skipped elsewhere, so a
// Windows or macOS run is always incomplete rather than green. That mirrors CI: it does not make the check pass.
import { existsSync, readdirSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"

type Group = "check" | "unit" | "search" | "security" | "build" | "desktop" | "e2e"
type Status = "passed" | "failed" | "skipped" | "blocked"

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
}

type Step = {
  id: string
  group: Group
  title: string
  source: string
  // CI guards this step with `if: runner.os == 'Linux'`; elsewhere it is skipped, never passed.
  linuxOnly?: boolean
  plan: (context: Context) => Plan
}

type Result = {
  id: string
  group: Group
  title: string
  source: string
  status: Status
  detail: string
  seconds: number
}

const CORE_GROUPS: Group[] = ["check", "unit", "search", "security"]
const EXTENDED_GROUPS: Group[] = ["build", "desktop", "e2e"]
const ALL_GROUPS: Group[] = [...CORE_GROUPS, ...EXTENDED_GROUPS]

const USAGE = `bun run verify:local [options]

  --all                 run core and extended groups (check, unit, search, security, build, desktop, e2e)
  --group <names>       run only these groups; comma-separate or repeat the flag
  --affected=false      run unit tests for every package instead of only affected ones
  --json <path>         write the JSON report here (default .audit/verify-local.json)
  --list                print the mirror table and exit

Groups: ${ALL_GROUPS.join(", ")}. Core groups are mandatory by default; extended groups are mandatory when
--all or --group selects them. A blocked or skipped mandatory step exits 2, never 0.`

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

for (let index = 0; index < args.length; index++) {
  const arg = args[index]
  if (arg === "--all") all = true
  if (arg === "--list") list = true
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
  if (arg.startsWith("--affected=")) affected = arg.slice("--affected=".length) !== "false"
  const known =
    arg === "--all" ||
    arg === "--list" ||
    arg === "--group" ||
    arg.startsWith("--group=") ||
    arg === "--json" ||
    arg.startsWith("--json=") ||
    arg.startsWith("--affected=")
  if (!known) {
    console.error(`verify-local: unknown option ${arg}\n\n${USAGE}`)
    process.exit(3)
  }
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

const context: Context = { base, affectedBase, affected, platform: process.platform, nodeVersion, playwright }

const turboEnv = () => ({ TURBO_SCM_BASE: context.affectedBase, TURBO_SCM_HEAD: "HEAD" })
const unitEnv = () => ({
  GITHUB_ACTIONS: "false",
  ...(context.platform === "win32" ? { openbots_EXPERIMENTAL_DISABLE_FILEWATCHER: "true" } : {}),
  ...(context.affected ? turboEnv() : {}),
})
const noPlaywright = { blocked: "no Playwright browsers; run `bunx playwright install chromium`" }

const steps: Step[] = [
  {
    id: "lint",
    group: "check",
    title: "Lint (oxlint, ast-grep GUI rules, SDK docs)",
    source: "check.yml / typecheck",
    plan: () => [{ file: "bun", args: ["run", "lint"] }],
  },
  {
    id: "typecheck-tsc",
    group: "check",
    title: "Typecheck with the official compiler, which is the source of truth",
    source: "check.yml / typecheck",
    plan: () => [{ file: "bun", args: ["run", "typecheck:tsc"] }],
  },
  {
    id: "lint-changed",
    group: "check",
    title: "Lint changed GUI files, warn-level rules included",
    source: "check.yml / lint changed files",
    plan: () => [{ file: "bun", args: ["run", "lint:changed", context.base] }],
  },
  {
    id: "effect-rule-tests",
    group: "unit",
    title: "Effect simplification rule tests",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "test:effect-simplification-rules"] }],
  },
  {
    id: "effect-simplifications",
    group: "unit",
    title: "Check Effect simplifications",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "lint:effect-simplifications"] }],
  },
  {
    id: "unit-tests",
    group: "unit",
    title: context.affected ? "Unit tests (affected packages)" : "Unit tests (all packages)",
    source: "test.yml / unit",
    plan: () => [
      {
        file: "bun",
        args: ["turbo", "test", ...(context.affected ? ["--affected"] : []), "--concurrency=3"],
        env: unitEnv(),
      },
    ],
  },
  {
    id: "codemode-publish",
    group: "unit",
    title: "Verify published codemode package (dry run)",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "script/publish.ts", "--dry-run"], cwd: "packages/codemode" }],
  },
  {
    id: "sdk-package",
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
    group: "unit",
    title: "Check generated client",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "check:generated"], cwd: "packages/client" }],
  },
  {
    id: "protocol-generated",
    group: "unit",
    title: "Check generated OpenAPI document",
    source: "test.yml / unit (linux)",
    linuxOnly: true,
    plan: () => [{ file: "bun", args: ["run", "check:generated"], cwd: "packages/protocol" }],
  },
  {
    id: "search-core",
    group: "search",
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
    id: "search-process-cleanup",
    group: "search",
    title: "Process cleanup policy",
    source: "test.yml / search",
    plan: () => [
      {
        file: "bun",
        args: ["test", "test/cross-spawn-spawner.test.ts", "--timeout", "15000"],
        cwd: "packages/util",
      },
    ],
  },
  {
    id: "security-suite",
    group: "security",
    title: "Security regression suites",
    source: "repository security gate (no workflow job)",
    plan: () => [{ file: "bun", args: ["run", "test:security"] }],
  },
  {
    id: "isolation",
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
    group: "build",
    title: "Compiled service lifecycle",
    source: "test.yml / build",
    plan: () => [
      { file: "bun", args: ["run", "script/build.ts", "--single", "--skip-install"], cwd: "packages/cli" },
      { file: "bun", args: ["run", "script/service-smoke.ts"], cwd: "packages/cli" },
    ],
  },
  {
    id: "workspace-libraries",
    group: "build",
    title: "Build workspace libraries used by tested packages",
    source: "test.yml / build (linux)",
    linuxOnly: true,
    plan: () => [
      {
        file: "bun",
        args: [
          "turbo",
          "build",
          ...(context.affected ? ["--affected"] : []),
          "--concurrency=3",
          "--filter=@openbots/cli^...",
          "--filter=@openbots/app^...",
        ],
        env: context.affected ? turboEnv() : {},
      },
    ],
  },
  {
    id: "node-build",
    group: "build",
    title: "Node build and its service smoke test",
    source: "test.yml / build (Node 26.4.0)",
    plan: () => {
      const [major, minor] = (context.nodeVersion ?? "v0.0.0").replace(/^v/, "").split(".").map(Number)
      if (major < 26 || (major === 26 && minor < 4)) {
        return { blocked: `needs Node >= 26.4.0, found ${context.nodeVersion ?? "none"}` }
      }
      return [
        {
          file: "bun",
          args: ["run", "script/build-node.ts", "--single", "--skip-install", "--outdir=dist/node"],
          cwd: "packages/cli",
        },
        { file: "bun", args: ["run", "script/service-smoke.ts", "--node"], cwd: "packages/cli" },
      ]
    },
  },
  {
    id: "desktop-build",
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
          env: { NODE_OPTIONS: "--max-old-space-size=4096" },
        },
      ]
    },
  },
  {
    id: "desktop-splash",
    group: "desktop",
    title: "Verify startup splash and spinner",
    source: "test.yml / desktop (windows)",
    plan: () => {
      if (context.platform !== "win32") return { skip: "the startup splash suite runs on Windows in CI" }
      return [
        {
          file: "bun",
          args: ["test", "test/startup-splash.test.ts", "--timeout", "30000"],
          cwd: "packages/desktop",
        },
      ]
    },
  },
  {
    id: "desktop-vendor",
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
    group: "e2e",
    title: "App component tests",
    source: "test.yml / e2e suite",
    plan: () =>
      context.playwright
        ? [{ file: "bun", args: ["--cwd", "packages/app", "test:components"], env: { CI: "true" } }]
        : noPlaywright,
  },
]

const selected = steps.filter((step) => groups.includes(step.group))

if (list) {
  selected.forEach((step) => console.log(`${step.group.padEnd(9)} ${step.id.padEnd(24)} ${step.source}`))
  process.exit(0)
}

const describe = (step: Step) => ({ id: step.id, group: step.group, title: step.title, source: step.source })

const runCommand = async (command: Command) => {
  const proc = Bun.spawn({
    cmd: [command.file, ...command.args],
    cwd: command.cwd ?? process.cwd(),
    env: { ...process.env, ...command.env },
    stdout: "inherit",
    stderr: "inherit",
  })
  return proc.exited
}

// The security suite already reports its own verdict: 2 is BLOCKED and 3 is PARTIAL, which is not a pass.
const classify = (step: Step, command: Command, code: number): { status: Status; detail: string } => {
  const detail = `${command.file} ${command.args.join(" ")} exited ${code}`
  if (step.id !== "security-suite") return { status: "failed", detail }
  if (code === 2) return { status: "blocked", detail: `${detail}; the suite reported BLOCKED` }
  if (code === 3) return { status: "failed", detail: `${detail}; PARTIAL is not a full pass` }
  return { status: "failed", detail }
}

const execute = async (step: Step): Promise<Result> => {
  if (step.linuxOnly && context.platform !== "linux") {
    return { ...describe(step), status: "skipped", detail: "CI runs this step on Linux only", seconds: 0 }
  }
  const plan = step.plan(context)
  if ("skip" in plan) return { ...describe(step), status: "skipped", detail: plan.skip, seconds: 0 }
  if ("blocked" in plan) return { ...describe(step), status: "blocked", detail: plan.blocked, seconds: 0 }

  console.log(`\n=== ${step.id} (${step.group}) — ${step.title}\n    reproduces: ${step.source}`)
  const started = Date.now()
  for (const command of plan) {
    const code = await runCommand(command)
    if (code !== 0) {
      const seconds = (Date.now() - started) / 1000
      return { ...describe(step), ...classify(step, command, code), seconds }
    }
  }
  return { ...describe(step), status: "passed", detail: "commands exited 0", seconds: (Date.now() - started) / 1000 }
}

const results: Result[] = []
for (const step of selected) {
  const result = await execute(step)
  results.push(result)
  console.log(`    ${result.status.toUpperCase()}${result.status === "passed" ? "" : ` — ${result.detail}`}`)
}

const count = (status: Status) => results.filter((result) => result.status === status).length
const failed = results.filter((result) => result.status === "failed")
const incomplete = results.filter((result) => result.status === "blocked" || result.status === "skipped")

console.log("\n=== verify:local summary")
console.log(`  groups    ${groups.join(",")}`)
console.log(`  base      ${base} (merge base ${affectedBase.slice(0, 10)})`)
console.log(
  `  platform  ${context.platform} node=${context.nodeVersion ?? "none"} playwright=${playwright ? "yes" : "no"}`,
)
console.log(`  passed    ${count("passed")}`)
console.log(`  failed    ${count("failed")}`)
console.log(`  blocked   ${count("blocked")}`)
console.log(`  skipped   ${count("skipped")}`)

const flagged = results.filter((result) => result.status !== "passed")
if (flagged.length > 0) {
  console.log("\n=== not passed")
  flagged.forEach((result) => {
    console.log(`  ${result.status.toUpperCase().padEnd(8)} ${result.id.padEnd(22)} ${result.detail}`)
  })
}

const verdict: Status = failed.length > 0 ? "failed" : incomplete.length > 0 ? "blocked" : "passed"
console.log(`\nverify:local: ${verdict.toUpperCase()}`)
if (verdict === "failed") console.log("  mandatory checks failed; do not merge on this result")
if (verdict === "blocked") console.log("  incomplete: a mandatory check was blocked or skipped")
console.log("  this mirrors the workflow commands, not the GitHub-hosted platform matrix")

await mkdir(dirname(reportPath), { recursive: true })
await Bun.write(
  reportPath,
  `${JSON.stringify({ verdict, groups, base, affectedBase, platform: context.platform, results }, null, 2)}\n`,
)
console.log(`  report: ${reportPath}`)

process.exit(verdict === "passed" ? 0 : verdict === "failed" ? 1 : 2)
