export * as Requirement from "./requirement.js"

import { Option, Schema } from "effect"
import path from "path"
import { rename } from "fs/promises"
import {
  Answer,
  Assumption,
  Constraint,
  Criterion,
  Document,
  ID,
  Prompt,
  Readiness,
  Spec,
  Version,
} from "@openbots/schema/requirement"

export const filename = "requirements.json"

export type Rejection = { readonly ok: false; readonly message: string; readonly field?: string }
export type Outcome<T> = { readonly ok: true; readonly value: T } | Rejection

export const empty: Document = { version: 1, specs: [] }

const reject = (message: string, field?: string): Rejection => ({ ok: false, message, field })
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const decodeDocument = Schema.decodeUnknownOption(Document)

export function fromJson(text: string): Document {
  if (!text.trim()) return empty
  const raw = decodeJson(text)
  if (Option.isNone(raw)) return empty
  return Option.getOrElse(decodeDocument(raw.value), () => empty)
}

export type Reason = { readonly kind: string; readonly detail: string }
export type Assessment = { readonly readiness: Readiness; readonly reasons: ReadonlyArray<Reason> }

/**
 * A request is executable when its structure says so, not when a model says it is 95% sure.
 * Blocking facts are collected first, then the strongest reason decides the verdict.
 */
export const conflictingPairs: ReadonlyArray<readonly [Constraint["kind"], Constraint["kind"]]> = [
  ["read_only", "modifies_files"],
  ["requires_auth", "public_access"],
  ["local_only", "cloud_required"],
  ["offline_only", "network_required"],
]

export function conflicts(version: Version): ReadonlyArray<Reason> {
  const kinds = new Set(version.constraints.map((constraint) => constraint.kind))
  return conflictingPairs.flatMap(([left, right]) =>
    kinds.has(left) && kinds.has(right)
      ? [{ kind: "conflict", detail: `The request requires both '${left}' and '${right}'.` }]
      : [],
  )
}

/** Essential questions that nobody answered block execution; optional ones never do. */
export function unanswered(version: Version): ReadonlyArray<Prompt> {
  const answered = new Set(version.answers.filter((answer) => !answer.skipped).map((answer) => answer.questionID))
  return version.openQuestions.filter((question) => question.essential && !answered.has(question.id))
}

export function assess(version: Version): Assessment {
  const reasons: Reason[] = []

  if (!version.objective.trim()) reasons.push({ kind: "objective", detail: "The request has no stated objective." })
  reasons.push(...conflicts(version))
  for (const question of unanswered(version))
    reasons.push({ kind: "question", detail: `An essential decision is open: ${question.text}` })

  const unvalidated = version.assumptions.filter(
    (assumption) => assumption.risk === "high" && !assumption.validated && assumption.source === "unverified",
  )
  for (const assumption of unvalidated)
    reasons.push({
      kind: "assumption",
      detail: `High-risk assumption was never confirmed: ${assumption.description}`,
    })

  const covered = new Set(version.criteria.filter((criterion) => criterion.stale !== true).map((c) => c.requirementID))
  for (const requirement of version.functional)
    if (requirement.origin === "explicit" && !covered.has(requirement.id))
      reasons.push({
        kind: "criteria",
        detail: `Requirement ${requirement.id} has no current acceptance criterion.`,
      })

  if (reasons.some((reason) => reason.kind === "objective" || reason.kind === "assumption"))
    return { readiness: "BLOCKED", reasons }
  if (reasons.length > 0) return { readiness: "CLARIFICATION_REQUIRED", reasons }

  const assumptions = version.assumptions.filter((assumption) => assumption.source !== "user")
  if (assumptions.length > 0)
    return {
      readiness: "READY_WITH_ASSUMPTIONS",
      reasons: assumptions.map((assumption) => ({
        kind: "assumption",
        detail: `${assumption.id} comes from ${assumption.source} and is applied as stated.`,
      })),
    }
  return { readiness: "READY", reasons: [] }
}

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ")

/**
 * Only questions that still need an answer are asked. A question whose text or decision was
 * already settled is dropped, so a resumed clarification cannot repeat itself.
 */
