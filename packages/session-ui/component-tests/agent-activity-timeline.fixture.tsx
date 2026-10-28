import { render } from "solid-js/web"
import { AgentActivityTimeline } from "../src/timeline/agent-activity-timeline"
import type { ActivityGroup } from "../src/timeline/activity-event"

export function mountAgentActivityTimeline() {
  const host = document.createElement("div")
  host.dataset.testid = "agent-activity-timeline-fixture"
  document.body.appendChild(host)

  const group: ActivityGroup = {
    id: "group_fixture",
    assistantMessageID: "msg_fix",
    turnIndex: 1,
    status: "completed",
    startedAt: 1000,
    completedAt: 2500,
    isExpandedDefault: true,
    summary: {
      filesEdited: 1,
      filesRead: 0,
      commandsRun: 1,
      totalDurationMs: 1500,
      text: "1 file edited, 1 command run",
    },
    items: [
      {
        id: "call_1",
        messageID: "msg_fix",
        kind: "file_edit",
        name: "edit",
        title: "Edit src/index.ts",
        status: "completed",
        startedAt: 1000,
        completedAt: 1500,
        durationMs: 500,
        details: {
          type: "diff",
          file: "src/index.ts",
          patch: "@@ -1 +1 @@\n-old\n+new",
        },
      },
      {
        id: "call_2",
        messageID: "msg_fix",
        kind: "command",
        name: "shell",
        title: "Run bun test",
        status: "completed",
        startedAt: 1500,
        completedAt: 2500,
        durationMs: 1000,
        details: {
          type: "command",
          command: "bun test",
          outputTail: "Pass",
          exitCode: 0,
        },
      },
    ],
  }

  render(() => <AgentActivityTimeline group={group} defaultExpanded={true} />, host)
}
