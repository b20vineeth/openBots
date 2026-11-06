// WP-03.03 baseline reporting. Reads a WP-03.02 run directory (baseline.json plus its raw junit/log files)
// and writes summary.json and summary.md. Classification is derived here, from the recorded evidence, so a
// suite is never reported as passing when it produced no verdict.
//
// Statuses at target level: pass, fail, skip, not-run, execution-error.
// Statuses at case level: pass, fail, skip. A failing case is additionally marked known when a documented
// allowlist entry matches it, which is the only way a known failure is distinguished from a new one.
//
// WP-03.06 adds two attributions that never change a verdict:
//   triage.json failures[] — a defect id and owning work package for a failing case, so the phase-B exit
//     gate ("an owner and a reason for every failing test") can be met while the case stays FAILED and
//     stays in New failures. This is deliberately not `known-failures.json`: an allowlist suppresses, a
//     triage record only attributes.
//   triage.json skips[] — the declared source condition behind the skipped cases in one file, because
//     Bun's junit emits `<skipped/>` without a reason.
import path from "node:path"
import type { Result } from "./report-baseline"

export type CaseStatus = "pass" | "fail" | "skip"
export type TargetStatus = "pass" | "fail" | "skip" | "not-run" | "execution-error"

export type Case = {
  target: string
  package: string
  suite: string
  file: string
  line?: number
  name: string
  status: CaseStatus
  errored: boolean
  durationMs: number
  message?: string
  known: boolean
  ownerWP?: string
  owner?: string
  defect?: string
  triageReason?: string
}

export type KnownFailure = {
  package: string
  test: string
  ownerWP: string
  reason: string
  addedAt: string
  reviewBy?: string
}

export type FailureTriage = {
  package: string
  file: string
  test: string
  defect: string
  owner: string
  reason: string
  addedAt: string
}

export type SkipReason = {
  package: string
  file: string
  reason: string
  condition: string
  addedAt: string
}

export type Triage = { failures: FailureTriage[]; skips: SkipReason[] }

export type TargetReport = {
  id: string
  package: string
  script: string
  shape: string
  status: TargetStatus
  reason?: string
  exitCode: number | null
  durationMs: number
  junit?: string
  log?: string
  cases: { total: number; pass: number; fail: number; skip: number; known: number }
}

export type SkipReasonReport = SkipReason & { cases: number }

export type Summary = {
  schemaVersion: 1
  head: string
  branch: string
  generatedAt: string
  environment: {
    bun: string
    typescript: string
    platform: string
    arch: string
    totalMemoryMiB: number
    flags: Record<string, boolean>
  }
  totals: {
    targets: { pass: number; fail: number; skip: number; notRun: number; executionError: number }
    cases: { total: number; pass: number; fail: number; skip: number; known: number; newFailures: number }
  }
  targets: TargetReport[]
  failures: Case[]
  knownFailures: Case[]
  triage: {
    failures: { owned: number; unowned: number }
    skips: { explained: number; unexplained: number }
  }
  skipReasons: SkipReasonReport[]
  notRun: { id: string; status: TargetStatus; reason: string }[]
  warnings: string[]
}

type Preflight = {
  head: string
  branch: string
  bun: string
  typescript: string
  platform: string
  arch: string
  totalMemoryMiB: number
  flags: Record<string, boolean>
}

export type BaselineDocument = {
  schemaVersion: number
  generatedAt: string
  preflight: Preflight
  targets: Result[]
}

export type ReportInputs = {
  junit: Record<string, string>
  logs: Record<string, string>
  knownFailures: KnownFailure[]
  triage?: Triage
}

const consistencyLimit = 160

