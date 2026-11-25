export * as BuildExecute from "./execute.js"

import type { TaskPlan } from "@openbots/schema/task-plan"
import { TaskVerification } from "@openbots/schema/task-verification"
import type { FSUtil } from "@openbots/util/fs-util"
import { randomUUID } from "node:crypto"
import { Effect } from "effect"
import { detect, type Detection, type Platform, type Stack, type Targets } from "../build.js"
import { SecretScrub } from "../secret-scrub.js"
import { BuildCollect } from "./collect.js"
import { BuildExecutable, type Resolution } from "./executable.js"
import { BuildQuote } from "./quote.js"

/**
 * Runs the planned build and test commands and turns each outcome into verification evidence.
 *
 * This module never executes anything itself. A caller passes the `execute` step, and the only
 * production implementation of it drives `Shell.Service` (see `run.ts`), so every command inherits the
 * authorized shell path: shared preparation, permission approval, sandbox confinement, timeouts and
 * cancellation. Passing the step in also means planning, classification and evidence stay pure and can
 * be tested without running a command.
 *
 * Nothing here can report a success it did not observe: a blocked, cancelled, timed-out, uncovered or
 * test-free run is never `passed`.
 */

export type Kind = "build" | "test"

export interface Prepared {
  readonly kind: Kind
  readonly index: number
  readonly stack: Stack
  readonly command: string
  readonly cwd: string
  readonly timeout: number
}

/** A command that must not run, and why. It still produces a check, and never a passing one. */
export interface Blocked {
  readonly kind: Kind
  readonly index: number
  readonly stack: Stack
  readonly reason: string
  readonly classification: Classification
  readonly command?: string
  readonly cwd?: string
}

export type Classification =
  | "passed"
  | "failed_build"
  | "failed_tests"
  | "no_tests_discovered"
  | "covered_by_build"
  | "timed_out"
  | "cancelled"
  | "missing_executable"
  | "unsupported_wrapper"
  | "incomplete_discovery"
  | "unsafe_command"
  | "no_command"
  | "not_verified"

/** What the injected executor reports. It carries no opinion: classification happens here. */
export interface Outcome {
  readonly status: "exited" | "timeout" | "killed"
  readonly exit?: number
  readonly output: string
  /** A durable reference to where the output lives, normally the shell's capture file. */
  readonly evidence?: string
  /** True when the shell showed only a tail of the output, so a check never implies it saw it all. */
  readonly truncated?: boolean
}

export interface Execution extends Prepared {
  /** Unique per run, so two invocations of the same command are distinguishable in evidence. */
  readonly id: string
  readonly status: TaskVerification.Status
  readonly classification: Classification
  readonly duration: number
  readonly exit?: number
  readonly error?: string
  readonly evidence?: string
  readonly output: string
  readonly truncated?: boolean
  readonly at: number
}

export type Execute = (input: Prepared) => Effect.Effect<Outcome, Error>

export interface PlanInput {
  readonly detection: Detection
  readonly resolutions: ReadonlyArray<Resolution>
  readonly shell: string
  readonly timeout: number
}

/**
 * Turns a detection plus its resolutions into the exact commands that may run.
 *
 * A plan whose executable is missing or whose wrapper this platform cannot run is blocked rather than
 * approximated, and a quoted word the shell cannot carry safely blocks the command instead of being
 * escaped by guesswork.
 */
export function plan(input: PlanInput) {
  const prepared: Prepared[] = []
  const blocked: Blocked[] = []

  input.detection.plans.forEach((entry, index) => {
    const resolution = input.resolutions[index]
    if (resolution === undefined)
      return blocked.push({ kind: "build", index, stack: entry.stack, reason: "the plan was not resolved", classification: "not_verified" })
    if (resolution.state !== "ready")
      return blocked.push({
        kind: "build",
        index,
        stack: entry.stack,
        reason: resolution.state === "missing" ? `the ${resolution.executable} toolchain is not available` : resolution.reason,
        classification: resolution.state === "missing" ? "missing_executable" : wrapperReason(resolution.reason),
      })

    const command = (kind: Kind, argv: ReadonlyArray<string>) => {
      const joined = BuildQuote.join(input.shell, argv)
      if (!joined.ok)
        return blocked.push({ kind, index, stack: entry.stack, reason: joined.reason, classification: "unsafe_command" })
      prepared.push({ kind, index, stack: entry.stack, command: joined.command, cwd: resolution.cwd, timeout: input.timeout })
    }

    if (entry.build !== undefined) command("build", [resolution.executable, ...entry.build.argv.slice(1)])
    if (entry.test === undefined) return
    // The lifecycle already runs the project's tests, so running them twice would duplicate work and
    // report the same failure twice.
    if (entry.build?.coversTests === true)
      return blocked.push({
        kind: "test",
        index,
        stack: entry.stack,
        reason: "the build lifecycle already runs this project's tests",
        classification: "covered_by_build",
      })
    command("test", [resolution.executable, ...entry.test.argv.slice(1)])
  })

  return { prepared, blocked }
}

