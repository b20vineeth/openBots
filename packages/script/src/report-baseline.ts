// WP-03 baseline runner. Discovers every test target the repository declares and, only when `--run` is
// passed, executes them one at a time, storing raw junit XML, console output, exit code and duration.
// Classification into the WP-03 taxonomy and the SUMMARY report belong to WP-03.03; this module records
// target-level facts only, so it never decides whether a failure is known or environmental.
//
// Entry point: `script/report-baseline.ts` (usage text lives there).
import { mkdir } from "node:fs/promises"
import { totalmem } from "node:os"
import path from "node:path"
import { writeReport } from "./baseline-report"

type Shape = "bun" | "custom" | "playwright"
type Status = "pass" | "fail" | "skip" | "not-run"

export type Target = {
  id: string
  name: string
  dir: string
  script: string
  command: string
  shape: Shape
}

type Leaf = { script: string; command: string }
type Counts = { tests: number; failures: number; errors: number; skipped: number }
type Package = { name: string; dir: string; scripts: Record<string, string> }

export type Result = {
  id: string
  name: string
  script: string
  shape: Shape
  status: Status
  reason?: string
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  reused: boolean
  counts?: Counts
  junit?: string
  log?: string
}

export type Options = {
  mode: "list" | "run"
  only?: string
  exclude?: string
  resume: boolean
  includeBrowser: boolean
  out?: string
  report?: string
  timeoutMs: number
}

export type Execution = {
  exitCode: number | null
  timedOut: boolean
  durationMs: number
  stdout: { text: string; truncated: boolean }
  stderr: { text: string; truncated: boolean }
}

const reporter = "junit"
const logLimit = 2 * 1024 * 1024