export async function writeReport(directory: string, root: string) {
  const dir = path.resolve(root, directory)
  const manifest = path.join(dir, "baseline.json")
  if (!(await Bun.file(manifest).exists())) {
    throw new Error(`report-baseline: ${directory} has no baseline.json; run the baseline with --run first`)
  }
  const document = parseDocument(await Bun.file(manifest).json())
  const junit = await readAll(dir, document.targets, (target) => target.junit)
  const logs = await readAll(dir, document.targets, (target) => target.log)
  const knownFailures = (await readOptional(path.join(dir, "known-failures.json"), parseKnownFailures)) ?? []
  const triage = await readOptional(path.join(dir, "triage.json"), parseTriage)
  const summary = summarize(document, { junit, logs, knownFailures, triage })
  await Bun.write(path.join(dir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`)
  await Bun.write(path.join(dir, "summary.md"), renderMarkdown(summary))
  return summary
}

async function readOptional<T>(file: string, parse: (value: unknown) => T): Promise<T | undefined> {
  return (await Bun.file(file).exists()) ? parse(await Bun.file(file).json()) : undefined
}

async function readAll(dir: string, targets: Result[], select: (target: Result) => string | undefined) {
  const entries = await Promise.all(
    targets.map(async (target) => {
      const relative = select(target)
      if (relative === undefined) return [target.id, undefined] as const
      const file = path.join(dir, relative)
      return [target.id, (await Bun.file(file).exists()) ? await Bun.file(file).text() : undefined] as const
    }),
  )
  return Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry[1] !== undefined))
}

// baseline.json is produced by another process, so it is validated once here and typed inward.
export function parseDocument(value: unknown): BaselineDocument {
  if (!isRecord(value)) throw new Error("report-baseline: baseline.json is not an object")
  if (!Array.isArray(value.targets)) throw new Error("report-baseline: baseline.json has no targets array")
  if (!isRecord(value.preflight)) throw new Error("report-baseline: baseline.json has no preflight record")
  return {
    schemaVersion: typeof value.schemaVersion === "number" ? value.schemaVersion : 1,
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : "unknown",
    preflight: {
      head: text(value.preflight.head),
      branch: text(value.preflight.branch),
      bun: text(value.preflight.bun),
      typescript: text(value.preflight.typescript),
      platform: text(value.preflight.platform),
      arch: text(value.preflight.arch),
      totalMemoryMiB: typeof value.preflight.totalMemoryMiB === "number" ? value.preflight.totalMemoryMiB : 0,
      flags: booleanRecord(value.preflight.flags),
    },
    targets: value.targets.map((entry) => parseResult(entry)),
  }
}

function parseResult(value: unknown): Result {
  if (!isRecord(value) || typeof value.id !== "string") {
    throw new Error("report-baseline: baseline.json contains a target without an id")
  }
  return {
    id: value.id,
    name: text(value.name),
    script: text(value.script),
    shape: value.shape === "playwright" || value.shape === "custom" ? value.shape : "bun",
    status: value.status === "pass" || value.status === "fail" || value.status === "skip" ? value.status : "not-run",
    reason: typeof value.reason === "string" ? value.reason : undefined,
    exitCode: typeof value.exitCode === "number" ? value.exitCode : null,
    durationMs: typeof value.durationMs === "number" ? value.durationMs : 0,
    timedOut: value.timedOut === true,
    reused: value.reused === true,
    junit: typeof value.junit === "string" ? value.junit : undefined,
    log: typeof value.log === "string" ? value.log : undefined,
  }
}

export function parseKnownFailures(value: unknown): KnownFailure[] {
  if (!Array.isArray(value)) throw new Error("report-baseline: known-failures.json must be an array")
  return value.map((entry) => {
    if (!isRecord(entry) || typeof entry.package !== "string" || typeof entry.test !== "string") {
      throw new Error("report-baseline: a known-failures entry needs package and test")
    }
    if (typeof entry.ownerWP !== "string" || typeof entry.reason !== "string" || typeof entry.addedAt !== "string") {
      throw new Error(`report-baseline: known failure ${entry.package}#${entry.test} needs ownerWP, reason and addedAt`)
    }
    return {
      package: entry.package,
      test: entry.test,
      ownerWP: entry.ownerWP,
      reason: entry.reason,
      addedAt: entry.addedAt,
      reviewBy: typeof entry.reviewBy === "string" ? entry.reviewBy : undefined,
    }
  })
}

