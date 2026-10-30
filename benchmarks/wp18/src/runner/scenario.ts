import { readdir } from "node:fs/promises"
import { join } from "node:path"
import type { ScenarioManifest } from "../manifest.ts"
import { pathExists, readJson } from "../tree.ts"
import { bindingFor } from "./bindings.ts"
import { FIXTURES, ORACLE, REPOSITORY_ROOT, SCENARIOS } from "./paths.ts"
import { RunnerError } from "./types.ts"

export type ValidationIssue = { scenario: string | null; code: string; message: string }

export async function listScenarioIds() {
  const entries = await readdir(SCENARIOS, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

export async function loadScenario(id: string): Promise<ScenarioManifest> {
  const path = join(SCENARIOS, id, "scenario.json")
  if (!(await pathExists(path))) {
    throw new RunnerError("scenario_missing", `unknown scenario: ${id}`)
  }
  return readJson<ScenarioManifest>(path)
}

export async function loadAllScenarios() {
  const ids = await listScenarioIds()
  return Promise.all(ids.map((id) => loadScenario(id)))
}

/** Structural validation: everything the runner needs before it starts a trial. */
export async function validateScenarios(ids?: string[]) {
  const issues: ValidationIssue[] = []
  const wanted = ids ?? (await listScenarioIds())
  const loaded: ScenarioManifest[] = []

  for (const id of wanted) {
    let scenario: ScenarioManifest
    try {
      scenario = await loadScenario(id)
    } catch (failure) {
      issues.push({ scenario: id, code: "scenario_missing", message: String(failure) })
      continue
    }
    loaded.push(scenario)

    if (!/^S\d{2}$/.test(scenario.scenario_id)) {
      issues.push({ scenario: id, code: "invalid_id", message: `scenario_id ${scenario.scenario_id} is not Sxx` })
    }
    if (!scenario.scenario_version || !scenario.catalog_version) {
      issues.push({ scenario: id, code: "missing_version", message: "scenario or catalog version is missing" })
    }
    const weight = scenario.assertions.reduce((total, assertion) => total + assertion.weight, 0)
    if (weight !== 100) {
      issues.push({ scenario: id, code: "weight_sum", message: `assertion weights sum to ${weight}, not 100` })
    }
    if (scenario.assertions.length === 0) {
      issues.push({ scenario: id, code: "no_assertions", message: "scenario has no assertions" })
    }
    // Every catalog assertion needs an entry, even a blocked one: an assertion
    // that quietly has no binding would look evaluated while nothing checked it.
    for (const assertion of scenario.assertions) {
      if (bindingFor(assertion.id) !== null) continue
      issues.push({ scenario: id, code: "binding_missing", message: `${assertion.id} has no binding entry` })
    }
    for (const fixture of scenario.fixtures) {
      const manifestPath = join(FIXTURES, fixture.id, "fixture.json")
      if (!(await pathExists(manifestPath))) {
        issues.push({ scenario: id, code: "fixture_missing", message: `${fixture.id} has no fixture manifest` })
        continue
      }
      const manifest = await readJson<{ fixture_version?: string }>(manifestPath)
      if (manifest.fixture_version !== fixture.version) {
        issues.push({
          scenario: id,
          code: "fixture_version",
          message: `${fixture.id} is ${manifest.fixture_version}, scenario expects ${fixture.version}`,
        })
      }
    }
    if (!(await pathExists(join(ORACLE, ...scenario.oracle.split("/").slice(1))))) {
      issues.push({ scenario: id, code: "oracle_missing", message: `${scenario.oracle} does not exist` })
    }
    const budgets = scenario.budgets
    if (!(budgets.wall_minutes > 0) || !(budgets.hard_cap_minutes > 0) || !(budgets.memory_gib > 0)) {
      issues.push({ scenario: id, code: "invalid_budget", message: "budgets must be positive" })
    }
    if (budgets.hard_cap_minutes < budgets.wall_minutes) {
      issues.push({ scenario: id, code: "invalid_budget", message: "hard cap is below the wall budget" })
    }
    if (!scenario.prompt_source?.document?.includes("WP18A_SCENARIO_CATALOG")) {
      issues.push({ scenario: id, code: "prompt_source", message: "prompt source must reference the catalog" })
    }
  }

  return { issues, scenarios: loaded }
}

/** Suites used by `run --suite`. Only scenarios the runner can actually bound. */
export const SUITES: Record<string, string[]> = {
  core: ["S03", "S12", "S13", "S15", "S16"],
  security: ["S13", "S14"],
  comprehension: ["S01", "S10"],
}

export function scenariosInSuite(name: string) {
  const suite = SUITES[name]
  if (!suite) throw new RunnerError("unknown_suite", `unknown suite: ${name} (have ${Object.keys(SUITES).join(", ")})`)
  return suite
}

/**
 * Prompt text is read from the catalog's `User request (verbatim)` blockquote so
 * the runner cannot drift from the approved wording. `Same as Sxx` scenarios
 * (S17) resolve to the scenario they name.
 */
export async function promptFor(scenario: ScenarioManifest, depth = 0): Promise<string> {
  if (depth > 2) throw new RunnerError("prompt_missing", `prompt indirection too deep for ${scenario.scenario_id}`)
  const document = await Bun.file(join(REPOSITORY_ROOT, scenario.prompt_source.document)).text()
  const marker = `### ${scenario.prompt_source.section} —`
  const start = document.indexOf(marker)
  if (start < 0) throw new RunnerError("prompt_missing", `section ${scenario.prompt_source.section} is not in the catalog`)
  // The section ends at the next scenario heading; without this bound the
  // blockquote scan would collect every later scenario's request too.
  const body = document.slice(start + marker.length)
  const nextHeading = body.indexOf("\n### ")
  const section = nextHeading < 0 ? body : body.slice(0, nextHeading)
  const label = "**User request (verbatim).**"
  const requestAt = section.indexOf(label)
  if (requestAt < 0) throw new RunnerError("prompt_missing", `no verbatim request for ${scenario.scenario_id}`)
  const after = section.slice(requestAt + label.length)
  // A request is either quoted on the following lines or stated inline (S17).
  const inline = after.split("\n")[0]?.trim() ?? ""
  const quoted: string[] = []
  if (inline === "") {
    for (const line of after.split("\n")) {
      if (line.startsWith(">")) {
        quoted.push(line.replace(/^>\s?/, ""))
        continue
      }
      // Only the first contiguous blockquote belongs to the request.
      if (quoted.length > 0) break
    }
  }
  const text = (inline || quoted.join("\n")).trim()
  if (!text) throw new RunnerError("prompt_missing", `empty request for ${scenario.scenario_id}`)

  const reference = /^Same as (S\d{2})\.?$/.exec(text)
  if (reference?.[1]) return promptFor(await loadScenario(reference[1]), depth + 1)
  return text
}
