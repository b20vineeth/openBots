export * as PluginGit from "./git.js"

import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import type { PluginMarketplace } from "@openbots/schema/plugin-marketplace"
import type { PluginAdapter } from "./types.js"

/**
 * A Git repository is inspected by the shared extension pipeline (WP-MSP-04C); this adapter only
 * maps its plugin candidates into marketplace entries. Nothing is cloned or executed here.
 */
export function gitEntries(preview: ExtensionRepository.Preview): PluginMarketplace.Entry[] {
  return preview.candidates
    .filter((candidate) => candidate.kind === "plugin")
    .map((candidate) => ({
      id: `git:${candidate.directory}:${candidate.name}`,
      sourceId: `${preview.repository.webUrl}@${preview.commit}:${candidate.directory}`,
      source: "git",
      sourceName: "Git repository",
      name: candidate.name,
      ...(candidate.description ? { description: candidate.description } : {}),
      repository: preview.repository.webUrl,
      version: preview.commit.slice(0, 12),
      ...(candidate.entrypoint ? { entrypoint: candidate.entrypoint } : {}),
      compatibility:
        candidate.compatibility === "compatible"
          ? "compatible"
          : candidate.compatibility === "unsupported"
            ? "unsupported"
            : "limitations",
      ...(candidate.compatibilityDetail ? { compatibilityDetail: candidate.compatibilityDetail } : {}),
      dependencies: candidate.requirements.filter((item) => item.kind === "dependency").map((item) => item.name),
      alsoAvailableFrom: [],
      warnings: [...candidate.warnings, `Pinned to commit ${preview.commit.slice(0, 7)}.`],
    }))
}

/** A static adapter over one already-inspected repository; it never acquires anything itself. */
export function gitAdapter(preview: ExtensionRepository.Preview): PluginAdapter {
  const entries = gitEntries(preview)
  return {
    id: "git",
    name: "Git repository",
    capabilities: { search: true, detail: false, versions: false },
    search: async (input) => {
      const text = input.text?.toLowerCase()
      const matched = text ? entries.filter((entry) => `${entry.name} ${entry.description ?? ""}`.toLowerCase().includes(text)) : entries
      return { entries: matched.slice(input.from ?? 0, (input.from ?? 0) + (input.limit ?? 50)), total: matched.length }
    },
  }
}