// The exit gate needs an owner for every failure and a reason for every skip. An entry that is missing a
// field is refused rather than defaulted, for the same reason known-failures refuses one: an unattributed
// record would let the gate pass while proving nothing.
export function parseTriage(value: unknown): Triage {
  if (!isRecord(value)) throw new Error("report-baseline: triage.json must be an object")
  return { failures: failureEntries(value.failures), skips: skipEntries(value.skips) }
}

function failureEntries(value: unknown): FailureTriage[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error("report-baseline: triage.json failures must be an array")
  return value.map((entry) => {
    const required = ["package", "file", "test", "defect", "owner", "reason", "addedAt"] as const
    if (!isRecord(entry) || required.some((field) => typeof entry[field] !== "string" || entry[field] === "")) {
      throw new Error("report-baseline: a triage failure entry needs package, file, test, defect, owner, reason and addedAt")
    }
    return {
      package: entry.package as string,
      file: normalizeFile(entry.file as string),
      test: entry.test as string,
      defect: entry.defect as string,
      owner: entry.owner as string,
      reason: entry.reason as string,
      addedAt: entry.addedAt as string,
    }
  })
}

function skipEntries(value: unknown): SkipReason[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error("report-baseline: triage.json skips must be an array")
  return value.map((entry) => {
    const required = ["package", "file", "reason", "condition", "addedAt"] as const
    if (!isRecord(entry) || required.some((field) => typeof entry[field] !== "string" || entry[field] === "")) {
      throw new Error("report-baseline: a triage skip entry needs package, file, reason, condition and addedAt")
    }
    return {
      package: entry.package as string,
      file: normalizeFile(entry.file as string),
      reason: entry.reason as string,
      condition: entry.condition as string,
      addedAt: entry.addedAt as string,
    }
  })
}

