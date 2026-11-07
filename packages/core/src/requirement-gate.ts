export * as RequirementGate from "./requirement-gate.js"

import type {
  AnalysisOutput,
  Answer,
  Clarification,
  Document,
  GateDecision,
  ID,
  Spec,
  Trace,
  Version,
} from "@openbots/schema/requirement"
import type { ProjectV2ID } from "@openbots/schema/project-v2-id"
import type { SessionID } from "@openbots/schema/session-id"
import type { TaskPlan } from "@openbots/schema/task-plan"
import { Requirement } from "./requirement.js"

/**
 * The readiness gate over an existing requirement specification.
 *
 * Everything here is a pure transition on the stored document: an analysis creates a version,
 * answers append a decision, a revision appends a version and a cancellation appends a cancelled
 * one. Admission is decided by `Requirement.assess` over the specification structure, so a model's
 * prose can never open the gate, and no function here can grant a permission.
 */

/** A clarification that cannot be resolved in this many rounds is reported as a blocker. */
export const MAX_ROUNDS = 3

type Outcome<T> = Requirement.Outcome<T>

/** The newest stored version; the gate always evaluates what is persisted, never a caller's copy. */
export const current = Requirement.current

/** Whether planning and mutating work may proceed for this specification. */
export function gate(spec: Spec, options: { readonly maxRounds?: number } = {}): GateDecision {
  const version = Requirement.current(spec)
  const assessment = Requirement.assess(version)
  const maxRounds = options.maxRounds ?? MAX_ROUNDS

  if (version.state === "cancelled" || version.state === "superseded")
    return {
      allowed: false,
      readiness: assessment.readiness,
      reasons: [...assessment.reasons],
      message: `This request was ${version.state} before it became executable.`,
    }

  const allowed = assessment.readiness === "READY" || assessment.readiness === "READY_WITH_ASSUMPTIONS"
  if (allowed) return { allowed, readiness: assessment.readiness, reasons: [...assessment.reasons] }

  const details = assessment.reasons.map((reason) => reason.detail).join(" ")
  // An exhausted clarification is a blocker: asking the same unresolved question again is worse than
  // telling the user what could not be decided.
  if ((version.round ?? 0) >= maxRounds)
    return {
      allowed: false,
      readiness: assessment.readiness,
      reasons: [...assessment.reasons],
      message: `Requirements are still unresolved after ${maxRounds} clarification rounds, so this request will not run. ${details}`,
    }

  return {
    allowed: false,
    readiness: assessment.readiness,
    reasons: [...assessment.reasons],
    message:
      assessment.readiness === "BLOCKED"
        ? `Execution is blocked: ${details}`
        : `Clarification is required before planning: ${details}`,
  }
}

/** The clarification surface derived from the stored version. */
export function view(spec: Spec, options: { readonly maxRounds?: number } = {}): Clarification {
  const version = Requirement.current(spec)
  const assessment = Requirement.assess(version)
  return {
    specID: spec.id,
    sessionID: spec.sessionID,
    ...(spec.projectID === undefined ? {} : { projectID: spec.projectID }),
    request: spec.originalRequest,
    version: version.version,
    round: version.round ?? 0,
    maxRounds: options.maxRounds ?? MAX_ROUNDS,
    state: version.state,
    classification: version.classification,
    readiness: assessment.readiness,
    objective: version.objective,
    functional: [...version.functional],
    nonfunctional: [...version.nonfunctional],
    constraints: [...version.constraints],
    assumptions: [...version.assumptions],
    criteria: [...version.criteria],
    questions: [...version.openQuestions],
    decisions: [...version.decisions],
    outOfScope: [...version.outOfScope],
    reasons: [...assessment.reasons],
    executable: gate(spec, options).allowed,
  }
}

/**
 * Records one analysis as the specification for a request.
 *
 * The analysis is already validated and normalised; this only decides the state the request starts
 * in. Essential questions make it wait for the user, and nothing runs until they are answered.
 */
export function start(
  document: Document,
  input: {
    readonly request: string
    readonly sessionID: SessionID
    readonly projectID?: ProjectV2ID
    readonly output: AnalysisOutput
    /** Round this analysis belongs to. A resumed analysis counts as a later round. */
    readonly round?: number
  },
): Outcome<{ readonly document: Document; readonly spec: Spec; readonly view: Clarification }> {
  const questions = input.output.questions ?? []
  const created = Requirement.create(document, {
    originalRequest: input.request,
    sessionID: input.sessionID,
    ...(input.projectID === undefined ? {} : { projectID: input.projectID }),
    objective: input.output.objective,
    classification: input.output.classification ?? "clear",
    functional: input.output.functional ?? [],
    nonfunctional: input.output.nonfunctional ?? [],
    constraints: input.output.constraints ?? [],
    assumptions: input.output.assumptions ?? [],
    criteria: input.output.criteria ?? [],
    openQuestions: questions,
    outOfScope: input.output.outOfScope ?? [],
    state: questions.some((question) => question.essential) ? "awaiting_user" : "ready_for_review",
    round: input.round ?? 1,
  })
  return { ok: true, value: { ...created.value, view: view(created.value.spec) } }
}

