export * as AgentSelection from "./agent-selection.js"

import type { Agent } from "@openbots/schema/agent"
import { BuiltinAgent } from "./builtin-agent.js"

/** The routing-relevant fields of a registered agent, so a planner candidate can be ranked too. */
export type Selectable = Pick<Agent.Info, "id" | "mode" | "hidden"> &
  Partial<Pick<Agent.Info, "description" | "capabilities" | "tools" | "skills">>

/**
 * Picks the specialist whose declared capabilities best match a request. It ranks the registered
 * agents, so disabled agents are absent from the input and permissions are still enforced by the
 * caller. An explicit agent choice never reaches this function.
 */
export function select<A extends Selectable>(input: {
  readonly text: string
  readonly agents: ReadonlyArray<A>
  readonly exclude?: string
}) {
  const words = new Set(tokenize(input.text))
  if (words.size === 0) return undefined
  const keywords = new Map(BuiltinAgent.definitions.map((definition) => [definition.id, definition.keywords]))
  const ranked: Array<{ readonly agent: A; readonly score: number }> = input.agents
    .filter((agent) => agent.mode !== "primary" && !agent.hidden && String(agent.id) !== input.exclude)
    .flatMap((agent) => {
      const score = rank({ text: input.text, words, agent, extra: keywords.get(String(agent.id)) ?? [] })
      return score > 0 ? [{ agent, score }] : []
    })
    .toSorted((a, b) => b.score - a.score || String(a.agent.id).localeCompare(String(b.agent.id)))
  return ranked.at(0)
}

/** One agent's match score for a request, exported so planning uses the same ranking as delegation. */
export function score(input: { readonly text: string; readonly agent: Selectable }) {
  return rank({
    text: input.text,
    words: new Set(tokenize(input.text)),
    agent: input.agent,
    extra: BuiltinAgent.get(String(input.agent.id))?.keywords ?? [],
  })
}

function rank(input: {
  readonly text: string
  readonly words: ReadonlySet<string>
  readonly agent: Selectable
  readonly extra: ReadonlyArray<string>
}) {
  const { agent, extra, text, words } = input
  const lower = text.toLowerCase()
  const phrases = [...(agent.capabilities ?? []), ...(agent.tools ?? []), ...(agent.skills ?? []), ...extra]
  const matches = phrases.filter((phrase) => {
    const tokens = tokenize(phrase)
    return tokens.length > 0 && tokens.every((token) => words.has(token))
  })
  const id = String(agent.id)
  const named = lower.includes(id) || words.has(id) || id.split("-").every((part) => words.has(part) && part.length > 3)
  const description = tokenize(agent.description ?? "").filter((token) => words.has(token))
  // A whole capability phrase is stronger evidence than an incidental description word.
  return matches.length * 3 + (named ? 4 : 0) + Math.min(description.length, 3)
}

function tokenize(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length > 2)
    .map(stem)
}

function stem(token: string) {
  if (token.endsWith("ies")) return token.slice(0, -3) + "y"
  if (token.endsWith("ses")) return token.slice(0, -2)
  return token.endsWith("s") ? token.slice(0, -1) : token
}