export function askable(version: Version, candidates: ReadonlyArray<Prompt>): ReadonlyArray<Prompt> {
  const answered = new Set(version.answers.filter((answer) => !answer.skipped).map((answer) => answer.questionID))
  const decided = new Set(version.decisions.map((decision) => normalize(decision.answer)))
  const existing = new Set(version.openQuestions.map((question) => normalize(question.text)))
  const seen = new Set<string>()
  return candidates.filter((candidate) => {
    if (!candidate.text.trim()) return false
    const key = normalize(candidate.text)
    if (answered.has(candidate.id) || decided.has(key) || existing.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function requireSpec(document: Document, id: ID): Outcome<Spec> {
  const spec = document.specs.find((item) => item.id === id)
  return spec ? { ok: true, value: spec } : reject(`No requirement with id ${id}`, "id")
}

/** The newest version; a spec always has at least one, which `create` guarantees. */
export function current(spec: Spec): Version {
  return spec.versions[spec.versions.length - 1]!
}

/** A project spec is readable only from its own project; global specs are shared. */
export function visible(document: Document, projectID?: string): ReadonlyArray<Spec> {
  return document.specs.filter(
    (spec) => spec.projectID === undefined || (projectID !== undefined && spec.projectID === projectID),
  )
}

export function create(document: Document, input: Parameters<typeof makeVersion>[0] & { sessionID: Spec["sessionID"]; projectID?: Spec["projectID"]; originalRequest: string }) {
  const version = makeVersion(input)
  const spec: Spec = {
    id: ID.create(),
    sessionID: input.sessionID,
    projectID: input.projectID,
    originalRequest: input.originalRequest,
    versions: [version],
  }
  return { ok: true as const, value: { document: { ...document, specs: [...document.specs, spec] }, spec } }
}

function makeVersion(input: {
  objective: string
  classification?: Version["classification"]
  functional?: ReadonlyArray<Version["functional"][number]>
  nonfunctional?: ReadonlyArray<Version["nonfunctional"][number]>
  constraints?: ReadonlyArray<Constraint>
  assumptions?: ReadonlyArray<Assumption>
  criteria?: ReadonlyArray<Criterion>
  openQuestions?: ReadonlyArray<Prompt>
  outOfScope?: ReadonlyArray<string>
  state?: Version["state"]
  /** Bounded clarification round this version belongs to; omitted means the first round. */
  round?: number
}): Version {
  return {
    version: 1,
    classification: input.classification ?? "clear",
    state: input.state ?? "ready_for_review",
    objective: input.objective,
    functional: input.functional ?? [],
    nonfunctional: input.nonfunctional ?? [],
    constraints: input.constraints ?? [],
    assumptions: input.assumptions ?? [],
    criteria: input.criteria ?? [],
    openQuestions: input.openQuestions ?? [],
    answers: [],
    decisions: [],
    outOfScope: input.outOfScope ?? [],
    round: input.round ?? 0,
    time: Date.now(),
  }
}

/**
 * Records user answers as decisions only. There is deliberately no field here that could carry a
 * tool permission, an approval token or a sandbox grant: answering a question is not authorizing
 * an action, and the execution boundary still asks for its own approval.
 */
export function answer(
  document: Document,
  input: { id: ID; answers: ReadonlyArray<Answer> },
): Outcome<{ document: Document; spec: Spec; assessment: Assessment }> {
  const found = requireSpec(document, input.id)
  if (!found.ok) return found
  const spec = found.value
  const version = current(spec)
  const known = new Set(version.openQuestions.map((question) => question.id))

  for (const item of input.answers) {
    if (!known.has(item.questionID)) return reject(`Unknown clarification question ${item.questionID}`, "answers")
    if (item.values.some((value) => value.trim().length === 0)) return reject("A clarification answer cannot be blank", "answers")
  }

  const answeredIDs = new Set(input.answers.map((item) => item.questionID))
  const merged = [
    ...version.answers.filter((existing) => !answeredIDs.has(existing.questionID)),
    ...input.answers,
  ]
  const decisions = [
    ...version.decisions.filter((decision) => !answeredIDs.has(decision.questionID)),
    ...input.answers.flatMap((item) =>
      item.skipped
        ? []
        : [{ questionID: item.questionID, answer: item.values.join(", "), decidedAt: item.answeredAt }],
    ),
  ]

  const remaining = version.openQuestions.filter((question) => question.essential && !answeredIDs.has(question.id))
  const next: Version = {
    ...version,
    version: version.version + 1,
    state: remaining.length > 0 ? "partially_answered" : "ready_for_review",
    answers: merged,
    decisions,
    openQuestions: version.openQuestions,
    time: Date.now(),
  }
  const assessment = assess(next)
  const updated: Spec = { ...spec, versions: [...spec.versions.slice(0, -1), next] }
  return {
    ok: true,
    value: {
      document: { ...document, specs: document.specs.map((item) => (item.id === spec.id ? updated : item)) },
      spec: updated,
      assessment,
    },
  }
}

/**
 * A revision appends a version and keeps the original request untouched. Criteria tied to a
 * requirement that changed are marked stale instead of deleted, so a reader can see what was
 * invalidated rather than losing the evidence that it once existed.
 */
export function revise(
  document: Document,
  input: { id: ID; version: Omit<Version, "version" | "time" | "answers" | "decisions"> },
): Outcome<{ document: Document; spec: Spec; scopeChanged: boolean; stale: ReadonlyArray<string> }> {
  const found = requireSpec(document, input.id)
  if (!found.ok) return found
  const spec = found.value
  const previous = current(spec)

  const before = new Map(previous.functional.map((requirement) => [requirement.id, requirement.statement]))
  const after = new Map(input.version.functional.map((requirement) => [requirement.id, requirement.statement]))
  const changed = new Set(
    [...before.entries()].filter(([id, statement]) => after.get(id) !== statement).map(([id]) => id),
  )
  for (const id of after.keys()) if (!before.has(id)) changed.add(id)
  const scopeChanged = changed.size > 0

  const next: Version = {
    ...input.version,
    version: previous.version + 1,
    answers: previous.answers,
    decisions: previous.decisions,
    time: Date.now(),
    criteria: input.version.criteria.map((criterion) =>
      changed.has(criterion.requirementID) ? { ...criterion, stale: true } : criterion,
    ),
  }
  const updated: Spec = { ...spec, versions: [...spec.versions, next] }
  return {
    ok: true,
    value: {
      document: { ...document, specs: document.specs.map((item) => (item.id === spec.id ? updated : item)) },
      spec: updated,
      scopeChanged,
      stale: next.criteria.filter((criterion) => criterion.stale).map((criterion) => criterion.id),
    },
  }
}

export type Handoff = {
  readonly specID: ID
  readonly version: number
  readonly readiness: Assessment["readiness"]
  /** Requirements to tasks: a task may only claim a requirement that has a current criterion. */
  readonly tasks: ReadonlyArray<{ readonly requirementID: string; readonly criterionIDs: ReadonlyArray<string> }>
}

/** Execution handoff refuses anything short of ready, so unclear work never reaches the scheduler. */
export function handoff(document: Document, id: ID): Outcome<Handoff> {
  const found = requireSpec(document, id)
  if (!found.ok) return found
  const version = current(found.value)
  const assessment = assess(version)
  if (assessment.readiness === "CLARIFICATION_REQUIRED" || assessment.readiness === "BLOCKED")
    return reject(
      `Requirements are not executable (${assessment.readiness}): ${assessment.reasons.map((reason) => reason.detail).join(" ")}`,
      "readiness",
    )
  return {
    ok: true,
    value: {
      specID: found.value.id,
      version: version.version,
      readiness: assessment.readiness,
      tasks: version.functional.map((requirement) => ({
        requirementID: requirement.id,
        criterionIDs: version.criteria
          .filter((criterion) => criterion.requirementID === requirement.id && criterion.stale !== true)
          .map((criterion) => criterion.id),
      })),
    },
  }
}

/** Markdown export of the current version; no secrets exist in the model to leak. */
export function toMarkdown(spec: Spec): string {
  const version = current(spec)
  const lines = [
    `# Requirement ${spec.id} (version ${version.version})`,
    "",
    `Objective: ${version.objective}`,
    `Classification: ${version.classification}`,
    `Readiness: ${assess(version).readiness}`,
    "",
    "## Functional",
    ...version.functional.map((requirement) => `- ${requirement.id} (${requirement.origin}): ${requirement.statement}`),
    "",
    "## Acceptance criteria",
    ...version.criteria.map(
      (criterion) =>
        `- ${criterion.id} [${criterion.requirementID}] Given ${criterion.given}, when ${criterion.when}, then ${criterion.then}${criterion.stale ? " (stale)" : ""}`,
    ),
    "",
    "## Decisions",
    ...version.decisions.map((decision) => `- ${decision.questionID}: ${decision.answer}`),
    "",
    "## Assumptions",
    ...version.assumptions.map(
      (assumption) => `- ${assumption.id} (${assumption.source}, ${assumption.risk}): ${assumption.description}`,
    ),
  ]
  return `${lines.join("\n")}\n`
}

export type Store = { readonly read: Document; readonly write: (document: Document) => Promise<void> }

export function fileStore(directory: string): Store {
  const target = path.join(directory, filename)
  return {
    read: empty,
    write: async (document) => {
      const temporary = `${target}.${crypto.randomUUID()}.tmp`
      await Bun.write(temporary, `${JSON.stringify(document, null, 2)}\n`)
      await rename(temporary, target)
    },
  }
}

export async function open(directory: string): Promise<Store> {
  const store = fileStore(directory)
  const text = await Bun.file(path.join(directory, filename))
    .text()
    .catch(() => "")
  return { ...store, read: fromJson(text) }
}
