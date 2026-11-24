export * as Planner from "./planner.js"

import { Agent } from "@openbots/schema/agent"
import { Model } from "@openbots/schema/model"
import { TaskPlan } from "@openbots/schema/task-plan"
import { Data, Result } from "effect"
import { AgentSelection } from "../agent-selection.js"
import { Permission } from "../permission.js"

/**
 * Turns one user request into a proposed task plan.
 *
 * The analysis is deterministic and offline: it splits the request into the work it asks
 * for, derives dependencies between tasks that share a subject, and matches tasks to
 * registered agents by capability and project permission. It never selects a provider or
 * a model by name, and it never runs anything. Executing a plan stays with the session
 * runner and the subagent tool; this module only prepares the work.
 */

/** The parts of a registered agent the planner needs. */
export type Candidate = AgentSelection.Selectable & {
  readonly permissions: Permission.Ruleset
  readonly model?: Model.Ref
}

/** An available model, from any configured provider. */
export interface ModelRef {
  readonly providerID: string
  readonly id: string
}

export interface Input {
  readonly request: string
  /** The Session that owns the plan; scopes plan identity so equal requests cannot share a row. */
  readonly sessionID?: string
  readonly primary: Candidate
  readonly agents: readonly Candidate[]
  /** Names of the tools registered for this location. */
  readonly tools: readonly string[]
  /** Models the configured providers currently offer. */
  readonly models: readonly ModelRef[]
  readonly maxTasks: number
  /** Whether the project allows a child session at all (`experimental.subagent_depth`). */
  readonly delegation: boolean
}

export type Failure = Data.TaggedEnum<{
  /** Nothing in the request asked for work. */
  EmptyRequest: { readonly request: string }
  /** The request needs more tasks than the configured limit allows. */
  TooManyTasks: { readonly count: number; readonly limit: number }
  /** No agent may take a task, so the request must stay with the single agent. */
  Unassignable: { readonly task: TaskPlan.TaskID; readonly capabilities: readonly string[] }
  /** The produced plan failed validation. Defensive: the planner rejects these earlier. */
  InvalidPlan: { readonly issues: readonly TaskPlan.Issue[] }
}>
export const Failure = Data.taggedEnum<Failure>()

export interface Analysis {
  readonly plan: TaskPlan.Plan
  /** Tasks that can start before any other task finishes. */
  readonly independent: readonly TaskPlan.TaskID[]
  /** Whether the plan was split across agents that a subagent tool could host. */
  readonly delegatable: boolean
  /**
   * Capabilities a task cannot run without that this location does not provide. The plan is
   * still shown, because the work is real; the user is asked to enable the tool first.
   */
  readonly missing: readonly { readonly task: TaskPlan.TaskID; readonly capability: string }[]
}

/** One task someone else proposed, before the planner assigns agents and capabilities. */
export interface Proposed {
  readonly description: string
  readonly type: TaskPlan.Type
  /** Earlier task positions this task waits for. A forward, self or unknown reference is ignored. */
  readonly dependsOn?: readonly number[]
  readonly acceptance?: string
}

/** Analysis runs in request order, so the same input always produces the same plan for its Session. */
export function analyze(input: Input): Result.Result<Analysis, Failure> {
  const clauses = split(input.request)
  if (clauses.length === 0) return Result.fail(Failure.EmptyRequest({ request: input.request }))
  if (clauses.length > input.maxTasks)
    return Result.fail(Failure.TooManyTasks({ count: clauses.length, limit: input.maxTasks }))
  return shape(
    input,
    clauses.map((clause, index) => draft(clause, index)),
  )
}

/**
 * The same plan, built from tasks a caller proposed (the model, or a client) instead of from the
 * request text. Identity, agent assignment, capabilities and validation stay here, so a proposed
 * plan is indistinguishable from a deterministic one once it is stored.
 */
export function proposal(input: Input, tasks: readonly Proposed[]): Result.Result<Analysis, Failure> {
  if (tasks.length === 0) return Result.fail(Failure.EmptyRequest({ request: input.request }))
  if (tasks.length > input.maxTasks)
    return Result.fail(Failure.TooManyTasks({ count: tasks.length, limit: input.maxTasks }))
  return shape(
    input,
    tasks.map((task, index) => ({
      id: TaskPlan.TaskID.make(`task-${index + 1}`),
      text: task.description,
      type: task.type,
      sequence: false,
      subject: tokens(task.description),
      ...(task.acceptance === undefined ? {} : { acceptance: task.acceptance }),
    })),
    // Only earlier positions are honoured, so a proposal can never describe a cycle.
    tasks.map((task) => task.dependsOn ?? []),
  )
}

