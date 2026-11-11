import { expect, test } from "bun:test"
import type { PluginInfo } from "@openbots/client"
import type { IntegrationInfo } from "@openbots/client/promise"
import { environmentReferences, filterPlugins, summarizeIntegrations } from "./plugins-overview"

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

const plugin = (
  input: Omit<PluginInfo, "features" | "state"> & Partial<Pick<PluginInfo, "features" | "state">>,
): PluginInfo => ({
  ...input,
  features: input.features ?? {},
  state: input.state ?? { status: "active" },
})

const active = plugin({ id: "acme", source: { type: "package", target: "acme-plugin", version: "1.2.0" } })
const failed = plugin({
  source: { type: "package", target: "@acme/broken" },
  state: { status: "failed", error: "Failed to load" },
})
const local = plugin({ id: "local-tool", source: { type: "local", path: "/plugins/local-tool" } })
const all = [active, failed, local]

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

test("plugin filters return every plugin for an empty query", () => {
  expect(filterPlugins(all, { query: "", status: "all" })).toEqual(all)
  expect(filterPlugins([], { query: "acme", status: "all" })).toEqual([])
})

test("plugin filters match the identifier and the package target", () => {
  expect(filterPlugins(all, { query: "ACME", status: "all" }).map((entry) => entry.id ?? entry.source)).toEqual([
    "acme",
    failed.source,
  ])
  expect(filterPlugins(all, { query: "local-tool", status: "all" })).toEqual([local])
  expect(filterPlugins(all, { query: "missing", status: "all" })).toEqual([])
})

test("plugin filters narrow by load status", () => {
  expect(filterPlugins(all, { query: "", status: "active" })).toEqual([active, local])
  expect(filterPlugins(all, { query: "", status: "failed" })).toEqual([failed])
  expect(filterPlugins(all, { query: "acme", status: "failed" })).toEqual([failed])
})