const wrapperReason = (reason: string): Classification =>
  /wrapper|cannot run/i.test(reason) ? "unsupported_wrapper" : "not_verified"

/** Runs one prepared command through the injected executor and classifies its outcome. */
export const run = Effect.fn("BuildExecute.run")(function* (input: Prepared, execute: Execute) {
  const started = Date.now()
  const outcome = yield* execute(input).pipe(
    Effect.map((value) => ({ ok: true as const, value })),
    Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
  )
  const at = Date.now()

  if (!outcome.ok)
    return {
      ...input,
      id: randomUUID(),
      status: "blocked" as const,
      classification: "not_verified" as const,
      duration: at - started,
      error: SecretScrub.text(outcome.error.message),
      output: "",
      at,
    } satisfies Execution

  const decided = classify(input.kind, outcome.value)
  return {
    ...input,
    id: randomUUID(),
    status: decided.status,
    classification: decided.classification,
    duration: at - started,
    ...(outcome.value.exit === undefined ? {} : { exit: outcome.value.exit }),
    ...(decided.error === undefined ? {} : { error: decided.error }),
    ...(outcome.value.evidence === undefined ? {} : { evidence: outcome.value.evidence }),
    ...(outcome.value.truncated === undefined ? {} : { truncated: outcome.value.truncated }),
    output: outcome.value.output,
    at,
  } satisfies Execution
})

function classify(kind: Kind, outcome: Outcome): { status: TaskVerification.Status; classification: Classification; error?: string } {
  if (outcome.status === "timeout")
    return { status: "failed", classification: "timed_out", error: "the command exceeded its timeout" }
  // A killed run was interrupted, not proven wrong, so it never becomes a failure of the project.
  if (outcome.status === "killed") return { status: "blocked", classification: "cancelled", error: "the command was cancelled" }
  if (outcome.exit === undefined)
    return { status: "blocked", classification: "not_verified", error: "the command did not report an exit code" }
  // A shell that could not start the program did not build or test anything. Reporting it as a build
  // failure would blame the project for a toolchain the runtime could not reach, and PowerShell exits
  // 0 for a command it never found, so the phrasing - not the exit code - decides this: an unreachable
  // program must never be counted as a pass.
  if (notStartedByShell(outcome.output))
    return {
      status: "blocked",
      classification: "missing_executable",
      error: "the shell could not start the command",
    }
  if (outcome.exit !== 0)
    return {
      status: "failed",
      classification: kind === "test" ? "failed_tests" : "failed_build",
      error: `exited with code ${outcome.exit}`,
    }
  // A test command that ran but discovered nothing proves no coverage, so it is never a pass.
  if (kind === "test" && discoveredNothing(outcome.output))
    return { status: "blocked", classification: "no_tests_discovered", error: "the test command found no tests" }
  return { status: "passed", classification: "passed" }
}

/** Phrasing a shell uses when the program itself could not be found or executed. */
const notStarted = [
  /is not recognized as the name of a cmdlet/i,
  /CommandNotFoundException/,
  /is not recognized as an internal or external command/i,
  /\b(?:sh|bash|dash|zsh): (?:\d+: )?[\w./-]+: not found/,
  /\bexecutable file not found\b/i,
]

const notStartedByShell = (output: string) => notStarted.some((pattern) => pattern.test(output))

/** Deliberately narrow: only phrasing that states an empty suite outright, never a failure count. */
const emptySuite = [
  /no tests? (?:were )?(?:found|to run)/i,
  /no test files? found/i,
  /\b0 tests? (?:found|ran|executed|discovered)\b/i,
  /ran 0 tests?/i,
  /collected 0 items/i,
]

const discoveredNothing = (output: string) => emptySuite.some((pattern) => pattern.test(output))

/**
 * One durable `TaskVerification.Check` per observed outcome; the schema is the existing contract.
 *
 * Every value here is redacted once, at this boundary, because these fields are persisted and rendered.
 * `SecretScrub` recognises credential *names* (`token=`, `password:`, `Bearer`) and known shapes
 * (`sk-`, `ghp_`, `AKIA`, JWTs, private-key blocks, URL userinfo); it cannot detect an arbitrary secret
 * that appears with no label and an unremarkable shape. `evidence` is deliberately not redacted: it is
 * a path the check needs in order to be opened, and it is built from the project ID and a generated
 * shell ID rather than any captured content.
 */