function shape(
  input: Input,
  raw: readonly Draft[],
  proposed?: readonly (readonly number[])[],
): Result.Result<Analysis, Failure> {
  const id = planIDFor(input)
  const drafts = raw.map((item) =>
    // Task IDs are globally keyed by the durable store, just like the plan. Scope them to this
    // plan so equal task positions in another conversation cannot overwrite these rows.
    input.sessionID === undefined ? item : { ...item, id: TaskPlan.TaskID.make(`${id}_${item.id}`) },
  )
  const tasks: TaskPlan.Task[] = []
  for (const [index, item] of drafts.entries()) {
    const agent = assign(item, input, drafts.length > 1)
    if (Result.isFailure(agent)) return Result.fail(agent.failure)
    const profile = profiles[item.type]
    tasks.push({
      id: item.id,
      description: label(item.text),
      objective: sentence(item.text),
      type: item.type,
      agent: agent.success,
      capabilities: capabilities(item.type, input.tools),
      dependencies:
        proposed === undefined
          ? dependencies(drafts, index)
          : [
              ...new Set(
                (proposed[index] ?? []).flatMap((at) => (at >= 0 && at < index ? [drafts[at]!.id] : [])),
              ),
            ],
      expectedOutput: profile.expectedOutput,
      acceptance: item.acceptance ?? profile.acceptance,
      status: "pending",
      access: profile.access,
      cost: profile.cost,
    })
  }

  const plan: TaskPlan.Plan = { id, request: input.request, tasks }
  const issues = TaskPlan.validate(plan, {
    agents: [input.primary.id, ...input.agents.filter((agent) => agent.mode !== "primary").map((agent) => agent.id)],
    maxTasks: input.maxTasks,
  })
  if (issues.length > 0) return Result.fail(Failure.InvalidPlan({ issues }))

  return Result.succeed({
    plan,
    independent: TaskPlan.ready(plan.tasks),
    // One subagent per task is enough to delegate: each task becomes its own child session.
    delegatable: input.delegation && tasks.some((task) => task.agent !== input.primary.id),
    missing: tasks.flatMap((task) =>
      unmet(task.type, input.tools).map((capability) => ({ task: task.id, capability })),
    ),
  })
}

/**
 * The pieces of work a request asks for, in request order, without assigning or running them.
 *
 * Verification uses this to check the accepted plan against the request itself: a clause that
 * produced no task stays an uncovered requirement instead of disappearing from the report.
 */
export function requirements(request: string): readonly string[] {
  return split(request)
}

