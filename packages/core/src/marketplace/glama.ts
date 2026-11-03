export * as GlamaRegistry from "./glama.js"

import { SourceError, type Adapter } from "./types.js"

/**
 * Glama publishes a server directory as a website, not as a documented discovery API. Rather than
 * scrape an unsupported page, this source reports that it is unavailable so a search can continue
 * with the sources that do publish one.
 */
export function glamaAdapter(): Adapter {
  return {
    id: "glama",
    name: "Glama",
    capabilities: { search: false, list: false, detail: false, versions: false },
    search: async () => {
      throw new SourceError("UNSUPPORTED", "Glama does not publish a discovery API; configure a custom registry if it provides one.")
    },
  }
}
