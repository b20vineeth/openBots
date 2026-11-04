import type { PluginInfo } from "@openbots/client"

/**
 * Built-in registry entries are first-party internals that ship with the server, not extensions a
 * person installs. Classify them from their source metadata rather than their identifier so a
 * rename can never make one look external.
 */
export function externalPlugins(plugins: readonly PluginInfo[]) {
  return plugins.filter((plugin) => plugin.source.type !== "builtin")
}

export function pluginLabel(plugin: PluginInfo) {
  if (plugin.id) return plugin.id

  if (plugin.source.type === "package") return plugin.source.target

  if (plugin.source.type === "local") return plugin.source.path

  return plugin.source.type
}

export function pluginLabels(plugins: readonly PluginInfo[]) {
  return externalPlugins(plugins).map(pluginLabel)
}
