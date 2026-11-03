import { describe, expect, test } from "bun:test"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { createPluginMarketplace, installationStatus, installPlan } from "../src/plugin-marketplace/index.js"
import { gitAdapter, gitEntries } from "../src/plugin-marketplace/git.js"
import { npmAdapter, parseDetail } from "../src/plugin-marketplace/npm.js"
import type { FetchResult, Fetcher } from "../src/marketplace/types.js"

const searchPayload = {
  objects: [
    {
      package: {
        name: "alpha-plugin",
        version: "1.2.0",
        description: "Alpha tools",
        keywords: ["openbots-plugin"],
        links: { repository: "https://github.com/owner/alpha" },
        publisher: { username: "owner" },
      },
    },
    { package: { name: "beta-plugin", version: "0.1.0", description: "Beta tools" } },
  ],
  total: 2,
}

const manifest = {
  name: "alpha-plugin",
  "dist-tags": { latest: "1.2.0" },
  versions: {
    "1.2.0": {
      name: "alpha-plugin",
      version: "1.2.0",
      description: "Alpha tools",
      exports: { "./server": "./dist/server.js" },
      keywords: ["openbots-plugin"],
      dependencies: { zod: "3.25.0" },
      repository: { url: "https://github.com/owner/alpha" },
    },
  },
}

const preview: ExtensionRepository.Preview = {
  repository: {
    input: "https://github.com/owner/monorepo",
    webUrl: "https://github.com/owner/monorepo",
    cloneUrl: "https://github.com/owner/monorepo",
    host: "github.com",
    path: "owner/monorepo",
  },
  commit: "a".repeat(40),
  candidates: [
    {
      id: "plugin:packages/alpha",
      kind: "plugin",
      name: "alpha",
      description: "Alpha plugin",
      directory: "packages/alpha",
      compatibility: "compatible",
      entrypoint: "packages/alpha/dist/index.js",
      requirements: [{ kind: "dependency", name: "zod", required: false }],
      scripts: [],
      files: ["packages/alpha/package.json"],
      warnings: [],
    },
    {
      id: "plugin:packages/broken",
      kind: "plugin",
      name: "broken",
      directory: "packages/broken",
      compatibility: "unsupported",
      compatibilityDetail: "The plugin entry point is missing from the repository.",
      requirements: [],
      scripts: [],
      files: ["packages/broken/package.json"],
      warnings: [],
    },
    {
      id: "skill:skills/review",
      kind: "skill",
      name: "review",
      directory: "skills/review",
      compatibility: "compatible",
      requirements: [],
      scripts: [],
      files: ["skills/review/SKILL.md"],
      warnings: [],
    },
  ],
  warnings: [],
}

const fixed = (json: unknown) => {
  const calls: string[] = []
  const fetcher: Fetcher = async (input) => {
    calls.push(input.url)
    return { status: 200, json }
  }
  return { fetcher, calls }
}

const routed = (routes: Record<string, () => FetchResult>) => {
  const fetcher: Fetcher = async (input) => {
    const route = routes[new URL(input.url).host]
    return route ? route() : { status: 404 }
  }
  return fetcher
}

describe("npm plugin discovery", () => {
  test("normalizes search results and asks for plugin keywords by default", async () => {
    const { fetcher, calls } = fixed(searchPayload)
    const { entries, total } = await npmAdapter().search({ limit: 2 }, { fetcher })
    expect(total).toBe(2)
    expect(entries.map((entry) => entry.id)).toEqual(["npm:alpha-plugin", "npm:beta-plugin"])
    expect(entries[0]).toMatchObject({
      source: "npm",
      packageName: "alpha-plugin",
      publisher: "owner",
      compatibility: "needs-review",
      repository: "https://github.com/owner/alpha",
    })
    expect(calls[0]).toContain("keywords%3Aopenbots-plugin")
    expect(calls[0]).toContain("size=2")
  })

  test("sends the user's search text and offset", async () => {
    const { fetcher, calls } = fixed(searchPayload)
    await npmAdapter().search({ text: "alpha", from: 20, limit: 5 }, { fetcher })
    expect(calls[0]).toContain("text=alpha")
    expect(calls[0]).toContain("from=20")
  })

  test("validates a package's entry point statically", () => {
    expect(parseDetail("alpha-plugin", undefined, manifest)).toMatchObject({
      version: "1.2.0",
      entrypoint: "./dist/server.js",
      compatibility: "compatible",
      dependencies: ["zod"],
    })

    const missing = structuredClone(manifest)
    delete (missing.versions["1.2.0"] as { exports?: unknown }).exports
    expect(parseDetail("alpha-plugin", undefined, missing)?.compatibility).toBe("invalid")

    const notPlugin = structuredClone(manifest)
    notPlugin.versions["1.2.0"].keywords = ["cli"]
    expect(parseDetail("alpha-plugin", undefined, notPlugin)?.compatibility).toBe("unsupported")
  })

  test("reports a missing package as unsupported", async () => {
    const fetcher: Fetcher = async () => ({ status: 404 })
    const result = await createPluginMarketplace({ fetcher, adapters: [npmAdapter()] }).search({ text: "absent" })
    expect(result.failures).toEqual([
      { source: "npm", code: "UNSUPPORTED", message: "The npm registry does not publish this endpoint." },
    ])
  })
})