/** The model-facing form of an analysis. It states the proposal and starts nothing. */
export function render(analysis: Analysis): string {
  const plan = analysis.plan
  const rows = plan.tasks.flatMap((task, index) => [
    ...(index === 0 ? [] : [""]),
    `${task.id} [${task.type}] ${task.description}`,
    `  agent: ${task.agent} · access: ${task.access} · est. ${task.cost?.steps ?? 1} steps`,
    `  depends on: ${task.dependencies.length === 0 ? "none" : task.dependencies.join(", ")}`,
    `  expected output: ${task.expectedOutput}`,
    ...(task.acceptance === undefined ? [] : [`  acceptance: ${task.acceptance}`]),
  ])
  return [
    `<task-plan id="${plan.id}" tasks="${plan.tasks.length}">`,
    "A proposed decomposition of the current request. It is analysis only: it does not authorize any action, permissions still decide what runs, and no task has started.",
    "",
    ...rows,
    "",
    analysis.delegatable
      ? "Independent tasks can be delegated to subagents in child sessions; a task listed as a dependency waits for it."
      : "One agent can take this work in order.",
    ...(analysis.independent.length === plan.tasks.length
      ? []
      : [`Ready now: ${analysis.independent.join(", ")}`]),
    ...(analysis.missing.length === 0
      ? []
      : [
          "Missing capabilities: these tasks need a tool this location does not provide. Ask the user to enable or install it before they are run.",
          ...analysis.missing.map((item) => `- ${item.task}: ${item.capability}`),
        ]),
    "Keep the user's own instructions and scope; do not add work they did not ask for.",
    "The plan panel in the conversation is the authoritative progress view, so do not repeat this plan as a Markdown checklist; report only what changed.",
    "</task-plan>",
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------
// Request decomposition

const verbs: Readonly<Record<string, TaskPlan.Type>> = {
  investigate: "investigation",
  analyze: "investigation",
  analyse: "investigation",
  research: "investigation",
  explore: "investigation",
  inspect: "investigation",
  fetch: "investigation",
  profile: "investigation",
  benchmark: "investigation",
  audit: "review",
  review: "review",
  assess: "review",
  evaluate: "review",
  implement: "implementation",
  fix: "implementation",
  commit: "implementation",
  push: "implementation",
  merge: "implementation",
  add: "implementation",
  update: "implementation",
  change: "implementation",
  refactor: "implementation",
  create: "implementation",
  build: "implementation",
  remove: "implementation",
  delete: "implementation",
  migrate: "implementation",
  optimize: "implementation",
  improve: "implementation",
  repair: "implementation",
  rewrite: "implementation",
  document: "documentation",
  describe: "documentation",
  test: "verification",
  verify: "verification",
  run: "verification",
  check: "verification",
  validate: "verification",
  lint: "verification",
}

const filler = [
  "please",
  "then",
  "also",
  "finally",
  "next",
  "first",
  "and",
  "or",
  "so",
  "now",
  "can",
  "could",
  "would",
  "will",
  "you",
  "we",
  "i",
  "lets",
  "let",
  "help",
  "me",
  "need",
  "want",
  "to",
]

const stopwords = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "about",
  "across",
  "after",
  "before",
  "during",
  "over",
  "under",
  "between",
  "this",
  "that",
  "these",
  "those",
  "there",
  "their",
  "them",
  "they",
  "it",
  "its",
  "all",
  "any",
  "some",
  "both",
  "each",
  "every",
  "new",
  "existing",
  "current",
  "same",
  "other",
  "more",
  "most",
  "less",
  "only",
  "just",
  "very",
  "like",
  "than",
  "too",
  "not",
  "but",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "does",
  "did",
  "can",
  "will",
  "should",
  "must",
  "would",
  "could",
  "may",
  "might",
  "use",
  "using",
  "via",
  "per",
  "within",
  "while",
  "when",
  "where",
  "what",
  "which",
  "how",
  "why",
  "sure",
  "make",
  "ensure",
  "properly",
  "correctly",
  "again",
])

/** Delivery steps act on the work immediately before them, not on an earlier investigation. */
const sequence = new Set(["commit", "push", "merge"])

const clauses = new RegExp(
  [
    `\\s+(?:and then|and also|then|also|and|plus)\\s+(?=(?:${filler.join("|")}\\s+)*(?:${Object.keys(verbs).join("|")})\\b)`,
    `,\\s+(?=(?:${filler.join("|")}\\s+)*(?:${Object.keys(verbs).join("|")})\\b)`,
  ].join("|"),
  "i",
)

/**
 * Splits a request into clauses that look like they ask for work. A clause must open with
 * an imperative verb, so explanatory text, questions, and noun lists stay with the clause
 * they belong to instead of becoming tasks.
 */
function split(request: string): readonly string[] {
  return request
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""))
    .filter((line) => line.trim().length > 0)
    .join("\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .flatMap((sentence) => sentence.split(clauses))
    .flatMap(objects)
    .map(clean)
    .filter((clause) => clause.length > 0 && op(verbs, clause))
}

/**
 * One verb can govern a list of objects: "Analyze the auth flow, the cache, and the tests"
 * asks for the same work on each of them. The verb carries over so every task reads as a
 * sentence on its own, and a segment that only continues the clause ("which crashes…",
 * "for the retry path") keeps the list intact instead of inventing a task.
 */
