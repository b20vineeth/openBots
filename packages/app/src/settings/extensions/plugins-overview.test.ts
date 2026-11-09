import { expect, test } from "bun:test"
import type { IntegrationInfo } from "@openbots/client/promise"
import { environmentReferences, summarizeIntegrations } from "./plugins-overview"

const integration = (input: {
  id: string
  name: string
  methods?: IntegrationInfo["methods"]
  connections?: IntegrationInfo["connections"]
}): IntegrationInfo => ({
  id: input.id,
  name: input.name,
  methods: input.methods ?? [],
  connections: input.connections ?? [],
})

test("environment references expose declared names once and never connection values", () => {
  const jira = integration({
    id: "jira",
    name: "Jira",
    methods: [
      { type: "env", names: ["JIRA_URL", "JIRA_USERNAME", "JIRA_PASSWORD", "JIRA_URL"] },
      { type: "env", names: ["JIRA_TOKEN"] },
    ],
    connections: [{ type: "env", name: "JIRA_URL" }],
  })

  expect(environmentReferences(jira)).toEqual(["JIRA_URL", "JIRA_USERNAME", "JIRA_PASSWORD", "JIRA_TOKEN"])
  expect(environmentReferences(integration({ id: "github", name: "GitHub" }))).toEqual([])
})

test("integration summaries separate available and connected services and keep configuration names", () => {
  const summary = summarizeIntegrations([
    integration({
      id: "github",
      name: "GitHub",
      methods: [{ type: "env", names: ["GITHUB_TOKEN"] }],
      connections: [{ type: "env", name: "GITHUB_TOKEN", status: { status: "needs_auth", message: "Token expired" } }],
    }),
    integration({
      id: "jira",
      name: "Jira",
      methods: [{ type: "env", names: ["JIRA_URL", "JIRA_PASSWORD"] }],
    }),
  ])

  expect(summary.connected.map((item) => item.id)).toEqual(["github"])
  expect(summary.available.map((item) => item.id)).toEqual(["jira"])
  expect(summary.environment).toEqual([
    { id: "github", name: "GitHub", names: ["GITHUB_TOKEN"] },
    { id: "jira", name: "Jira", names: ["JIRA_URL", "JIRA_PASSWORD"] },
  ])
})
