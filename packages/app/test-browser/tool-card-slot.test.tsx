import { expect, test } from "bun:test"
import { render } from "solid-js/web"
import type { SessionMessageAssistant } from "@openbots/client/promise"
import { DialogProvider } from "@openbots/ui/context/dialog"
import { DataProvider, ToolCardProvider, type ToolCardInput } from "@openbots/session-ui/context"
import { SessionAssistantContent } from "@openbots/session-ui/message"

const tool: SessionMessageAssistant["content"][number] = {
  type: "tool",
  id: "call_1",
  name: "shell",
  state: { status: "running", input: { command: "rm -rf ./test-data" }, metadata: {} },
  time: { created: 1, ran: 1 },
}

const message: SessionMessageAssistant = {
  id: "msg_1",
  type: "assistant",
  agent: "assistant",
  model: { id: "deepseek-chat", providerID: "deepseek" },
  content: [tool],
  time: { created: 1 },
}

function show(slot?: (input: ToolCardInput) => unknown) {
  const container = document.createElement("div")
  document.body.append(container)
  const content = (
    <DialogProvider>
      <DataProvider data={{ session: [], session_status: {}, session_diff: {} }} directory=".">
        <SessionAssistantContent message={message} content={tool} contentID="call_1" />
      </DataProvider>
    </DialogProvider>
  )
  const dispose = render(
    () => (slot ? <ToolCardProvider value={slot}>{content}</ToolCardProvider> : content),
    container,
  )

  return { container, dispose }
}

test("a host slot renders inside the tool card that asked for it", () => {
  const seen: ToolCardInput[] = []
  const { container, dispose } = show((card) => {
    seen.push(card)

    return <div data-testid="slot">{`${card.callID}:${card.tool}:${String(card.status)}`}</div>
  })

  expect(container.querySelector('[data-testid="slot"]')?.textContent).toBe("call_1:shell:running")
  expect(seen[0]?.input.command).toBe("rm -rf ./test-data")
  // The slot follows the tool card inside the same part wrapper rather than standing beside it.
  const wrapper = container.querySelector('[data-timeline-part-id="call_1"]')
  expect(wrapper?.querySelector('[data-testid="slot"]')).not.toBeNull()

  dispose()
  container.remove()
})

test("a tool call without a slot still renders its own card", () => {
  const { container, dispose } = show()

  expect(container.querySelector('[data-timeline-part-id="call_1"]')).not.toBeNull()
  expect(container.querySelector('[data-testid="slot"]')).toBeNull()

  dispose()
  container.remove()
})
