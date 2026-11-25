export * as TokenBudget from "./token-budget.js"

/**
 * How much context one model request may carry, and which sections win when it cannot carry everything.
 *
 * This is the policy a request builder consults before sending. It is pure arithmetic over the caller's
 * own section list, so the same rules apply to a main agent, a sub-agent, a verification pass and a
 * retry, and the rules can be tested without a provider.
 *
 * Every number here is a target, not a limit, and every token count is an estimate: only the provider
 * reports measured usage. The two are never conflated — `estimate` says so in its name.
 */

export type Mode = "economy" | "balanced" | "deep"

/** Initial targets from OB-DEF-006. A model window lowers them; only an explicit reason raises them. */
export const targets: Readonly<Record<Mode, number>> = {
  economy: 8_000,
  balanced: 16_000,
  deep: 64_000,
}

/** Room kept free inside a budget for the reply, tool results and reasoning tokens. */
const reserveRatio = 0.25

/**
 * Characters per token.
 *
 * Code is denser than prose: punctuation, indentation and identifiers split into more tokens than
 * running text, so the same character count is worth roughly a third more tokens. Saying which kind a
 * section is keeps the estimate from being systematically wrong in one direction.
 */
const charsPerToken = { prose: 4, code: 3 } as const

export type Kind = keyof typeof charsPerToken

/** One block of context competing for room in a request. */
export type Section = {
  readonly id: string
  /** Lower number is more important. Ties keep declaration order, so a plan is reproducible. */
  readonly priority: number
  readonly text: string
  readonly kind?: Kind
  /** Security policy, authorization and the current request are never dropped. */
  readonly mandatory?: boolean
}

export type Plan = {
  /** Ids kept, in declaration order, so the caller's structure survives the ranking. */
  readonly kept: readonly string[]
  readonly dropped: readonly string[]
  /** Estimated tokens of the kept sections; an estimate, never measured usage. */
  readonly estimated: number
  /** Budget available once the reserve is taken out. */
  readonly usable: number
  /** True when mandatory sections alone exceed the budget, so the caller has to expand it. */
  readonly expanded: boolean
  /** Why the budget had to be exceeded, for the record the work package asks for. */
  readonly reason?: string
}

/** Estimated tokens for one block. Not measured usage, and never reported as such. */
export function estimate(text: string, kind: Kind = "prose"): number {
  return Math.ceil(text.length / charsPerToken[kind])
}

/** The budget a mode gets for a model, clamped by that model's own window. */
export function budgetFor(mode: Mode, window?: number): number {
  const target = targets[mode]
  if (window === undefined || window <= 0) return target

  return Math.min(target, Math.floor(window * (1 - reserveRatio)))
}

/**
 * Chooses the sections one request may carry.
 *
 * Mandatory sections are kept whatever they cost, because dropping a security or authorization
 * instruction to save tokens is the one trade this policy never makes. Optional sections are taken in
 * priority order until the usable budget is spent; the rest are dropped rather than truncated, so a
 * caller can retrieve a dropped section later when the task actually needs it.
 */
export function plan(input: { sections: readonly Section[]; budget: number }): Plan {
  const usable = Math.max(0, input.budget - Math.floor(input.budget * reserveRatio))
  const sized = input.sections.map((section, index) => ({
    section,
    index,
    tokens: estimate(section.text, section.kind ?? "prose"),
  }))
  const mandatoryTokens = sized
    .filter((entry) => entry.section.mandatory)
    .reduce((total, entry) => total + entry.tokens, 0)
  const kept = sized.filter((entry) => entry.section.mandatory)
  const dropped: typeof sized = []
  let remaining = usable - mandatoryTokens

  for (const entry of sized
    .filter((item) => !item.section.mandatory)
    .sort((left, right) => left.section.priority - right.section.priority || left.index - right.index)) {
    if (entry.tokens > remaining) {
      dropped.push(entry)
      continue
    }

    kept.push(entry)
    remaining -= entry.tokens
  }

  const ordered = [...kept].sort((left, right) => left.index - right.index)

  return {
    kept: ordered.map((entry) => entry.section.id),
    dropped: dropped.sort((left, right) => left.index - right.index).map((entry) => entry.section.id),
    estimated: ordered.reduce((total, entry) => total + entry.tokens, 0),
    usable,
    expanded: mandatoryTokens > usable,
    reason:
      mandatoryTokens > usable
        ? `mandatory sections need ${mandatoryTokens} tokens, above the usable ${usable}`
        : undefined,
  }
}