export async function main(argv: string[], root: string) {
  const options = parseArgs(argv)
  if (options.report !== undefined) {
    const summary = await writeReport(options.report, root)
    console.log(
      `report-baseline: ${summary.totals.targets.pass} pass, ${summary.totals.targets.fail} fail, ${summary.totals.targets.skip} skip, ${summary.totals.targets.notRun} not run, ${summary.totals.targets.executionError} execution error -> ${path.join(options.report, "summary.md")}`,
    )
    return summary.totals.targets.fail > 0 || summary.totals.targets.executionError > 0 ? 1 : 0
  }
  const targets = await discover(root)

  if (options.mode === "list") {
    printTargets(targets)
    return 0
  }

  const selected = selectTargets(targets, options)
  if (selected.length === 0) {
    console.error(`report-baseline: --only ${options.only ?? ""} matched no target`)
    return 2
  }

  const preflight = await collectPreflight(root, options)
  const out = path.resolve(root, options.out ?? path.join("doc/fix/baseline", preflight.head.slice(0, 12)))
  await mkdir(path.join(out, "raw"), { recursive: true })

  const results: Result[] = []
  for (const target of selected) {
    const result = await runTarget(target, options, out, root)
    results.push(result)
    console.log(`${label(result.status)} ${target.id}  ${describe(result)}`)
  }

  const summary = totals(results)
  await Bun.write(
    path.join(out, "baseline.json"),
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), preflight, targets: results, totals: summary }, null, 2)}\n`,
  )
  console.log(
    `report-baseline: ${summary.pass} pass, ${summary.fail} fail, ${summary.skip} skip, ${summary.notRun} not run -> ${out}`,
  )
  return summary.fail > 0 ? 1 : summary.notRun > 0 ? 2 : 0
}

async function runTarget(target: Target, options: Options, out: string, root: string): Promise<Result> {
  const relative = path.join("raw", safeName(target.id))
  const stored = path.join(out, `${relative}.json`)

  if (options.resume && (await Bun.file(stored).exists())) {
    const previous: Result = await Bun.file(stored).json()
    return { ...previous, reused: true }
  }
  if (target.shape === "playwright" && !options.includeBrowser) {
    return record(out, relative, target, {
      status: "skip",
      reason: "Playwright suite excluded: pass --include-browser and have browsers downloaded (D-WP03-2)",
    })
  }
  if (options.exclude !== undefined && target.id.includes(options.exclude)) {
    return record(out, relative, target, { status: "skip", reason: `excluded by --exclude ${options.exclude}` })
  }

  const junit = path.join(out, `${relative}.xml`)
  const execution = await execute(target, junit, options.timeoutMs, root)
  const log = path.join(out, `${relative}.log`)
  await Bun.write(log, renderLog(target, execution))
  const counts = await readCounts(junit)
  const status: Status = execution.timedOut ? "not-run" : execution.exitCode === 0 ? "pass" : "fail"

  return record(out, relative, target, {
    status,
    reason: execution.timedOut ? `timed out after ${Math.round(options.timeoutMs / 1000)}s` : undefined,
    exitCode: execution.exitCode,
    durationMs: execution.durationMs,
    timedOut: execution.timedOut,
    counts,
    junit: (await Bun.file(junit).exists()) ? `${relative}.xml` : undefined,
    log: `${relative}.log`,
  })
}

// Bun appends script arguments at the end of the executed command, so `--` keeps the reporter flags out of
// Bun's own parsing and lands them on the leaf script only.
export async function execute(target: Target, junitPath: string, timeoutMs: number, cwd: string): Promise<Execution> {
  const args =
    target.shape === "playwright"
      ? ["run", "--cwd", target.dir, target.script, "--", `--reporter=${reporter}`]
      : ["run", "--cwd", target.dir, target.script, "--", `--reporter=${reporter}`, `--reporter-outfile=${junitPath}`]
  return executeCommand({
    cmd: [process.execPath, ...args],
    cwd,
    env: target.shape === "playwright" ? { ...process.env, PLAYWRIGHT_JUNIT_OUTPUT_NAME: junitPath } : process.env,
    timeoutMs,
  })
}

export async function executeCommand(input: {
  cmd: string[]
  cwd: string
  env: Record<string, string | undefined>
  timeoutMs: number
}): Promise<Execution> {
  const started = performance.now()
  const proc = Bun.spawn({ cmd: input.cmd, cwd: input.cwd, env: input.env, stdout: "pipe", stderr: "pipe" })
  const timedOut = await waitWithTimeout(proc, input.timeoutMs)
  const durationMs = Math.round(performance.now() - started)
  const stdout = await readCapped(proc.stdout, logLimit)
  const stderr = await readCapped(proc.stderr, logLimit)
  return { exitCode: proc.exitCode, timedOut, durationMs, stdout, stderr }
}

// A timeout is not a failure: the suite never produced a verdict, so it is recorded as not run and the
// child is killed rather than left holding the artifact directory open.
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

// Draining after the cap is deliberate: leaving the pipe unread would block the child and turn a log cap
// into a hang.
export async function readCapped(stream: ReadableStream<Uint8Array> | undefined, limit: number) {
  if (stream === undefined) return { text: "", truncated: false }
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  const chunks: string[] = []
  let size = 0
  let truncated = false
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    const piece = decoder.decode(chunk.value, { stream: true })
    if (size >= limit) {
      truncated = true
      continue
    }
    const remaining = limit - size
    chunks.push(piece.slice(0, remaining))
    size += Math.min(piece.length, remaining)
    if (piece.length > remaining) truncated = true
  }
  chunks.push(decoder.decode())
  return { text: chunks.join(""), truncated }
}

function renderLog(target: Target, execution: Execution) {
  const suffix = (truncated: boolean, name: string) => (truncated ? `\n[${name} truncated at ${logLimit} bytes]` : "")
  return [
    `# ${target.id}`,
    `# script: bun run --cwd ${target.dir} ${target.script}`,
    "",
    "## stdout",
    execution.stdout.text + suffix(execution.stdout.truncated, "stdout"),
    "",
    "## stderr",
    execution.stderr.text + suffix(execution.stderr.truncated, "stderr"),
    "",
  ].join("\n")
}

async function record(out: string, relative: string, target: Target, fields: Partial<Result> & { status: Status }): Promise<Result> {
  const result: Result = {
    id: target.id,
    name: target.name,
    script: target.script,
    shape: target.shape,
    exitCode: null,
    durationMs: 0,
    timedOut: false,
    reused: false,
    ...fields,
  }
  await Bun.write(path.join(out, `${relative}.json`), `${JSON.stringify(result, null, 2)}\n`)
  return result
}

