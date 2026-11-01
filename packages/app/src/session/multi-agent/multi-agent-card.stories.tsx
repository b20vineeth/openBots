import { For, createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import { projectAgents } from "./agents"
import { AGENT_SESSION, AGENT_TIME, approvalAgents, manyAgents, runningAgents, settledAgents } from "./fixtures"
import { MultiAgentCardView, type AgentEntry, type MultiAgentLabels } from "./multi-agent-card"

const labels: MultiAgentLabels = {
  title: (count) => `${count} ${count === 1 ? "agent" : "agents"}`,
  state: (state) =>
    ({
      running: "Running",
      queued: "Queued",
      completed: "Completed",
      failed: "Failed",
      cancelled: "Stopped",
      unknown: "Recovering",
    })[state],
  task: "Task",
  status: "Status",
  activity: "Activity",
  error: "Error",
  approval: "Waiting for approval",
  expand: "Show agent details",
  collapse: "Hide agent details",
  open: "Open agent",
  stop: (agent) => `Stop ${agent}`,
  stopAll: "Stop all agents",
  unknownAgent: "Agent",
  elapsed: (value) => `Elapsed ${value}`,
}

const Card = (props: {
  entries: readonly AgentEntry[]
  now?: number
  expanded?: boolean
  width?: string
  onOpen?: (sessionID: string) => void
  onStop?: (agent: string) => void
  onStopAll?: () => void
}) => {
  const summary = createMemo(() =>
    projectAgents({ rows: props.entries.map((item) => item.row), parentSessionID: AGENT_SESSION }),
  )

  return (
    <div class="bg-v2-background-bg-base p-4">
      <div style={{ width: props.width ?? "720px" }} class="max-w-full">
        <MultiAgentCardView
          summary={summary()}
          entries={props.entries}
          now={props.now ?? AGENT_TIME + 42_000}
          labels={labels}
          defaultExpanded={props.expanded}
          onOpen={props.onOpen}
          onStop={(row) => props.onStop?.(row.title)}
          onStopAll={props.onStopAll}
        />
      </div>
    </div>
  )
}

/** The card records what the user asked for, so a story never talks to a server. */
const Interactive = () => {
  const [log, setLog] = createStore<{ lines: string[] }>({ lines: [] })

  return (
    <div class="bg-v2-background-bg-base p-4">
      <div style={{ width: "720px" }} class="max-w-full">
        <Card
          entries={runningAgents()}
          expanded
          onStop={(title) => setLog("lines", (lines) => [...lines, `stop ${title}`])}
          onStopAll={() => setLog("lines", (lines) => [...lines, "stop all"])}
          onOpen={(sessionID) => setLog("lines", (lines) => [...lines, `open ${sessionID}`])}
        />
      </div>
      <output data-slot="story-log" class="mt-3 block text-[12px] text-v2-text-text-muted">
        <For each={log.lines}>{(line) => <div>{line}</div>}</For>
      </output>
    </div>
  )
}

export default {
  title: "OpenCode/Session/Multi-agent execution",
  id: "session-multi-agent",
  parameters: {
    docs: {
      description: {
        component:
          "The conversation's child agents in one compact card above the composer: progress, the queue, each agent's activity, and the stop controls the task projection permits.",
      },
    },
  },
}

export const Running = { render: () => <Card entries={runningAgents()} /> }

export const Expanded = { render: () => <Card entries={runningAgents()} expanded /> }

export const Approval = { render: () => <Card entries={approvalAgents()} expanded /> }

export const Finished = { render: () => <Card entries={settledAgents()} expanded /> }

export const Many = { render: () => <Card entries={manyAgents()} expanded /> }

export const Narrow = { render: () => <Card entries={runningAgents()} expanded width="360px" /> }

export const Controls = { render: () => <Interactive /> }