/**
 * Applies user answers.
 *
 * The session, the project and the requirement version all have to agree before an answer is
 * accepted, so a stale answer can never overwrite a newer requirement and one conversation can
 * never answer another's question. Answering is not approving: nothing here touches permissions.
 */
export function respond(
  document: Document,
  input: {
    readonly specID: ID
    readonly sessionID: SessionID
    readonly projectID?: ProjectV2ID
    readonly expectedVersion: number
    readonly answers: ReadonlyArray<Answer>
    readonly maxRounds?: number
  },
): Outcome<{
  readonly document: Document
  readonly spec: Spec
  readonly view: Clarification
  /** True when clarification ran out of rounds without becoming executable. */
  readonly exhausted: boolean
}> {
  const found = document.specs.find((spec) => spec.id === input.specID)
  if (found === undefined) return reject(`No requirement with id ${input.specID}`, "specID")
  if (found.sessionID !== input.sessionID)
    return reject("This clarification belongs to another conversation", "sessionID")
  if (found.projectID !== undefined && found.projectID !== input.projectID)
    return reject("This clarification belongs to another project", "projectID")

  const version = Requirement.current(found)
  if (version.state === "cancelled") return reject("This clarification was cancelled", "state")
  if (version.version !== input.expectedVersion)
    return reject(
      `The requirement changed meanwhile; reload version ${version.version} before answering`,
      "version",
    )

  const answered = Requirement.answer(document, { id: input.specID, answers: input.answers })
  if (!answered.ok) return answered
  const next = view(answered.value.spec, { maxRounds: input.maxRounds })
  return {
    ok: true,
    value: {
      document: answered.value.document,
      spec: answered.value.spec,
      view: next,
      exhausted: !next.executable && (Requirement.current(answered.value.spec).round ?? 0) >= (input.maxRounds ?? MAX_ROUNDS),
    },
  }
}

/**
 * Applies a materially edited requirement before execution.
 *
 * A revision appends a version instead of rewriting the previous one, and criteria tied to a changed
 * requirement are marked stale by the engine, so a plan built from the old text is visibly invalid.
 */
export function edit(
  document: Document,
  input: {
    readonly specID: ID
    readonly sessionID: SessionID
    readonly projectID?: ProjectV2ID
    readonly expectedVersion: number
    readonly objective?: string
    readonly functional?: ReadonlyArray<Version["functional"][number]>
    readonly criteria?: ReadonlyArray<Version["criteria"][number]>
    readonly outOfScope?: ReadonlyArray<string>
  },
): Outcome<{
  readonly document: Document
  readonly spec: Spec
  readonly view: Clarification
  readonly scopeChanged: boolean
}> {
  const found = document.specs.find((spec) => spec.id === input.specID)
  if (found === undefined) return reject(`No requirement with id ${input.specID}`, "specID")
  if (found.sessionID !== input.sessionID)
    return reject("This requirement belongs to another conversation", "sessionID")
  if (found.projectID !== undefined && found.projectID !== input.projectID)
    return reject("This requirement belongs to another project", "projectID")

  const version = Requirement.current(found)
  if (version.state === "cancelled") return reject("This requirement was cancelled", "state")
  if (version.version !== input.expectedVersion)
    return reject(`The requirement changed meanwhile; reload version ${version.version}`, "version")

  const revised = Requirement.revise(document, {
    id: input.specID,
    version: {
      classification: version.classification,
      state: version.state,
      objective: input.objective?.trim() ?? version.objective,
      functional: (input.functional ?? version.functional).map((requirement) => ({ ...requirement })),
      nonfunctional: version.nonfunctional.map((requirement) => ({ ...requirement })),
      constraints: version.constraints.map((constraint) => ({ ...constraint })),
      assumptions: version.assumptions.map((assumption) => ({ ...assumption })),
      criteria: (input.criteria ?? version.criteria).map((criterion) => ({ ...criterion })),
      openQuestions: version.openQuestions.map((question) => ({ ...question })),
      outOfScope: [...(input.outOfScope ?? version.outOfScope)],
      round: version.round ?? 0,
    },
  })
  if (!revised.ok) return revised
  return {
    ok: true,
    value: {
      document: revised.value.document,
      spec: revised.value.spec,
      view: view(revised.value.spec),
      scopeChanged: revised.value.scopeChanged,
    },
  }
}