export function summarize(document: BaselineDocument, inputs: ReportInputs): Summary {
  const knownByKey = new Map(inputs.knownFailures.map((entry) => [`${entry.package}#${entry.test}`, entry]))
  const matched = new Set<string>()
  const triage = inputs.triage ?? { failures: [], skips: [] }
  const failureByKey = new Map(
    triage.failures.map((entry) => [`${entry.package}#${entry.file}#${entry.test}`, entry]),
  )
  const skipByFile = new Map(triage.skips.map((entry) => [`${entry.package}#${entry.file}`, entry]))
  const attributedFailures = new Set<string>()
  const attributedSkips = new Set<string>()
  const skipCounts = new Map<string, number>()
  const warnings: string[] = []

  const built = document.targets.map((result) =>
    targetReport(result, inputs, knownByKey, matched, warnings, { failureByKey, skipByFile, attributedFailures, attributedSkips, skipCounts }),
  )
  const targets = built.map((entry) => entry.report).sort((left, right) => left.id.localeCompare(right.id))

  const cases = built.flatMap((entry) => entry.cases)
  const skips = cases.filter((entry) => entry.status === "skip")
  const failures = cases.filter((entry) => entry.status === "fail" && !entry.known)
  const knownFailures = cases.filter((entry) => entry.status === "fail" && entry.known)

  for (const entry of inputs.knownFailures) {
    if (!matched.has(`${entry.package}#${entry.test}`)) {
      warnings.push(`allowlist entry matched no test: ${entry.package}#${entry.test} (${entry.ownerWP})`)
    }
  }
  for (const entry of triage.failures) {
    if (!attributedFailures.has(`${entry.package}#${entry.file}#${entry.test}`)) {
      warnings.push(`triage entry matched no failing test: ${entry.package}#${entry.file}#${entry.test} (${entry.defect})`)
    }
  }
  for (const entry of triage.skips) {
    if (!attributedSkips.has(`${entry.package}#${entry.file}`)) {
      warnings.push(`triage skip entry matched no skipped test: ${entry.package}#${entry.file}`)
    }
  }

  const notRun = targets
    .filter((target) => target.status === "skip" || target.status === "not-run" || target.status === "execution-error")
    .map((target) => ({ id: target.id, status: target.status, reason: target.reason ?? "no reason recorded" }))

  const summary = {
    schemaVersion: 1 as const,
    head: document.preflight.head,
    branch: document.preflight.branch,
    generatedAt: document.generatedAt,
    environment: {
      bun: document.preflight.bun,
      typescript: document.preflight.typescript,
      platform: document.preflight.platform,
      arch: document.preflight.arch,
      totalMemoryMiB: document.preflight.totalMemoryMiB,
      flags: document.preflight.flags,
    },
    totals: {
      targets: {
        pass: count(targets, "pass"),
        fail: count(targets, "fail"),
        skip: count(targets, "skip"),
        notRun: count(targets, "not-run"),
        executionError: count(targets, "execution-error"),
      },
      cases: {
        total: cases.length,
        pass: cases.filter((entry) => entry.status === "pass").length,
        fail: cases.filter((entry) => entry.status === "fail").length,
        skip: skips.length,
        known: knownFailures.length,
        newFailures: failures.length,
      },
    },
    targets,
    failures: failures.sort(byCase),
    knownFailures: knownFailures.sort(byCase),
    triage: {
      failures: {
        owned: failures.filter((entry) => entry.owner !== undefined).length,
        unowned: failures.filter((entry) => entry.owner === undefined).length,
      },
      skips: {
        explained: skips.filter((entry) => skipByFile.has(`${entry.package}#${entry.file}`)).length,
        unexplained: skips.filter((entry) => !skipByFile.has(`${entry.package}#${entry.file}`)).length,
      },
    },
    skipReasons: triage.skips
      .map((entry) => ({ ...entry, cases: skipCounts.get(`${entry.package}#${entry.file}`) ?? 0 }))
      .sort(bySkipReason),
    notRun,
    warnings: warnings.sort(),
  }
  return summary
}

type Attribution = {
  failureByKey: Map<string, FailureTriage>
  skipByFile: Map<string, SkipReason>
  attributedFailures: Set<string>
  attributedSkips: Set<string>
  skipCounts: Map<string, number>
}

function targetReport(
  result: Result,
  inputs: ReportInputs,
  knownByKey: Map<string, KnownFailure>,
  matched: Set<string>,
  warnings: string[],
  attribution: Attribution,
) {
  const parsed = parseJunit(inputs.junit[result.id] ?? "")
  const cases = parsed.map((entry) => {
    const key = `${result.name}#${entry.name}`
    const known = knownByKey.get(key)
    if (known !== undefined) matched.add(key)
    const base = { ...entry, target: result.id, package: result.name, known: known !== undefined }
    if (known !== undefined) return { ...base, ownerWP: known.ownerWP }
    if (entry.status === "skip") {
      attribution.skipCounts.set(
        `${result.name}#${entry.file}`,
        (attribution.skipCounts.get(`${result.name}#${entry.file}`) ?? 0) + 1,
      )
    }
    const triaged = entry.status === "fail" ? attribution.failureByKey.get(`${result.name}#${entry.file}#${entry.name}`) : undefined
    if (triaged === undefined) return base
    attribution.attributedFailures.add(`${triaged.package}#${triaged.file}#${triaged.test}`)
    return { ...base, owner: triaged.owner, defect: triaged.defect, triageReason: triaged.reason }
  })
  for (const entry of cases) {
    if (entry.status === "skip" && attribution.skipByFile.has(`${entry.package}#${entry.file}`)) {
      attribution.attributedSkips.add(`${entry.package}#${entry.file}`)
    }
  }
  const classification = classify(result, cases, inputs.logs[result.id])
  if (classification.consistency !== undefined) {
    warnings.push(`${result.id}: ${classification.consistency}`)
  }
  return {
    report: {
      id: result.id,
      package: result.name,
      script: result.script,
      shape: result.shape,
      status: classification.status,
      reason: classification.reason,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      junit: result.junit,
      log: result.log,
      cases: {
        total: cases.length,
        pass: cases.filter((entry) => entry.status === "pass").length,
        fail: cases.filter((entry) => entry.status === "fail").length,
        skip: cases.filter((entry) => entry.status === "skip").length,
        known: cases.filter((entry) => entry.known).length,
      },
    },
    cases,
  }
}

