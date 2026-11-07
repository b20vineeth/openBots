export * as CapabilityGuidance from "./capability-guidance.js"

import { Capability } from "@openbots/schema/capability"
import { Effect, Schema } from "effect"
import { Instructions } from "./instructions/index.js"

const key = Instructions.Key.make("core/capability-selection")

const permission = (candidate: Capability.Candidate) =>
  candidate.permission === "ask" ? "ask, approval required" : candidate.permission

const action = (candidate: Capability.Candidate) => {
  if (candidate.kind === "skill") return "load it with the skill tool before following its workflow"
  if (candidate.kind === "agent") return "delegate to it with the subagent tool"
  if (candidate.executable) return "call it through execute"
  return "not executable"
}

const line = (candidate: Capability.Candidate) =>
  `- ${candidate.kind} \`${candidate.name}\` (${permission(candidate)}) — ${candidate.reason}; ${action(candidate)}`

const missingLine = (entry: Capability.Missing) => {
  const alternative = entry.alternative === undefined ? "" : ` A closer capability is \`${entry.alternative}\`.`
  if (entry.source === undefined)
    return `No capability matched \`${entry.term}\`. If the request needs an external service, connect its MCP server or install a matching skill.${alternative}`
  return `\`${entry.source.identifier}\` is ${entry.source.state}, so capabilities for \`${entry.term}\` are unavailable. Reconnect it before relying on it.${alternative}`
}

export const render = (selection: Capability.Selection) =>
  [
    "<capability_selection>",
    "These capabilities look relevant to the current request. Relevance is not authorization: a skill loads through the skill tool and a tool runs through execute, each under its own permission rules.",
    ...selection.candidates.map(line),
    ...selection.missing.map(missingLine),
    "</capability_selection>",
  ].join("\n")

const update = (current: Capability.Selection) =>
  ["The capability selection has changed. This selection supersedes the previous one.", render(current)].join("\n\n")

/** The selection as an instruction source; an empty selection stays absent instead of claiming guidance. */
export const make = (selection?: Capability.Selection): Instructions.List => {
  const value =
    selection === undefined || (selection.candidates.length === 0 && selection.missing.length === 0)
      ? Instructions.removed
      : selection
  return Instructions.make({
    key,
    codec: Schema.toCodecJson(Capability.Selection),
    read: Effect.succeed(value),
    render: {
      initial: render,
      changed: (_previous, current) => update(current),
      removed: () =>
        "Capability selection guidance is no longer available. Do not assume previously suggested capabilities are relevant.",
    },
  })
}
