export * as PluginMarketplaceTypes from "./types.js"

import type { PluginMarketplace } from "@openbots/schema/plugin-marketplace"
import type { Fetcher } from "../marketplace/types.js"

export type PluginSearchInput = {
  readonly text?: string
  readonly limit?: number
  readonly from?: number
}

export type PluginAdapterResult = {
  readonly entries: PluginMarketplace.Entry[]
  readonly total?: number
}

/**
 * A plugin source only lists and describes packages. Installation is blocked separately, and no
 * adapter imports, evaluates, or installs anything it finds.
 */
export type PluginAdapter = {
  readonly id: PluginMarketplace.Source
  readonly name: string
  readonly capabilities: PluginMarketplace.Capabilities
  readonly search: (
    input: PluginSearchInput,
    options: { readonly fetcher: Fetcher; readonly signal?: AbortSignal },
  ) => Promise<PluginAdapterResult>
  readonly detail?: (
    input: { readonly id: string; readonly version?: string },
    options: { readonly fetcher: Fetcher; readonly signal?: AbortSignal },
  ) => Promise<PluginMarketplace.Entry | undefined>
}