// Order matters: a missing verdict is reported before an exit code is interpreted, because a suite that
// crashed produced no test results either way.
export function classify(result: Result, cases: Case[], log: string | undefined) {
  const failed = cases.filter((entry) => entry.status === "fail").length
  const consoleCounts = parseConsole(log ?? "")
  const consistency = consistencyWarning(cases.length, failed, consoleCounts)

  if (result.timedOut) return { status: "not-run" as TargetStatus, reason: result.reason ?? "timed out", consistency }
  if (result.status === "skip") return { status: "skip" as TargetStatus, reason: result.reason ?? "declared out of scope", consistency }
  if (cases.length === 0) {
    return result.exitCode === 0
      ? { status: "not-run" as TargetStatus, reason: "reported no test cases", consistency }
      : {
          status: "execution-error" as TargetStatus,
          reason: `exited ${result.exitCode ?? "unknown"} without reporting a test verdict`,
          consistency,
        }
  }
  if (result.exitCode === 0 && failed > 0) {
    return {
      status: "execution-error" as TargetStatus,
      reason: `reported ${failed} failing case(s) but exited 0`,
      consistency,
    }
  }
  if (result.exitCode !== 0 && failed === 0) {
    return {
      status: "execution-error" as TargetStatus,
      reason: `exited ${result.exitCode ?? "unknown"} without a failing test case`,
      consistency,
    }
  }
  return result.exitCode === 0
    ? { status: "pass" as TargetStatus, reason: result.reason, consistency }
    : { status: "fail" as TargetStatus, reason: result.reason, consistency }
}

export function parseJunit(xml: string): Omit<Case, "target" | "package" | "known">[] {
  const cases: Omit<Case, "target" | "package" | "known">[] = []
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attributes = match[1]
    const inner = match[2] ?? ""
    const skipped = /<skipped\b/.test(inner)
    const status: CaseStatus = skipped ? "skip" : /<(failure|error)\b/.test(inner) ? "fail" : "pass"
    const line = Number(attribute(attributes, "line"))
    cases.push({
      name: attribute(attributes, "name"),
      suite: attribute(attributes, "classname"),
      file: normalizeFile(attribute(attributes, "file")),
      line: Number.isFinite(line) && line > 0 ? line : undefined,
      status,
      errored: /<error\b/.test(inner),
      durationMs: Math.round(Number(attribute(attributes, "time")) * 1000) || 0,
      message: skipped ? skippedMessage(inner) : failureMessage(inner),
    })
  }
  return cases.sort(byCase)
}

export function parseConsole(text: string) {
  const ran = /Ran (\d+) tests? across (\d+) files?/.exec(text)
  const number = (label: string) => {
    const match = new RegExp(`^\\s*(\\d+) ${label}\\s*$`, "m").exec(text)
    return match === null ? undefined : Number(match[1])
  }
  return {
    ran: ran === null ? undefined : Number(ran[1]),
    files: ran === null ? undefined : Number(ran[2]),
    pass: number("pass"),
    fail: number("fail"),
    skip: number("skip"),
  }
}