function objects(clause: string): readonly string[] {
  const verb = op(verbs, clause)
  if (verb === undefined) return [clause]
  const parts = clause.split(/\s*,\s*(?:and\s+)?/i).map((part) => part.trim())
  if (parts.length < 2 || !parts.every((part, index) => index === 0 || isObject(part))) return [clause]
  const head = strip(parts[0]!).split(/\s+/)[0]!
  return parts.map((part, index) => (index === 0 ? part : `${head} ${part}`))
}

/** Words that start a continuation of the clause instead of naming another object. */
const continues = new Set([
  "and",
  "or",
  "plus",
  "which",
  "that",
  "where",
  "when",
  "who",
  "whose",
  "because",
  "since",
  "while",
  "but",
  "so",
  "then",
  "to",
  "for",
  "with",
  "without",
  "including",
  "using",
  "from",
  "in",
  "on",
  "at",
  "by",
  "as",
  "after",
  "before",
  "during",
  "into",
  "per",
  "versus",
  "e.g",
  "i.e",
])

function isObject(part: string) {
  const first = strip(part).split(/\s+/)[0]?.toLowerCase().replace(/[^a-z.]/g, "") ?? ""
  if (part.length === 0 || continues.has(first)) return false
  return op(verbs, part) === undefined
}

/** The imperative verb a clause opens with, if the clause asks for work at all. */
function op(verbs: Record<string, TaskPlan.Type>, clause: string): TaskPlan.Type | undefined {
  const verb = strip(clause).split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? ""
  return verbs[verb]
}