export function check(execution: Execution, planID: TaskPlan.ID): TaskVerification.Check {
  return {
    planID,
    id: `build-${execution.kind}-${execution.index}`,
    method: execution.kind,
    expected:
      execution.kind === "build"
        ? "The project builds without errors."
        : "The project's tests run and the executed tests pass.",
    // Report fields are persisted and rendered, so nothing a command printed may reach them unscrubbed.
    actual: SecretScrub.text(describe(execution)),
    status: execution.status,
    ...(execution.evidence === undefined ? {} : { evidence: execution.evidence }),
    mandatory: true,
    at: execution.at,
    ...(execution.error === undefined ? {} : { error: SecretScrub.text(execution.error) }),
  }
}

/** A blocked command keeps the reason a reader needs, and is never written as a pass. */
export function blockedCheck(entry: Blocked, planID: TaskPlan.ID, at: number): TaskVerification.Check {
  return {
    planID,
    id: `build-${entry.kind}-${entry.index}`,
    method: entry.kind,
    expected:
      entry.kind === "build" ? "The project builds without errors." : "The project's tests run and the executed tests pass.",
    actual: SecretScrub.text(`${entry.stack}: ${entry.reason}`),
    status: entry.classification === "covered_by_build" ? "not_applicable" : "blocked",
    mandatory: entry.classification !== "covered_by_build",
    at,
    error: SecretScrub.text(entry.reason),
  }
}

const describe = (execution: Execution) =>
  [
    `${execution.stack} ${execution.kind}`,
    execution.exit === undefined ? undefined : `exit ${execution.exit}`,
    `${execution.duration}ms`,
    execution.truncated === true ? "output truncated" : undefined,
    execution.classification,
  ]
    .filter((part): part is string => part !== undefined)
    .join(", ")

export interface VerifyInput {
  readonly planID: TaskPlan.ID
  readonly fs: FSUtil.Interface
  /** The authorized project directory. Never a caller-supplied arbitrary path. */
  readonly root: string
  readonly platform: Platform
  readonly shell: string
  readonly timeout: number
  readonly executables?: ReadonlySet<string>
  readonly lookup?: (name: string) => string | undefined
  /** Narrows the planned lifecycle to named modules or test classes. */
  readonly targets?: Targets
}

/**
 * Evidence, plan, execute, classify, and return the checks for a plan.
 *
 * Incomplete collection short-circuits before anything runs: a walk that did not see the whole project
 * cannot justify a passing build, so it reports `blocked` instead of guessing.
 */
export const verify = Effect.fn("BuildExecute.verify")(function* (input: VerifyInput, execute: Execute) {
  const collection = yield* BuildCollect.collect({ fs: input.fs, root: input.root })
  const at = Date.now()

  if (!collection.complete)
    return {
      executions: [] as ReadonlyArray<Execution>,
      checks: [
        {
          planID: input.planID,
          id: "build-discovery",
          method: "build",
          expected: "The project's build and test commands are planned from complete evidence.",
          // Paths come from the project's own tree, so they can carry a credential-shaped folder name.
          actual: SecretScrub.text(
            `Discovery was incomplete: ${collection.skipped.map((entry) => entry.path).join(", ") || "the file limit was reached"}.`,
          ),
          status: "blocked" as const,
          mandatory: true,
          at,
          error: "incomplete discovery",
        } satisfies TaskVerification.Check,
      ],
    }

  const detection = detect({
    workspace: collection.workspace,
    platform: input.platform,
    complete: collection.complete,
    ...(input.executables === undefined ? {} : { executables: input.executables }),
    ...(input.targets === undefined ? {} : { targets: input.targets }),
  })
  const resolutions = yield* BuildExecutable.resolveAll({
    plans: detection.plans,
    root: collection.root,
    platform: input.platform,
    fs: input.fs,
    ...(input.lookup === undefined ? {} : { lookup: input.lookup }),
  })
  const planned = plan({ detection, resolutions, shell: input.shell, timeout: input.timeout })

  if (planned.prepared.length === 0 && planned.blocked.length === 0)
    return {
      executions: [] as ReadonlyArray<Execution>,
      checks: [
        {
          planID: input.planID,
          id: "build-discovery",
          method: "build",
          expected: "At least one build or test command is planned.",
          actual: "No supported build or test command was declared by this project.",
          status: "not_applicable" as const,
          mandatory: false,
          at,
        } satisfies TaskVerification.Check,
      ],
    }

  const executions = yield* Effect.forEach(planned.prepared, (entry) => run(entry, execute), { concurrency: 1 })

  return {
    executions,
    checks: [
      ...executions.map((execution) => check(execution, input.planID)),
      ...planned.blocked.map((entry) => blockedCheck(entry, input.planID, at)),
    ],
  }
})