function consistencyWarning(cases: number, failed: number, consoleCounts: ReturnType<typeof parseConsole>) {
  const problems: string[] = []
  if (consoleCounts.ran !== undefined && consoleCounts.ran !== cases) {
    problems.push(`junit holds ${cases} case(s) but the console ran ${consoleCounts.ran}`)
  }
  if (consoleCounts.fail !== undefined && consoleCounts.fail !== failed) {
    problems.push(`junit holds ${failed} failure(s) but the console reported ${consoleCounts.fail}`)
  }
  return problems.length === 0 ? undefined : problems.join("; ")
}

export function renderMarkdown(summary: Summary) {
  const lines = [
    `# Baseline summary — ${summary.head || "unknown commit"}`,
    "",
    `- Branch: \`${summary.branch || "unknown"}\``,
    `- Generated: ${summary.generatedAt}`,
    `- Host: ${summary.environment.platform} ${summary.environment.arch}, ${summary.environment.totalMemoryMiB} MiB`,
    `- Bun: ${summary.environment.bun} · TypeScript: ${summary.environment.typescript}`,
    "",
    "## Totals",
    "",
    "| Targets | Count |",
    "| --- | --- |",
    `| pass | ${summary.totals.targets.pass} |`,
    `| fail | ${summary.totals.targets.fail} |`,
    `| skip | ${summary.totals.targets.skip} |`,
    `| not run | ${summary.totals.targets.notRun} |`,
    `| execution error | ${summary.totals.targets.executionError} |`,
    "",
    `Cases: **${summary.totals.cases.total}** total, ${summary.totals.cases.pass} pass, ${summary.totals.cases.fail} fail (${summary.totals.cases.known} known, ${summary.totals.cases.newFailures} new), ${summary.totals.cases.skip} skip.`,
    "",
    `Attribution: **${summary.triage.failures.owned}** of ${summary.totals.cases.newFailures} new failures have an owner (${summary.triage.failures.unowned} unowned); **${summary.triage.skips.explained}** of ${summary.totals.cases.skip} skipped cases have a recorded source reason (${summary.triage.skips.unexplained} unexplained).`,
    "",
    "## Targets",
    "",
    "| Package | Target | Status | Cases | Pass | Fail | Skip | Known | Duration |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...summary.targets.map(
      (target) =>
        `| ${cell(target.package)} | ${cell(target.script)} | ${statusLabel(target.status)} | ${target.cases.total} | ${target.cases.pass} | ${target.cases.fail} | ${target.cases.skip} | ${target.cases.known} | ${target.durationMs} ms |`,
    ),
    "",
    "## New failures",
    "",
    ...(summary.failures.length === 0
      ? ["None."]
      : summary.failures.map((entry) => failureLine(entry, false))),
    "",
    "## Known failures",
    "",
    ...(summary.knownFailures.length === 0
      ? ["None."]
      : summary.knownFailures.map((entry) => failureLine(entry, true))),
    "",
    "## Failure ownership",
    "",
    ...(summary.triage.failures.owned === 0
      ? ["No new failure carries an owner."]
      : [
          "| Defect | Owner | Cases | Targets |",
          "| --- | --- | --- | --- |",
          ...ownershipRows(summary.failures),
        ]),
    "",
    ...(summary.triage.failures.unowned === 0
      ? []
      : [`${summary.triage.failures.unowned} new failure(s) have no owner and are listed above without a defect.`]),
    "",
    "## Skipped cases",
    "",
    ...(summary.skipReasons.length === 0
      ? ["No skip reason is recorded."]
      : [
          "| Package | File | Cases | Condition | Reason |",
          "| --- | --- | --- | --- | --- |",
          ...summary.skipReasons.map(
            (entry) =>
              `| ${cell(entry.package)} | ${cell(entry.file)} | ${entry.cases} | ${cell(entry.condition)} | ${cell(entry.reason)} |`,
          ),
        ]),
    "",
    ...(summary.triage.skips.unexplained === 0
      ? []
      : [`${summary.triage.skips.unexplained} skipped case(s) have no recorded reason.`]),
    "",
    "## Not run, skipped and execution errors",
    "",
    ...(summary.notRun.length === 0
      ? ["None."]
      : summary.notRun.map((entry) => `- \`${entry.id}\` — ${statusLabel(entry.status)}: ${cell(entry.reason)}`)),
    "",
    "## Warnings",
    "",
    ...(summary.warnings.length === 0 ? ["None."] : summary.warnings.map((warning) => `- ${cell(warning)}`)),
    "",
    "## Raw output",
    "",
    ...summary.targets.map((target) => `- \`${target.id}\`: ${target.junit ?? "no junit"}, ${target.log ?? "no log"}`),
    "",
  ]
  return lines.join("\n")
}