/** Cancelling appends a cancelled version, so the questions and decisions stay readable. */
export function cancel(
  document: Document,
  input: { readonly specID: ID; readonly sessionID: SessionID; readonly projectID?: ProjectV2ID },
): Outcome<{ readonly document: Document; readonly spec: Spec; readonly view: Clarification }> {
  const found = document.specs.find((spec) => spec.id === input.specID)
  if (found === undefined) return reject(`No requirement with id ${input.specID}`, "specID")
  if (found.sessionID !== input.sessionID)
    return reject("This clarification belongs to another conversation", "sessionID")
  if (found.projectID !== undefined && found.projectID !== input.projectID)
    return reject("This clarification belongs to another project", "projectID")

  const version = Requirement.current(found)
  if (version.state === "cancelled") return { ok: true, value: { document, spec: found, view: view(found) } }

  const revised = Requirement.revise(document, {
    id: input.specID,
    version: {
      classification: version.classification,
      state: "cancelled",
      objective: version.objective,
      functional: version.functional.map((requirement) => ({ ...requirement })),
      nonfunctional: version.nonfunctional.map((requirement) => ({ ...requirement })),
      constraints: version.constraints.map((constraint) => ({ ...constraint })),
      assumptions: version.assumptions.map((assumption) => ({ ...assumption })),
      criteria: version.criteria.map((criterion) => ({ ...criterion })),
      openQuestions: version.openQuestions.map((question) => ({ ...question })),
      outOfScope: [...version.outOfScope],
      round: version.round ?? 0,
    },
  })
  if (!revised.ok) return revised
  return {
    ok: true,
    value: { document: revised.value.document, spec: revised.value.spec, view: view(revised.value.spec) },
  }
}

/**
 * Associates an accepted specification with a generated plan.
 *
 * The handoff refuses anything short of ready, so a plan can only be traced to requirements the gate
 * actually admitted. Task association is positional: the planner produces one task per request
 * clause, so a plan with a different task count leaves its links unattributed instead of inventing
 * a mapping.
 */
export function link(document: Document, input: { readonly specID: ID; readonly plan: TaskPlan.Plan }): Outcome<Trace> {
  const handoff = Requirement.handoff(document, input.specID)
  if (!handoff.ok) return handoff
  const aligned = handoff.value.tasks.length === input.plan.tasks.length
  return {
    ok: true,
    value: {
      specID: handoff.value.specID,
      version: handoff.value.version,
      planID: input.plan.id,
      links: handoff.value.tasks.map((task, index) => ({
        requirementID: task.requirementID,
        criterionIDs: [...task.criterionIDs],
        taskIDs: aligned ? [input.plan.tasks[index]!.id] : [],
      })),
    },
  }
}

/** Requirements whose statement or purpose changed between two versions. */
export function affected(previous: Version, next: Version): ReadonlyArray<string> {
  const before = new Map(previous.functional.map((requirement) => [requirement.id, requirement.statement]))
  const after = new Map(next.functional.map((requirement) => [requirement.id, requirement.statement]))
  const changed = [...after.entries()]
    .filter(([id, statement]) => before.get(id) !== statement)
    .map(([id]) => id)
  const removed = [...before.keys()].filter((id) => !after.has(id))
  return [...new Set([...changed, ...removed])]
}

/**
 * Tasks of a plan that a requirement revision invalidated.
 *
 * A task is stale when it links the changed requirement, or when the plan was built from an older
 * requirement version than the one now stored. Only pending work is named: a running or settled task
 * is never rewritten, it is reported.
 */
export function invalidated(
  trace: Trace,
  plan: TaskPlan.Plan,
  current: Version,
  changed: ReadonlyArray<string>,
): ReadonlyArray<TaskPlan.TaskID> {
  const changes = new Set(changed)
  const pending = new Set(
    plan.tasks.filter((task) => task.status === "pending" || task.status === "ready").map((task) => task.id),
  )
  if (trace.version !== current.version) return [...pending]
  return trace.links
    .filter((entry) => changes.has(entry.requirementID))
    .flatMap((entry) => entry.taskIDs)
    .flatMap((id) => {
      const task = plan.tasks.find((candidate) => candidate.id === id)
      // A task that is no longer pending cannot be invalidated, only reported.
      return task === undefined || !pending.has(task.id) ? [] : [task.id]
    })
}

function reject(message: string, field?: string): Requirement.Rejection {
  return { ok: false, message, field }
}
