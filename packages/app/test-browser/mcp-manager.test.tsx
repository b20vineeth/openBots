import { afterEach, describe, expect, mock, test } from "bun:test"
import { render } from "solid-js/web"

const documents = [
  {
    type: "document",
    path: "/repo/openbots.jsonc",
    info: {
      mcp: {
        servers: {
          files: { type: "local", command: ["npx", "-y", "server-filesystem"] },
          remote: { type: "remote", url: "https://example.com/mcp" },
        },
      },
    },
  },
]

const running = [
  { name: "files", status: { status: "connected" } },
  { name: "remote", status: { status: "failed", error: "spawn npx ENOENT" } },
]

let configDocuments: readonly unknown[] = documents

let statuses: readonly unknown[] = running

const sdk = {
  scope: "test",
  connection: { status: () => "connected" },
  event: { on: () => () => {} },
  api: {
    config: { get: async () => configDocuments },
    mcp: {
      tools: async () => ({ data: [{ server: "files", tools: [{ name: "read_file", parameters: [] }] }] }),
      save: async () => undefined,
      delete: async () => undefined,
    },
  },
}

const data = {
  location: {
    default: () => ({ directory: "/repo" }),
    mcp: {
      server: {
        list: () => statuses,
        invalidate: () => {},
        sync: async () => {},
      },
      resource: { invalidate: () => {} },
    },
  },
}

mock.module("@/runtime/i18n/language", () => ({ useLanguage: () => ({ t: (key: string) => key }) }))

mock.module("@/runtime/server/client", () => ({ useServerSDK: () => sdk }))

mock.module("@/runtime/server/current", () => ({ useData: () => data }))

mock.module("@/providers/connect/mcp", () => ({
  useMcpToggle: () => ({ isPending: false, mutateAsync: async () => {} }),
}))

mock.module("@/shell/loading/page-loader", () => ({ GlobalPageLoader: () => <span data-testid="loader" /> }))

mock.module("@tanstack/solid-query", () => ({
  useQuery: () => ({
    get data() {
      return configDocuments
    },
    isPending: false,
    isError: false,
    refetch: async () => {},
  }),
}))

const { McpServersManager } = await import("@/settings/extensions/mcp-manager")

const hosts: HTMLDivElement[] = []

function mount() {
  const host = document.createElement("div")
  document.body.append(host)
  hosts.push(host)
  const dispose = render(() => McpServersManager({ defaultScope: "global", directory: () => "/repo" }), host)

  return { host, dispose }
}

afterEach(() => {
  configDocuments = documents
  statuses = running

  for (const host of hosts.splice(0)) host.remove()
})

describe("MCP servers screen", () => {
  test("lists configured servers with transport, scope, status, and tools", () => {
    const { host, dispose } = mount()

    // The screen heading belongs to the settings page; the manager owns only the inventory below it.
    expect(host.textContent).toContain("settings.mcp.action.add")
    expect(host.textContent).toContain("files")
    expect(host.textContent).toContain("npx -y server-filesystem")
    expect(host.textContent).toContain("settings.mcp.transport.local")
    expect(host.textContent).toContain("settings.mcp.transport.remote")
    expect(host.textContent).toContain("settings.mcp.status.connected")
    expect(host.textContent).toContain("settings.mcp.status.failed")
    expect(host.textContent).toContain("settings.mcp.scope.project")
    // A connected server offers Disconnect and its discovered tools; a failed one offers Connect.
    expect(host.textContent).toContain("settings.mcp.action.disconnect")
    expect(host.textContent).toContain("settings.mcp.action.connect")
    expect(host.textContent).toContain("settings.mcp.action.tools")
    expect(host.textContent).toContain("settings.mcp.action.edit")
    dispose()
  })

  test("shows the empty state when nothing is configured", () => {
    configDocuments = []
    statuses = []
    const { host, dispose } = mount()

    expect(host.textContent).toContain("settings.mcp.empty")
    expect(host.textContent).toContain("settings.mcp.emptyDescription")
    expect(host.textContent).toContain("settings.mcp.action.add")
    dispose()
  })

  test("surfaces a failed connection error next to the server", () => {
    const { host, dispose } = mount()

    expect(host.textContent).toContain("spawn npx ENOENT")
    dispose()
  })
})
