export * as CapabilitySelection from "./capability-selection.js"

import { scoreEntry, termForms, tokenize } from "@openbots/codemode"
import { Capability } from "@openbots/schema/capability"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer } from "effect"
import type { CapabilityCatalog } from "./capability.js"

export const Candidate = Capability.Candidate
export type Candidate = Capability.Candidate
export const Selection = Capability.Selection
export type Selection = Capability.Selection
export const Missing = Capability.Missing
export type Missing = Capability.Missing

export type Input = {
  readonly capabilities: ReadonlyArray<CapabilityCatalog.Info>
  readonly sources: ReadonlyArray<CapabilityCatalog.SourceStatus>
  /** The request a selection is for; without one the selection is empty. */
  readonly task?: string
  readonly limit?: number
  /** Estimated tokens the rendered shortlist may use. */
  readonly budget?: number
  /** Recent successful executions by capability ID, when a caller records them. */
  readonly usage?: Readonly<Record<string, number>>
}

export interface Interface {
  readonly select: (input: Input) => Effect.Effect<Selection>
}

const DEFAULT_LIMIT = 5
const DEFAULT_BUDGET = 300
const MAX_MISSING = 3
/** Rendered guidance is estimated at four characters per token, like the Code Mode catalog. */
const CHARACTERS_PER_TOKEN = 4
/** Characters a rendered candidate needs beyond its name and reason. */
const CANDIDATE_OVERHEAD = 48
const MISSING_OVERHEAD = 64
const HEADER_OVERHEAD = 200
const DIRECT_WEIGHT = 5
const EXPANSION_WEIGHT = 2
const PINNED_BONUS = 6
const USAGE_BONUS = 2
const USAGE_CAP = 3

type Vocabulary = {
  readonly triggers: ReadonlyArray<string>
  readonly related: ReadonlyArray<string>
}

// Words every capability description contains; matching them would rank everything equally.
const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "to",
  "of",
  "in",
  "on",
  "at",
  "by",
  "it",
  "as",
  "or",
  "an",
  "is",
  "be",
  "do",
  "if",
  "so",
  "up",
  "out",
  "off",
  "per",
  "than",
  "then",
  "there",
  "here",
  "also",
  "just",
  "only",
  "more",
  "most",
  "very",
  "each",
  "every",
  "both",
  "between",
  "during",
  "without",
  "within",
  "this",
  "that",
  "these",
  "those",
  "into",
  "onto",
  "over",
  "under",
  "about",
  "after",
  "before",
  "when",
  "what",
  "which",
  "while",
  "your",
  "their",
  "our",
  "my",
  "me",
  "you",
  "all",
  "any",
  "some",
  "please",
  "can",
  "could",
  "should",
  "would",
  "have",
  "has",
  "been",
  "was",
  "are",
  "how",
  "not",
  "use",
  "using",
  "via",
])

// Task vocabulary only widens the query. Scoring still runs over capability metadata, so a new skill
// or MCP tool matches its own description without an entry here.
const VOCABULARY: ReadonlyArray<Vocabulary> = [
  { triggers: ["review", "reviews", "audit", "audits", "critique"], related: ["lint", "quality", "security", "style", "convention"] },
  {
    triggers: ["reference", "references", "usage", "usages", "definition", "definitions", "symbol", "symbols", "navigate"],
    related: ["find", "locate", "code", "source", "index"],
  },
  {
    triggers: ["api", "apis", "endpoint", "endpoints", "rest", "http", "controller", "route", "routes", "openapi"],
    related: ["request", "response", "handler", "server", "schema"],
  },
  { triggers: ["test", "tests", "testing", "spec", "specs", "coverage"], related: ["assertion", "fixture", "mock", "suite", "run"] },
  {
    triggers: ["debug", "debugging", "bug", "bugs", "error", "errors", "failure", "failures", "stacktrace", "trace"],
    related: ["reproduce", "log", "logs", "diagnose", "fix"],
  },
  {
    triggers: ["git", "commit", "commits", "branch", "branches", "merge", "rebase", "diff", "push", "pull", "stash"],
    related: ["repository", "repo", "history", "change", "changes"],
  },
  {
    triggers: ["jira", "issue", "issues", "ticket", "tickets", "backlog", "sprint"],
    related: ["tracker", "assignee", "status", "priority"],
  },
  { triggers: ["doc", "docs", "documentation", "readme", "changelog"], related: ["write", "document", "comment", "comments", "guide", "explain"] },
  {
    triggers: ["browser", "page", "pages", "click", "screenshot", "e2e", "playwright", "dom"],
    related: ["ui", "render", "selenium", "puppeteer", "screenshot"],
  },
  {
    triggers: ["deploy", "deployment", "kubernetes", "k8s", "docker", "terraform", "ci", "infra", "cluster"],
    related: ["pipeline", "container", "helm", "cloud", "release"],
  },
  {
    triggers: ["database", "databases", "sql", "query", "queries", "migration", "migrations", "postgres", "postgresql", "sqlite", "mysql"],
    related: ["schema", "table", "tables", "index", "transaction"],
  },
  {
    triggers: ["code", "source", "file", "files", "function", "functions", "class", "classes", "method", "methods", "repo", "repository"],
    related: ["symbol", "implementation", "module", "package"],
  },
]

