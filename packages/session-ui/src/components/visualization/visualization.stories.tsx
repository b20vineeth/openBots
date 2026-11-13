import { createEffect, type JSX } from "solid-js"
import { Markdown } from "../markdown"
import { VisualizationPanel } from "./visualization"

export default {
  title: "OpenCode/Conversation/Visualization",
  id: "components-visualization",
  component: VisualizationPanel,
  parameters: {
    docs: {
      description: {
        component:
          "Mermaid diagrams and ECharts charts emitted by the diagram, chart and architecture skills, rendered inline in an assistant message with zoom, source view and SVG/PNG export.",
      },
    },
  },
}

function Theme(props: { scheme: "light" | "dark"; children: JSX.Element }) {
  createEffect(() => {
    document.documentElement.dataset.colorScheme = props.scheme
  })

  return <>{props.children}</>
}

function Frame(props: { children: JSX.Element }) {
  return (
    <div class="mx-auto max-w-[760px] rounded-lg border border-border-weak-base bg-background-base px-5 py-4">
      {props.children}
    </div>
  )
}

const flowchart = `Here is the diagram for user registration.

\`\`\`mermaid
%% title: Registration flow
flowchart TD
  A[Submit registration] --> B{Email valid?}
  B -->|no| C["Show field error"]
  C --> A
  B -->|yes| D[Send verification mail]
  D --> E[Account pending]
\`\`\`
`

const er = `\`\`\`mermaid
%% title: Users and orders
erDiagram
  USER ||--o{ ORDER : places
  ORDER ||--|{ ORDER_LINE : contains
  USER {
    uuid id PK
    string email
  }
\`\`\`
`

const architecture = `The runtime routes each request through the agent runtime.

\`\`\`mermaid
%% title: Orders platform
flowchart LR
  subgraph edge["Edge"]
    gw["API Gateway"]
  end
  subgraph services["Services"]
    orders["Orders service"]
    billing["Billing service"]
  end
  gw -->|HTTPS| orders
  orders -->|"order.created"| kafka[["Kafka"]]
  kafka --> billing
\`\`\`
`

const barChart = `Monthly spend from the supplied figures.

\`\`\`echarts
{
  "title": { "text": "Monthly spend" },
  "tooltip": { "trigger": "axis" },
  "xAxis": { "type": "category", "data": ["Jan", "Feb", "Mar", "Apr"] },
  "yAxis": { "type": "value", "name": "USD" },
  "series": [{ "type": "bar", "name": "Spend", "data": [420, 380, 510, 470] }]
}
\`\`\`
`

const lineChart = `\`\`\`echarts
{
  "title": { "text": "Response time, ms" },
  "tooltip": { "trigger": "axis" },
  "legend": {},
  "xAxis": { "type": "category", "data": ["Mon", "Tue", "Wed", "Thu", "Fri"] },
  "yAxis": { "type": "value", "name": "ms" },
  "series": [
    { "type": "line", "name": "p50", "smooth": true, "data": [120, 128, 119, 131, 126] },
    { "type": "line", "name": "p95", "data": [410, 452, 398, 470, 433] }
  ]
}
\`\`\`
`

const unsafe = `\`\`\`mermaid
%%{init: {'securityLevel': 'loose'}}%%
flowchart LR
  A --> B
\`\`\`

\`\`\`echarts
{
  "series": [{ "type": "bar", "data": [1], "formatter": "alert(1)" }]
}
\`\`\`
`

export const Diagram = {
  render: () => (
    <Theme scheme="light">
      <Frame>
        <Markdown text={flowchart} />
      </Frame>
    </Theme>
  ),
}

export const EntityRelationship = {
  render: () => (
    <Frame>
      <Markdown text={er} />
    </Frame>
  ),
}

export const Architecture = {
  render: () => (
    <Frame>
      <Markdown text={architecture} />
    </Frame>
  ),
}

export const BarChart = {
  render: () => (
    <Theme scheme="light">
      <Frame>
        <Markdown text={barChart} />
      </Frame>
    </Theme>
  ),
}

export const LineChart = {
  render: () => (
    <Theme scheme="dark">
      <Frame>
        <Markdown text={lineChart} />
      </Frame>
    </Theme>
  ),
}

export const InvalidSource = {
  render: () => (
    <Frame>
      <Markdown text={unsafe} />
    </Frame>
  ),
}