function clean(clause: string): string {
  return clause
    .replace(/^[\s"'([]+/, "")
    .replace(/[\s"')[\] ]+$/, "")
    .replace(/[.;,]+$/, "")
    .trim()
}

/** Removes the polite or sequencing words before an imperative verb. */
function strip(clause: string): string {
  const words = clause.split(/\s+/)
  let index = 0
  while (index < words.length && filler.includes(words[index]!.toLowerCase().replace(/[.,:;]$/, ""))) index++
  return words.slice(index).join(" ")
}

interface Draft {
  readonly id: TaskPlan.TaskID
  readonly text: string
  readonly type: TaskPlan.Type
  readonly sequence: boolean
  readonly subject: readonly string[]
  /** What makes this task verifiably done, when the proposal stated it instead of the profile. */
  readonly acceptance?: string
}

function draft(clause: string, index: number): Draft {
  const text = stripTrailingPunctuation(strip(clause))
  return {
    id: TaskPlan.TaskID.make(`task-${index + 1}`),
    text,
    type: op(verbs, clause) ?? "other",
    sequence: sequence.has(strip(clause).split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? ""),
    subject: tokens(text),
  }
}

function stripTrailingPunctuation(text: string) {
  return text.replace(/[.;,:\s]+$/, "").trim()
}

/** The words that identify what a task is about, reduced so plurals match. */
function tokens(text: string): readonly string[] {
  const normalized = (text.toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) ?? [])
    .filter((token) => token.length > 2 && !stopwords.has(token) && !(token in verbs))
    .map((token) => (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token))
  return [...new Set(normalized)]
}

function sharesSubject(left: readonly string[], right: readonly string[]): boolean {
  return left.some((token) => right.includes(token))
}

/**
 * A dependent task points at every earlier task that shares its subject and asks for a
 * different kind of work, so investigation precedes implementation precedes verification.
 * A task that names no subject of its own ("implement the fix", "run the tests") refers to
 * the work an earlier task described, so it also waits for the nearest task its kind of
 * work follows from. Edges only ever point forward, which keeps the graph acyclic, and
 * tasks with unrelated subjects stay independent.
 */
function dependencies(drafts: readonly Draft[], index: number): readonly TaskPlan.TaskID[] {
  const current = drafts[index]!
  const earlier = drafts.slice(0, index)
  const shared = earlier
    .filter((earlier) => rank[earlier.type] !== rank[current.type] && sharesSubject(earlier.subject, current.subject))
    .map((earlier) => earlier.id)
  // Commit, push and merge must never overtake the work they publish or its checks.
  if (current.sequence) {
    const previous = earlier.at(-1)
    return previous === undefined || shared.includes(previous.id) ? shared : [...shared, previous.id]
  }
  if (!elided(current.subject)) return shared
  const source = earlier.findLast((earlier) => predecessor[current.type].includes(earlier.type))
  return source === undefined || shared.includes(source.id) ? shared : [...shared, source.id]
}

/**
 * No word of its own: everything the task names points at work an earlier task described.
 * An empty subject counts too, because "implement the fix" names only a verb and a pointer.
 */
function elided(subject: readonly string[]) {
  return subject.every((token) => reference.has(token))
}

/** Which kind of earlier work a task that names nothing new follows from. */
const predecessor: Readonly<Record<TaskPlan.Type, readonly TaskPlan.Type[]>> = {
  investigation: [],
  review: [],
  implementation: ["investigation", "review"],
  documentation: ["implementation", "investigation"],
  verification: ["implementation", "investigation"],
  other: ["investigation"],
}

/** Words that point at earlier work instead of naming a subject: "the fix", "the tests". */
const reference = new Set([
  "fix",
  "change",
  "patch",
  "edit",
  "update",
  "it",
  "this",
  "that",
  "these",
  "those",
  "above",
  "previous",
  "prior",
  "result",
  "finding",
  "issue",
  "bug",
  "defect",
  "problem",
  "test",
  "suite",
  "build",
  "check",
  "lint",
])

const rank: Readonly<Record<TaskPlan.Type, number>> = {
  investigation: 0,
  review: 0,
  implementation: 1,
  documentation: 2,
  verification: 3,
  other: 2,
}

// ---------------------------------------------------------------------------------------------
// Task shape

interface Profile {
  readonly access: TaskPlan.Access
  readonly cost: TaskPlan.Cost
  readonly expectedOutput: string
  readonly acceptance: string
}

const profiles: Readonly<Record<TaskPlan.Type, Profile>> = {
  investigation: {
    access: "read",
    cost: { steps: 3, tokens: 20_000 },
    expectedOutput: "Findings and the files or references they came from.",
    acceptance: "Every finding names the file or reference it came from.",
  },
  review: {
    access: "read",
    cost: { steps: 3, tokens: 16_000 },
    expectedOutput: "A review of the current state, with concrete issues and where they are.",
    acceptance: "Each issue names where it is and why it matters.",
  },
  implementation: {
    access: "write",
    cost: { steps: 5, tokens: 36_000 },
    expectedOutput: "The requested change applied, with the affected checks passing.",
    acceptance: "The change is applied and the affected checks pass.",
  },
  documentation: {
    access: "write",
    cost: { steps: 2, tokens: 10_000 },
    expectedOutput: "Documentation that describes the current behavior accurately.",
    acceptance: "The documented behavior matches the code as it is now.",
  },
  verification: {
    access: "read",
    cost: { steps: 3, tokens: 18_000 },
    expectedOutput: "Check results, including failures and their causes.",
    acceptance: "The checks ran and their results are reported, including failures.",
  },
  other: {
    access: "read",
    cost: { steps: 2, tokens: 12_000 },
    expectedOutput: "A report of what was done and anything left unresolved.",
    acceptance: "The outcome is reported with anything unresolved called out.",
  },
}

/**
 * The one capability a task type cannot do its work without, when no tool provides it.
 * Optional extras never block a plan; only a task with no way to run is reported, so the
 * user can act on a real missing prerequisite instead of a guess.
 */
function unmet(type: TaskPlan.Type, tools: readonly string[]): readonly string[] {
  const anyOf = (names: readonly string[]) => names.some((name) => tools.includes(name))
  switch (type) {
    case "implementation":
    case "documentation":
      return anyOf(["edit", "patch", "write"]) ? [] : ["edit"]
    case "verification":
      return anyOf(["shell", "bash"]) ? [] : ["shell"]
    case "investigation":
    case "review":
    case "other":
      return anyOf(["read"]) ? [] : ["read"]
  }
}

/**
 * Tools a task type needs, narrowed to the tools this location registers, so a tool that
 * is not present here never blocks planning.
 */
function capabilities(type: TaskPlan.Type, tools: readonly string[]): readonly string[] {
  const available = (names: readonly string[]) => names.filter((name) => tools.includes(name))
  const read = available(["read"])
  switch (type) {
    case "investigation":
    case "review":
      return [...read, ...available(["grep", "glob"])]
    case "implementation":
      return [...read, ...available(["edit", "patch", "write"]).slice(0, 1)]
    case "documentation":
      return [...read, ...available(["write", "edit"]).slice(0, 1)]
    case "verification":
      return [...read, ...available(["shell"]).slice(0, 1)]
    case "other":
      return read
  }
}

function label(text: string) {
  const collapsed = text.replace(/\s+/g, " ").trim()
  const capitalized = collapsed.charAt(0).toUpperCase() + collapsed.slice(1)
  return capitalized.length > 80 ? `${capitalized.slice(0, 79)}…` : capitalized
}

function sentence(text: string) {
  const collapsed = text.replace(/\s+/g, " ").trim()
  const capitalized = collapsed.charAt(0).toUpperCase() + collapsed.slice(1)
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`
}

// ---------------------------------------------------------------------------------------------
// Agent selection

function assign(draft: Draft, input: Input, multi: boolean): Result.Result<Agent.ID, Failure> {
  const needs = capabilities(draft.type, input.tools)
  if (!multi) return Result.succeed(input.primary.id)
  if (input.delegation) {
    const eligible = input.agents
      .filter((agent) => agent.mode !== "primary" && !agent.hidden && agent.id !== input.primary.id)
      .filter((agent) => permitted(needs, agent.permissions))
      // A project that denies this agent to the primary cannot be worked around by planning.
      .filter((agent) => Permission.evaluate("subagent", agent.id, input.primary.permissions).effect !== "deny")
      .filter((agent) => agent.model === undefined || input.models.some((model) => matches(agent.model!, model)))
      .map((agent) => ({ agent, score: affinity(draft, agent) }))
      .toSorted((left, right) => right.score - left.score || left.agent.id.localeCompare(right.agent.id))
    if (eligible.length > 0) return Result.succeed(eligible[0]!.agent.id)
  }
  if (permitted(needs, input.primary.permissions)) return Result.succeed(input.primary.id)
  return Result.fail(Failure.Unassignable({ task: draft.id, capabilities: needs }))
}

/** A specialist a task type should prefer, weighted so a task-specific specialist wins a tie. */
const preference: Readonly<Record<TaskPlan.Type, Readonly<Record<string, number>>>> = {
  investigation: { debugging: 2, security: 2, database: 2, research: 1, "business-analyst": 1, "browser-automation": 1 },
  review: { "code-review": 4, security: 1 },
  implementation: { coding: 4, devops: 2, database: 2, "browser-automation": 2, "document-excel": 4 },
  documentation: { "document-excel": 4, "business-analyst": 2 },
  verification: { testing: 4, verification: 2, "code-review": 1, devops: 1 },
  other: {},
}

/**
 * Ranks one eligible agent for one task. The catalog's declared capabilities, tools and skills are
 * scored by the same selector delegation uses; the task type then breaks ties toward the specialist
 * that owns that kind of work. Generic agents are only a fallback when no specialist matches.
 */
function affinity(draft: Draft, agent: Candidate) {
  const id = String(agent.id)
  const semantic = AgentSelection.score({
    text: draft.text,
    agent,
  })
  const preferred = preference[draft.type][id] ?? 0
  const generic = id === "general" ? 0.5 : id === "explore" && (draft.type === "investigation" || draft.type === "review") ? 0.5 : 0
  return semantic + preferred + generic
}

function permitted(capabilities: readonly string[], rules: Permission.Ruleset): boolean {
  return capabilities.every((capability) => Permission.evaluate(capability, "*", rules).effect !== "deny")
}

function matches(left: Model.Ref, right: ModelRef) {
  return left.providerID === right.providerID && left.id === right.id
}

const hash = (value: string) =>
  [...value]
    .reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5)
    .toString(16)
    .padStart(8, "0")

/**
 * The identity of the plan one request produces. It is derived before any model runs, so a retry, a
 * repeated Step or a second call in the same conversation names the same plan instead of a new one.
 */
export function planIDFor(input: {
  readonly sessionID?: string
  readonly primary: Candidate
  readonly request: string
}): TaskPlan.ID {
  // A plan is durable and identified globally, so the Session is part of its identity. Without
  // this, two conversations asking the same request would collide on one plan row.
  const scope = input.sessionID === undefined ? input.primary.id : `${input.primary.id}\u0000${input.sessionID}`
  return TaskPlan.ID.make(`plan_${hash(`${scope}\u0000${input.request}`)}`)
}
