import { createSignal } from "solid-js"
import { EmbeddedBrowser, type BrowserBridge } from "./embedded-browser"
import type { BrowserOwnership } from "../context/data"

function Card(props: { initial: BrowserOwnership }) {
  const [ownership, setOwnership] = createSignal<BrowserOwnership>(props.initial)
  const [expanded, setExpanded] = createSignal(false)

  // The desktop host answers a handoff; this one accepts it so the header states can be reviewed
  // without a native page. Nothing here leaves the story.
  const bridge: BrowserBridge = {
    transitionOwnership: (_sessionID, to) => {
      setOwnership(to)

      return true
    },
  }

  return (
    <div class="w-[720px] max-w-full">
      <EmbeddedBrowser
        url="https://en.wikipedia.org/wiki/Spring_Boot"
        sessionID="session_current_story"
        embedID="story-browser-card"
        bridge={bridge}
        ownership={ownership()}
        onOwnershipChange={setOwnership}
        expanded={expanded()}
        onExpandedChange={setExpanded}
        label="Browser action completed"
      />
    </div>
  )
}

export default {
  title: "OpenCode/Work/Embedded browser",
  id: "components-embedded-browser",
  component: EmbeddedBrowser,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The production browser card. Its header states the confirmed owner, and Take Control becomes User Control only once the backend accepts the handoff.",
      },
    },
  },
}

export const AIControl = {
  render: () => <Card initial="AI_CONTROL" />,
}

export const UserControl = {
  globals: { theme: "dark" },
  render: () => <Card initial="USER_CONTROL" />,
}