/** A read-only selector over a projected catalog; it never executes or loads a capability. */
export class Service extends Context.Service<Service, Interface>()("@openbots/CapabilitySelection") {}

const layer = Layer.effect(
  Service,
  Effect.sync(() => {
    // One entry suffices: a step re-ranks only when the task or a capability source revision changes.
    let cached: { readonly key: string; readonly value: Selection } | undefined

    return Service.of({
      select: Effect.fn("CapabilitySelection.select")(function* (input) {
        const task = input.task?.trim() ?? ""
        if (task.length === 0) return empty(input)
        const key = cacheKey(input, task)
        if (cached?.key === key) return cached.value
        const value = rank(input, task)
        cached = { key, value }
        return value
      }),
    })
  }),
)

export const intent = (task: string) => {
  const direct = [...new Set(tokenize(task).filter((term) => term.length > 1 && !STOPWORDS.has(term)))]
  const known = new Set(direct)
  const expanded = new Set<string>()
  for (const vocabulary of VOCABULARY) {
    if (!vocabulary.triggers.some((trigger) => known.has(trigger))) continue
    for (const related of vocabulary.related) if (!known.has(related)) expanded.add(related)
  }
  return { direct, expanded: [...expanded].toSorted(compare) }
}

function empty(input: Input): Selection {
  return { intent: [], candidates: [], missing: [], budget: input.budget ?? DEFAULT_BUDGET }
}

function cacheKey(input: Input, task: string) {
  return [
    task,
    input.limit ?? DEFAULT_LIMIT,
    input.budget ?? DEFAULT_BUDGET,
    ...input.capabilities.map((capability) => `${capability.id}:${capability.revision}`),
    ...input.sources.map((source) => `${source.type}:${source.identifier}:${source.state}:${source.revision}`),
    ...Object.entries(input.usage ?? {})
      .toSorted(([left], [right]) => compare(left, right))
      .map(([id, count]) => `${id}=${count}`),
  ].join("\u0000")
}

function rank(input: Input, task: string): Selection {
  const budget = input.budget ?? DEFAULT_BUDGET
  const limit = input.limit ?? DEFAULT_LIMIT
  const { direct, expanded } = intent(task)
  const directTerms = direct.map(termForms)
  const expandedTerms = expanded.map(termForms)
  const ranked = input.capabilities
    .flatMap((capability) => {
      if (capability.availability !== "available") return []
      // Projections already omit denied capabilities; a diagnostic projection must not turn one into a lead.
      if (capability.permission.state === "deny") return []
      // A skill that opted out stays loadable by name; it just never gets selected automatically.
      if (capability.kind === "skill" && capability.ranking?.autoinvoke === false) return []
      const entry = searchable(capability)
      const score =
        scoreEntry(entry, directTerms) * DIRECT_WEIGHT +
        scoreEntry(entry, expandedTerms) * EXPANSION_WEIGHT +
        bonus(capability, input.usage)
      return score > 0 ? [{ capability, score, text: entry.searchText }] : []
    })
    .toSorted((left, right) => right.score - left.score || compare(left.capability.id, right.capability.id))

  const missing = missingTerms(input, directTerms, ranked)
  const entries = ranked.map((entry) => {
    const candidate: Candidate = {
      id: entry.capability.id,
      kind: entry.capability.kind,
      name: entry.capability.name,
      score: entry.score,
      reason: explanation(entry, direct, expanded),
      permission: entry.capability.permission.state,
      availability: entry.capability.availability,
      executable: entry.capability.executable,
      loadable: entry.capability.loadable,
    }
    return {
      candidate,
      cost: Math.ceil((candidate.name.length + candidate.reason.length + CANDIDATE_OVERHEAD) / CHARACTERS_PER_TOKEN),
    }
  })
  const candidates: Array<Candidate> = []
  let used =
    Math.ceil(HEADER_OVERHEAD / CHARACTERS_PER_TOKEN) +
    missing.reduce((total, entry) => total + Math.ceil((entry.term.length + MISSING_OVERHEAD) / CHARACTERS_PER_TOKEN), 0)
  for (const { candidate, cost } of entries) {
    if (candidates.length >= limit) break
    // The best match always fits: a budget too small for one line still leaves the model a lead.
    if (candidates.length > 0 && used + cost > budget) break
    candidates.push(candidate)
    used += cost
  }
  return {
    task,
    intent: [...direct, ...expanded].toSorted(compare),
    candidates,
    missing,
    budget,
  }
}

