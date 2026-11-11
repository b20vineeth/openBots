import type { PluginInfo } from "@openbots/client"
import type { IntegrationInfo } from "@openbots/client/promise"
import { pluginLabel } from "@/providers/catalog/plugin"

/**
 * Configuration names an integration asks the environment to provide. Only the declared names are
 * returned; connection records hold names and status, never the values behind them.
 */
export function environmentReferences(integration: IntegrationInfo) {
  return [
    ...new Set(
      integration.methods.flatMap((method) => (method.type === "env" ? method.names : [])),
    ),
  ]
}

export function summarizeIntegrations(integrations: readonly IntegrationInfo[]) {
  return {
    available: integrations.filter((integration) => integration.connections.length === 0),
    connected: integrations.filter((integration) => integration.connections.length > 0),
    environment: integrations.flatMap((integration) => {
      const names = environmentReferences(integration)

      return names.length > 0 ? [{ id: integration.id, name: integration.name, names }] : []
    }),
  }
}

export type PluginStatusFilter = "all" | "active" | "failed"

/**
 * Search matches what a person sees for a plugin, plus the package spec it was loaded from, so a
 * target such as `acme-plugin` finds an entry whose id differs from its source.
 */
export function filterPlugins(
  plugins: readonly PluginInfo[],
  input: { readonly query: string; readonly status: PluginStatusFilter },
) {
  const query = input.query.trim().toLowerCase()

  return plugins.filter((plugin) => {
    if (input.status !== "all" && plugin.state.status !== input.status) return false
    if (!query) return true
    const target = plugin.source.type === "package" ? plugin.source.target : ""
    return pluginLabel(plugin).toLowerCase().includes(query) || target.toLowerCase().includes(query)
  })
}
