import type { IntegrationInfo } from "@openbots/client/promise"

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