function searchable(capability: CapabilityCatalog.Info) {
  const name = capability.namespace === undefined ? capability.name : `${capability.namespace}.${capability.name}`
  return {
    path: name,
    pathWords: [
      ...new Set([
        ...tokenize(capability.name),
        ...tokenize(capability.namespace ?? ""),
        ...tokenize(capability.id),
      ]),
    ],
    description: capability.description,
    searchText: [
      name,
      capability.id,
      capability.description,
      capability.kind,
      capability.source.type,
      capability.source.identifier,
      capability.provenance.server ?? "",
      capability.provenance.path ?? "",
    ]
      .join("\n")
      .toLowerCase(),
  }
}

function bonus(capability: CapabilityCatalog.Info, usage: Input["usage"]) {
  return (
    (capability.ranking?.pinned === true ? PINNED_BONUS : 0) +
    Math.min(usage?.[capability.id] ?? 0, USAGE_CAP) * USAGE_BONUS
  )
}

function explanation(
  entry: { readonly capability: CapabilityCatalog.Info; readonly text: string },
  direct: ReadonlyArray<string>,
  expanded: ReadonlyArray<string>,
) {
  const matched = direct.filter((term) => entry.text.includes(term))
  const related = matched.length === 0 ? expanded.filter((term) => entry.text.includes(term)) : []
  const evidence =
    matched.length > 0
      ? `matches ${matched.slice(0, 3).join(", ")}`
      : related.length > 0
        ? `related to ${related.slice(0, 3).join(", ")}`
        : "matches the task vocabulary"
  const parts = [evidence]
  if (entry.capability.ranking?.pinned === true) parts.push("pinned")
  if (entry.capability.permission.state === "ask") parts.push("approval required")
  if (entry.capability.kind === "skill") parts.push("instructions load through the skill tool")
  else if (entry.capability.source.type === "mcp") parts.push(`served by ${entry.capability.source.identifier}`)
  return parts.join("; ")
}

function missingTerms(
  input: Input,
  directTerms: ReadonlyArray<ReadonlyArray<string>>,
  ranked: ReadonlyArray<{ readonly capability: CapabilityCatalog.Info; readonly text: string }>,
): Array<Missing> {
  const forms = new Set(directTerms.flat())
  const missing: Array<Missing> = []
  for (const vocabulary of VOCABULARY) {
    const term = vocabulary.triggers.find((trigger) => forms.has(trigger))
    if (term === undefined) continue
    if (ranked.some((entry) => entry.text.includes(term))) continue
    // Only a configured source that is not ready explains the gap; a ready one simply has no match.
    const source = input.sources.find(
      (candidate) =>
        candidate.state !== "ready" &&
        (candidate.identifier.toLowerCase().includes(term) || tokenize(candidate.identifier).includes(term)),
    )
    const alternative = ranked.find((entry) => vocabulary.related.some((word) => entry.text.includes(word)))?.capability
      .id
    missing.push({
      term,
      ...(source === undefined
        ? {}
        : { source: { type: source.type, identifier: source.identifier, state: source.state } }),
      ...(alternative === undefined ? {} : { alternative }),
    })
    if (missing.length === MAX_MISSING) break
  }
  return missing
}

const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

export const node = makeLocationNode({ service: Service, layer, deps: [] })
