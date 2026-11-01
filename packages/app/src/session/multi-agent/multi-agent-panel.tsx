import type { TaskRow } from "@openbots/client/promise"
import { Show, createMemo } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { MultiAgentCardView, type AgentEntry, type MultiAgentLabels } from "./multi-agent-card"
import type { MultiAgentModel } from "./model"

/**
 * The conversation's agents, rendered where the composer meets the transcript so everything the
 * user is waiting on stays in one place. A subagent's own conversation hides it: its siblings are
 * already listed in the header, and nesting the card would show the same agents twice.
 */
export function MultiAgentPanel(props: {
  model: MultiAgentModel
  /** Supplied where the router lives, so the panel itself needs no navigation context. */
  onOpenAgent: (sessionID: string) => void
}) {
  const language = useLanguage()

  const stateLabels: Record<TaskRow["state"], () => string> = {
    running: () => language.t("session.agents.state.running"),
    queued: () => language.t("session.agents.state.queued"),
    completed: () => language.t("session.agents.state.completed"),
    failed: () => language.t("session.agents.state.failed"),
    cancelled: () => language.t("session.agents.state.cancelled"),
    unknown: () => language.t("session.agents.state.unknown"),
  }

  const labels: MultiAgentLabels = {
    title: (count) => language.plural("session.agents.title", count),
    state: (state) => stateLabels[state](),
    get task() {
      return language.t("session.agents.task")
    },
    get status() {
      return language.t("session.agents.status")
    },
    get activity() {
      return language.t("session.agents.activity")
    },
    get error() {
      return language.t("session.agents.error")
    },
    get approval() {
      return language.t("session.agents.approval")
    },
    get expand() {
      return language.t("session.agents.expand")
    },
    get collapse() {
      return language.t("session.agents.collapse")
    },
    get open() {
      return language.t("session.agents.open")
    },
    stop: (agent) => language.t("session.agents.stop", { agent }),
    get stopAll() {
      return language.t("session.agents.stopAll")
    },
    get unknownAgent() {
      return language.t("ui.tool.agent.default")
    },
    elapsed: (value) => language.t("session.agents.elapsed", { duration: value }),
  }

  const entries = createMemo<readonly AgentEntry[]>(() =>
    props.model.agents().rows.map((row) => {
      const agent = props.model.agentOf(row)
      const approval = props.model.approvalOf(row)

      return {
        row,
        ...(agent === undefined ? {} : { agent }),
        ...(approval === undefined
          ? {}
          : {
              approval: {
                action: approval.action,
                ...(approval.resources[0] === undefined ? {} : { target: approval.resources[0] }),
              },
            }),
      }
    }),
  )

  const open = (sessionID: string) => {
    if (sessionID) props.onOpenAgent(sessionID)
  }

  return (
    <Show when={entries().length > 0}>
      <MultiAgentCardView
        summary={props.model.agents()}
        entries={entries()}
        now={props.model.now()}
        labels={labels}
        stopping={props.model.stopping()}
        stoppingAll={props.model.stoppingAll()}
        onOpen={open}
        onStop={(row) => void props.model.stop(row)}
        onStopAll={() => void props.model.stopAll()}
      />
    </Show>
  )
}