// Grouped by defect so a reviewer sees one row per known cause rather than one row per case.
function ownershipRows(failures: Case[]) {
  const groups = new Map<string, { defect: string; owner: string; cases: number; targets: Set<string> }>()
  for (const entry of failures) {
    if (entry.owner === undefined) continue
    const key = `${entry.defect} ${entry.owner}`
    const group = groups.get(key) ?? { defect: entry.defect ?? "", owner: entry.owner, cases: 0, targets: new Set<string>() }
    group.cases += 1
    group.targets.add(entry.target)
    groups.set(key, group)
  }
  return [...groups.values()]
    .sort((left, right) => left.defect.localeCompare(right.defect) || left.owner.localeCompare(right.owner))
    .map(
      (group) =>
        `| ${cell(group.defect)} | ${cell(group.owner)} | ${group.cases} | ${cell([...group.targets].sort().join(", "))} |`,
    )
}

function failureLine(entry: Case, known: boolean) {
  const location = entry.file === "" ? entry.name : `${entry.file}${entry.line === undefined ? "" : `:${entry.line}`}`
  const owner = known && entry.ownerWP !== undefined ? ` — owner ${entry.ownerWP}` : ""
  const attribution =
    !known && entry.owner !== undefined ? ` — ${entry.defect ?? "defect"} owner ${entry.owner}` : ""
  const message = entry.message === undefined ? "" : ` — ${entry.message}`
  return `- \`${location}\` ${cell(entry.name)}${owner}${attribution}${message}`
}

function statusLabel(status: TargetStatus) {
  if (status === "execution-error") return "EXECUTION ERROR"
  if (status === "not-run") return "NOT RUN"
  return status.toUpperCase()
}

function failureMessage(inner: string) {
  const match = /<(?:failure|error)\b[^>]*\bmessage="([^"]*)"/.exec(inner)
  if (match === null) return /<(?:failure|error)\b/.test(inner) ? "no message recorded" : undefined
  const first = decode(match[1]).split("\n")[0].trim()
  return first.length > consistencyLimit ? `${first.slice(0, consistencyLimit)}…` : first
}

function skippedMessage(inner: string) {
  const match = /<skipped\b[^>]*\bmessage="([^"]*)"/.exec(inner)
  if (match === null) return undefined
  const reason = decode(match[1]).trim()
  return reason === "" ? undefined : reason
}

function attribute(attributes: string, name: string) {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)
  return match === null ? "" : decode(match[1])
}

function decode(value: string) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
}

function count(targets: { status: TargetStatus }[], status: TargetStatus) {
  return targets.filter((target) => target.status === status).length
}

function byCase(left: { file: string; line?: number; name: string }, right: { file: string; line?: number; name: string }) {
  const file = left.file.localeCompare(right.file)
  if (file !== 0) return file
  const line = (left.line ?? 0) - (right.line ?? 0)
  return line !== 0 ? line : left.name.localeCompare(right.name)
}

function bySkipReason(left: SkipReasonReport, right: SkipReasonReport) {
  const packageName = left.package.localeCompare(right.package)
  return packageName !== 0 ? packageName : left.file.localeCompare(right.file)
}

function normalizeFile(file: string) {
  return file.replaceAll("\\", "/")
}

function cell(value: string) {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ")
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

function booleanRecord(value: unknown): Record<string, boolean> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
