import type { TaskRow } from "@openbots/client/promise"
import type { AgentEntry } from "./multi-agent-card"

/** A fixed clock, so elapsed labels in stories and their assertions never depend on the wall clock. */
export const AGENT_TIME = 1_750_000_000_000

export const AGENT_SESSION = "ses_agent_demo"

/** One child agent row, as the server's task projection would report it. */
export function agentRow(input: {
  id: string
  title: string
  state: TaskRow["state"]
  startedAt?: number
  completedAt?: number
  activity?: string
  error?: string
  parent?: string
}): TaskRow {
  return {
    id: input.id,
    type: "subagent",
    title: input.title,
    projectID: "prj_demo",
    parentTaskID: input.parent ?? AGENT_SESSION,
    conversationID: input.id,
    state: input.state,
    ...(input.startedAt === undefined ? {} : { startedAt: input.startedAt }),
    ...(input.completedAt === undefined ? {} : { completedAt: input.completedAt }),
    ...(input.activity === undefined
      ? {}
      : { progress: { kind: input.state === "queued" ? ("queued" as const) : ("tool" as const), label: input.activity, at: input.startedAt ?? AGENT_TIME } }),
    ...(input.error === undefined ? {} : { error: { type: "tool", message: input.error, redacted: false } }),
    target: { kind: "session", sessionID: input.id },
    actions: { open: true, cancel: input.state === "running" },
  }
}

export function entry(row: TaskRow, extra: Omit<AgentEntry, "row"> = {}): AgentEntry {
  return { row, ...extra }
}

/** Two agents running, one queued behind them. */
export const runningAgents = (parent = AGENT_SESSION): readonly AgentEntry[] => [
  entry(agentRow({ parent, id: "ses_auth", title: "Investigate the authentication flow", state: "running", startedAt: AGENT_TIME, activity: "Reading packages/server/src/auth.ts" }), { agent: "build" }),
  entry(agentRow({ parent, id: "ses_ui", title: "Update the settings screen", state: "running", startedAt: AGENT_TIME + 4_000, activity: "Editing packages/app/src/settings/pages.ts" }), { agent: "explore" }),
  entry(agentRow({ parent, id: "ses_db", title: "Profile the session queries", state: "queued", activity: "Waiting for a free slot" }), { agent: "build" }),
]

/** A finished batch: one success, one failure, one stopped. */
export const settledAgents = (parent = AGENT_SESSION): readonly AgentEntry[] => [
  entry(agentRow({ parent, id: "ses_tests", title: "Review the unit tests", state: "completed", startedAt: AGENT_TIME, completedAt: AGENT_TIME + 64_000 }), { agent: "build" }),
  entry(agentRow({ parent, id: "ses_api", title: "Check the provider retry path", state: "failed", startedAt: AGENT_TIME + 2_000, completedAt: AGENT_TIME + 18_000, error: "The provider dropped the stream." }), { agent: "explore" }),
  entry(agentRow({ parent, id: "ses_docs", title: "Update the contributing guide", state: "cancelled", startedAt: AGENT_TIME + 6_000, completedAt: AGENT_TIME + 9_000 }), { agent: "build" }),
]

/** One agent held by an approval while another keeps working. */
export const approvalAgents = (parent = AGENT_SESSION): readonly AgentEntry[] => [
  entry(agentRow({ parent, id: "ses_auth", title: "Run the authentication suite", state: "running", startedAt: AGENT_TIME, activity: "Waiting on a permission prompt" }), {
    agent: "build",
    approval: { action: "Bash", target: "./scripts/test.sh auth" },
  }),
  entry(agentRow({ parent, id: "ses_ui", title: "Update the settings screen", state: "running", startedAt: AGENT_TIME + 1_000, activity: "Editing packages/app/src/settings/pages.ts" }), { agent: "explore" }),
]

/** More agents than fit comfortably, to prove the card stays bounded and scrollable. */
export const manyAgents = (parent = AGENT_SESSION): readonly AgentEntry[] =>
  Array.from({ length: 14 }, (_, index) =>
    entry(
      agentRow({
        parent,
        id: `ses_task_${index + 1}`,
        title: `Review module ${index + 1} of the server package`,
        state: index % 5 === 4 ? "completed" : "running",
        startedAt: AGENT_TIME + index * 1_000,
        ...(index % 5 === 4 ? { completedAt: AGENT_TIME + index * 1_000 + 12_000 } : {}),
        activity: index % 5 === 4 ? undefined : `Reading packages/server/src/module-${index + 1}.ts`,
      }),
      { agent: index % 2 === 0 ? "build" : "explore" },
    ),
  )