async function readCounts(junitPath: string): Promise<Counts | undefined> {
  if (!(await Bun.file(junitPath).exists())) return undefined
  return parseCounts(await Bun.file(junitPath).text())
}

// Bun nests a per-describe <testsuite> inside the per-file one, so summing suite attributes double counts
// (measured: 185 against 97 real cases for @openbots/util). Counting the case-level elements is the only
// shape that matches the console summary; full case records are WP-03.03's job.
export function parseCounts(xml: string): Counts {
  return {
    tests: occurrences(xml, /<testcase\b/g),
    failures: occurrences(xml, /<failure\b/g),
    errors: occurrences(xml, /<error\b/g),
    skipped: occurrences(xml, /<skipped\b/g),
  }
}

function occurrences(xml: string, pattern: RegExp) {
  return Array.from(xml.matchAll(pattern)).length
}

async function discover(root: string): Promise<Target[]> {
  const patterns = await readWorkspacePatterns(root)
  const manifests = await Promise.all(
    patterns.map((pattern) =>
      Array.fromAsync(new Bun.Glob(`${pattern}/package.json`).scan({ cwd: root, onlyFiles: true })),
    ),
  )
  const packages = await Promise.all(manifests.flat().sort().map((file) => readPackage(root, file)))
  return buildTargets(packages.filter((entry) => entry !== undefined))
}

async function readWorkspacePatterns(root: string) {
  const manifest: unknown = await Bun.file(path.join(root, "package.json")).json()
  return workspacePatterns(manifest)
}

export function workspacePatterns(manifest: unknown): string[] {
  if (!isRecord(manifest)) return []
  const workspaces = manifest.workspaces
  if (!isRecord(workspaces)) return []
  const packages = workspaces.packages
  return Array.isArray(packages) ? packages.filter((entry): entry is string => typeof entry === "string") : []
}

async function readPackage(root: string, file: string): Promise<Package | undefined> {
  const manifest: unknown = await Bun.file(path.join(root, file)).json()
  if (!isRecord(manifest) || typeof manifest.name !== "string") return undefined
  const scripts = manifest.scripts
  if (!isRecord(scripts) || typeof scripts.test !== "string") return undefined
  return {
    name: manifest.name,
    dir: path.dirname(file),
    scripts: Object.fromEntries(
      Object.entries(scripts).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    ),
  }
}

export function buildTargets(packages: Package[]): Target[] {
  return packages
    .flatMap((entry) =>
      leaves(entry.scripts, "test").map((leaf) => ({
        id: `${entry.name}#${leaf.script}`,
        name: entry.name,
        dir: entry.dir,
        script: leaf.script,
        command: leaf.command,
        shape: classifyShape(leaf.command),
      })),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
}

// A composite script (`a && b`) cannot be instrumented by appending flags: Bun appends them to the last
// command only. Expanding to leaves keeps each junit file attributable to one invocation.
export function leaves(scripts: Record<string, string>, name: string, seen: string[] = []): Leaf[] {
  const command = scripts[name]
  if (command === undefined || seen.includes(name)) return []
  return command
    .split("&&")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .flatMap((part) => {
      const called = /^bun run ([\w:./-]+)$/.exec(part)
      if (called !== null && scripts[called[1]] !== undefined) return leaves(scripts, called[1], [...seen, name])
      return [{ script: name, command: part }]
    })
}

export function classifyShape(command: string): Shape {
  if (/(^|\s)bun test(\s|$)/.test(command)) return "bun"
  if (/(^|\s)playwright test(\s|$)/.test(command)) return "playwright"
  return "custom"
}

export function parseArgs(argv: string[]): Options {
  const options: Options = { mode: "list", resume: false, includeBrowser: false, timeoutMs: 1_200_000 }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === "--list") {
      options.mode = "list"
      continue
    }
    if (flag === "--run") {
      options.mode = "run"
      continue
    }
    if (flag === "--resume") {
      options.resume = true
      continue
    }
    if (flag === "--include-browser") {
      options.includeBrowser = true
      continue
    }
    // Known flags are checked before the value so an unknown flag is reported as unknown even when it is
    // the last argument.
    if (flag !== "--only" && flag !== "--exclude" && flag !== "--out" && flag !== "--report" && flag !== "--timeout") {
      throw new Error(`report-baseline: unknown argument ${flag}`)
    }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`report-baseline: ${flag} needs a value`)
    if (flag === "--only") options.only = value
    else if (flag === "--exclude") options.exclude = value
    else if (flag === "--out") options.out = value
    else if (flag === "--report") options.report = value
    else options.timeoutMs = Number(value) * 1000
    index += 1
  }
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error("report-baseline: --timeout must be a positive number of seconds")
  }
  return options
}