describe("Git plugin mapping", () => {
  test("maps only plugin candidates and keeps the repository pinned", () => {
    const entries = gitEntries(preview)
    expect(entries.map((entry) => entry.id)).toEqual(["git:packages/alpha:alpha", "git:packages/broken:broken"])
    expect(entries[0]).toMatchObject({
      source: "git",
      name: "alpha",
      version: "a".repeat(12),
      repository: "https://github.com/owner/monorepo",
      compatibility: "compatible",
      dependencies: ["zod"],
    })
    expect(entries[1]?.compatibility).toBe("unsupported")
    expect(entries[0]?.warnings.join(" ")).toContain("Pinned to commit aaaaaaa")
  })

  test("acts as an adapter over the inspected repository", async () => {
    const adapter = gitAdapter(preview)
    const { entries } = await adapter.search({ text: "alpha", limit: 10 }, { fetcher: fixed({}).fetcher })
    expect(entries.map((entry) => entry.name)).toEqual(["alpha"])
  })
})

describe("plugin marketplace search", () => {
  test("keeps results when one source fails", async () => {
    const result = await createPluginMarketplace({
      fetcher: routed({ "npm.test": () => ({ status: 503 }) }),
      adapters: [npmAdapter({ baseUrl: "https://npm.test" }), gitAdapter(preview)],
    }).search({})
    expect(result.entries.map((entry) => entry.name)).toEqual(["alpha", "broken"])
    expect(result.failures).toEqual([{ source: "npm", code: "UNAVAILABLE", message: "The npm registry is unavailable (503)." }])
    expect(result.partial).toBe(true)
  })

  test("filters by source, compatibility, text, and limit", async () => {
    const marketplace = createPluginMarketplace({
      fetcher: fixed(searchPayload).fetcher,
      adapters: [npmAdapter(), gitAdapter(preview)],
    })
    expect((await marketplace.search({ source: "git" })).entries).toHaveLength(2)
    expect((await marketplace.search({ compatibility: "compatible" })).entries.map((entry) => entry.name)).toEqual(["alpha"])
    expect((await marketplace.search({ text: "beta" })).entries.map((entry) => entry.id)).toEqual(["npm:beta-plugin"])
    expect((await marketplace.search({ limit: 1 })).entries).toHaveLength(1)
  })

  test("caches repeat searches and expires them", async () => {
    const { fetcher, calls } = fixed(searchPayload)
    let clock = 0
    const marketplace = createPluginMarketplace({
      fetcher,
      adapters: [npmAdapter()],
      now: () => clock,
      cacheTtlMs: 1_000,
    })
    await marketplace.search({ text: "alpha" })
    await marketplace.search({ text: "alpha" })
    expect(calls).toHaveLength(1)
    clock = 1_001
    await marketplace.search({ text: "alpha" })
    expect(calls).toHaveLength(2)
  })

  test("declares each source's capabilities", () => {
    const marketplace = createPluginMarketplace({ fetcher: fixed({}).fetcher, adapters: [npmAdapter(), gitAdapter(preview)] })
    expect(marketplace.sources()).toEqual([
      { id: "npm", name: "npm Registry", capabilities: { search: true, detail: true, versions: true }, enabled: true },
      { id: "git", name: "Git repository", capabilities: { search: true, detail: false, versions: false }, enabled: true },
    ])
  })
})

describe("installation gate", () => {
  test("blocks installation because plugins run in-process and approval is unavailable", async () => {
    const entries = gitEntries(preview)
    const plan = installPlan(entries[0]!)
    expect(plan.installable).toBe(false)
    expect(plan.approvalRequired).toBe(true)
    expect(plan.permissions).toContain("extension.execute")
    expect(plan.reason).toContain("approval route")
    expect(installationStatus().available).toBe(false)
  })
})
