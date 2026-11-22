import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Locator, Page } from "@playwright/test"

/**
 * Screenshot evidence for the desktop acceptance suites.
 *
 * Every capture is written under `doc/audit/screenshots/<feature>/<test-run-id>` beside a metadata
 * sidecar and a feature manifest, so a report or pull request can link the image without inventing
 * what it proves. The image always comes from the running application: a renderer page, a component
 * in it, a native browser page, or a window composited by the Electron host.
 */

const repoRoot = path.resolve(import.meta.dirname, "../../../..")

const screenshotsRoot = path.join(repoRoot, "doc", "audit", "screenshots")

const runFile = path.join(screenshotsRoot, ".run.json")

export type Outcome = "passed" | "failed" | "skipped"

export type Phase = "step" | "before" | "after" | "failure"

export type Source = "window" | "component" | "browser-tab"

export type EvidenceMetadata = {
  readonly testCaseID: string
  readonly executionID: string
  readonly commit: string
  readonly platform: string
  readonly timestamp: string
  readonly outcome: Outcome
  readonly feature: string
  readonly testRunID: string
  readonly file: string
  readonly source: Source
  readonly step: string
  readonly phase: Phase
  readonly note?: string
}

export type RunInfo = {
  readonly runID: string
  readonly startedAt: string
  readonly commit: string
  readonly platform: string
  readonly ci: string
}

export type CaptureInput = {
  readonly name: string
  readonly feature: string
  readonly testCaseID: string
  readonly executionID?: string
  readonly outcome?: Outcome
  readonly phase?: Phase
  readonly note?: string
  readonly page?: Page
  readonly locator?: Locator
  /** A PNG already rendered by the host, such as the composited window or a native browser tab. */
  readonly image?: Buffer
  readonly base64?: string
  readonly source?: Source
  readonly fullPage?: boolean
  readonly mask?: ReadonlyArray<Locator>
}

export type CapturedEvidence = {
  readonly file: string
  readonly metadata: EvidenceMetadata
}

/**
 * Credential and secret surfaces that must never be legible in an explicit capture. The application
 * already masks stored credentials, and these handles cover any field or row that can still hold one.
 */
const sensitiveSelectors = [
  'input[type="password"]',
  "[data-sensitive]",
  '[data-slot*="password"]',
  '[data-slot*="secret"]',
  '[data-slot*="credential"]',
  '[data-slot*="api-key"]',
  '[data-component*="credential"]',
]

export function captureRun(): RunInfo {
  if (existsSync(runFile)) {
    // SAFETY: resetRun() is the only writer of this module-private file and writes a RunInfo.
    return JSON.parse(readFileSync(runFile, "utf8")) as RunInfo
  }

  return resetRun()
}

/** Starts a new test run and points every worker at the same ID. */
export function resetRun(): RunInfo {
  const startedAt = new Date().toISOString()

  const runID =
    process.env.openbots_E2E_RUN_ID ?? `${startedAt.replace(/[-:]/g, "").replace(/\..+$/, "Z")}-${commit().slice(0, 7)}`

  const info: RunInfo = {
    runID,
    startedAt,
    commit: commit(),
    platform: `${process.platform}-${process.arch}`,
    ci: process.env.GITHUB_ACTIONS === "true" ? "github-actions" : "local",
  }

  mkdirSync(screenshotsRoot, { recursive: true })
  writeFileSync(runFile, JSON.stringify(info, null, 2) + "\n")

  return info
}

/** Resolves the feature directory for a run without capturing anything. */
export function evidenceDirectory(feature: string) {
  return path.join(screenshotsRoot, slug(feature), captureRun().runID)
}

/**
 * Captures one step from whatever the host can show.
 *
 * A browser page is passed as its own PNG because it is a native view, not part of the renderer
 * page. A component uses its own bounding box, and a normal application step uses the full renderer
 * window (including everything scrolled into that window).
 */
export async function captureEvidence(input: CaptureInput): Promise<CapturedEvidence> {
  const run = captureRun()
  const feature = slug(input.feature)
  const directory = path.join(screenshotsRoot, feature, run.runID)

  const source: Source =
    input.source ??
    (input.image !== undefined || input.base64 !== undefined ? "browser-tab" : input.locator ? "component" : "window")

  const file = path.join(directory, `${slug(input.testCaseID).slice(0, 80)}--${slug(input.name).slice(0, 60)}.png`)
  const sidecar = file.replace(/\.png$/u, ".json")
  const outcome = input.outcome ?? "passed"
  const phase = input.phase ?? "step"

  const masks =
    input.mask ?? (input.page ? sensitiveSelectors.map((selector) => input.page!.locator(selector)) : undefined)

  mkdirSync(directory, { recursive: true })
  writeFileSync(
    path.join(directory, "run.json"),
    JSON.stringify(
      { ...run, feature, directory: path.relative(repoRoot, directory).split(path.sep).join("/") },
      null,
      2,
    ) + "\n",
  )

  if (input.image !== undefined) writeFileSync(file, input.image)
  else if (input.base64 !== undefined) writeFileSync(file, Buffer.from(input.base64, "base64"))
  else if (input.locator !== undefined) await input.locator.screenshot({ path: file, mask: masks })
  else if (input.page !== undefined)
    await input.page.screenshot({ path: file, fullPage: input.fullPage ?? false, mask: masks })
  else throw new Error(`No source for screenshot ${input.name}`)

  const base = {
    testCaseID: redact(input.testCaseID),
    executionID: redact(input.executionID ?? process.env.openbots_E2E_EXECUTION_ID ?? "test-run"),
    commit: run.commit,
    platform: run.platform,
    timestamp: new Date().toISOString(),
    outcome,
    feature,
    testRunID: run.runID,
    file: path.relative(repoRoot, file).split(path.sep).join("/"),
    source,
    step: input.name,
    phase,
  } satisfies Omit<EvidenceMetadata, "note">

  const metadata: EvidenceMetadata = input.note === undefined ? base : { ...base, note: redact(input.note) }

  writeFileSync(sidecar, JSON.stringify(metadata, null, 2) + "\n")
  record(directory, metadata)

  return { file, metadata }
}

function record(directory: string, metadata: EvidenceMetadata) {
  const manifest = path.join(directory, "manifest.json")
  // SAFETY: every manifest is written by this function from EvidenceMetadata entries.
  const entries = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, "utf8")) as EvidenceMetadata[]) : []

  const next = [...entries.filter((entry) => entry.file !== metadata.file), metadata].sort((left, right) =>
    left.file.localeCompare(right.file),
  )

  writeFileSync(manifest, JSON.stringify(next, null, 2) + "\n")
}

export function slug(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 80) || "evidence"
  )
}

/** Removes credentials a caller might have included in a failure note or execution label. */
export function redact(value: string) {
  return value
    .replace(/\u001b\[[0-9;]*m/gu, "")
    .replace(/(basic|bearer)\s+[a-z0-9._~+/=-]+/gu, "$1 [redacted]")
    .replace(/(password|secret|token|api[-_]?key)\s*[:=]\s*\S+/giu, "$1=[redacted]")
    .slice(0, 2_000)
}

function commit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim()
  } catch {
    return process.env.GITHUB_SHA ?? "unknown"
  }
}