function selectTargets(targets: Target[], options: Options) {
  if (options.only === undefined) return targets
  const wanted = options.only
  return targets.filter((target) => target.id === wanted || target.name === wanted || target.dir === wanted)
}

async function collectPreflight(root: string, options: Options) {
  return {
    head: git(root, ["rev-parse", "HEAD"]),
    branch: git(root, ["branch", "--show-current"]),
    dirty: git(root, ["status", "--porcelain"]).split("\n").filter((line) => line !== ""),
    bun: Bun.version,
    typescript: await typescriptVersion(root),
    platform: process.platform,
    arch: process.arch,
    totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
    flags: {
      ci: process.env.CI !== undefined,
      githubActions: process.env.GITHUB_ACTIONS !== undefined,
      disableFilewatcher: process.env.OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER !== undefined,
    },
    capabilities: {
      browsers: await browsersAvailable(root),
      network: options.mode === "run" ? await probeNetwork() : "not probed",
    },
  }
}

function git(root: string, args: string[]) {
  const proc = Bun.spawnSync({ cmd: ["git", ...args], cwd: root, stdout: "pipe", stderr: "pipe" })
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : ""
}

async function typescriptVersion(root: string) {
  const manifest = path.join(root, "node_modules", "typescript", "package.json")
  if (!(await Bun.file(manifest).exists())) return "not installed"
  const parsed: unknown = await Bun.file(manifest).json()
  return isRecord(parsed) && typeof parsed.version === "string" ? parsed.version : "unknown"
}

async function browsersAvailable(root: string) {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (cache !== undefined && (await Bun.file(cache).exists())) return true
  return Bun.file(path.join(root, ".playwright-browsers")).exists()
}

// A network probe only records availability; nothing is skipped on the strength of it. A rejection is the
// "unavailable" answer, so this needs no error handling of its own.
async function probeNetwork() {
  return fetch("https://registry.npmjs.org/-/ping", { signal: AbortSignal.timeout(2000) }).then(
    (response) => (response.ok ? "available" : "unavailable"),
    () => "unavailable",
  )
}

export function totals(results: Result[]) {
  return {
    pass: results.filter((result) => result.status === "pass").length,
    fail: results.filter((result) => result.status === "fail").length,
    skip: results.filter((result) => result.status === "skip").length,
    notRun: results.filter((result) => result.status === "not-run").length,
  }
}

function printTargets(targets: Target[]) {
  for (const target of targets) {
    console.log(`${target.id}  [${target.shape}]  ${target.command}`)
  }
  console.log(
    `report-baseline: ${targets.length} targets in ${new Set(targets.map((target) => target.name)).size} packages`,
  )
}

function label(status: Status) {
  if (status === "pass") return "PASS"
  if (status === "fail") return "FAIL"
  return status === "skip" ? "SKIP" : "NOT RUN"
}

function describe(result: Result) {
  if (result.status === "skip" || result.status === "not-run") return result.reason ?? ""
  const counts =
    result.counts === undefined
      ? ""
      : `  tests ${result.counts.tests}, failures ${result.counts.failures}, skipped ${result.counts.skipped}`
  return `exit ${result.exitCode ?? "-"}  ${Math.round(result.durationMs)}ms${counts}${result.reused ? "  (reused)" : ""}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function safeName(id: string) {
  return id.replace(/[^\w.-]+/g, "_")
}
