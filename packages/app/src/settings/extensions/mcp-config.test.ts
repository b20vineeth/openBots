import { describe, expect, test } from "bun:test"
import type { ConfigEntry } from "@openbots/client/promise"
import {
  buildMcpServerConfig,
  buildTimeout,
  configuredMcpServers,
  describeCommand,
  isMcpServerName,
  isSupportedUrl,
  parseArguments,
  resolveSecretRows,
  secretRows,
  transportLabel,
  validateMcpDraft,
} from "./mcp-config"

type WireServerConfig = NonNullable<
  NonNullable<Extract<ConfigEntry, { type: "document" }>["info"]["mcp"]>["servers"]
>[string]

// Fixtures take the wire shape of a server definition; the extra properties are the ones the UI must preserve.
const local = (command: string[], extra?: Record<string, unknown>) =>
  ({ type: "local", command, ...extra }) as WireServerConfig

const remote = (url: string, extra?: Record<string, unknown>) =>
  ({ type: "remote", url, ...extra }) as WireServerConfig

const document = (path: string, servers: Record<string, WireServerConfig>): ConfigEntry => ({
  type: "document",
  path,
  info: { mcp: { servers } },
})

describe("configured MCP servers", () => {
  test("a later document overrides an earlier definition of the same name", () => {
    const servers = configuredMcpServers(
      [
        document("/home/user/.config/openbots/openbots.jsonc", { files: local(["npx"]) }),
        document("/repo/openbots.jsonc", { files: local(["uvx"]) }),
      ],
      "/repo",
    )

    expect(servers).toHaveLength(1)
    expect(servers[0]).toMatchObject({ name: "files", scope: "project" })
    expect(describeCommand(servers[0]!.config)).toBe("uvx")
  })

  test("scope follows the document that supplies the definition", () => {
    const servers = configuredMcpServers(
      [
        document("/home/user/.config/openbots/openbots.jsonc", { global: local(["a"]) }),
        document("/repo/openbots.jsonc", { project: remote("https://example.com/mcp") }),
      ],
      "/repo",
    )

    expect(servers.map((server) => [server.name, server.scope])).toEqual([
      ["global", "global"],
      ["project", "project"],
    ])
  })

  test("server names are sorted and non-document entries are ignored", () => {
    const servers = configuredMcpServers(
      [
        { type: "directory", path: "/repo/.openbots" },
        document("/repo/openbots.jsonc", { zed: local(["z"]), alpha: local(["a"]) }),
      ],
      "/repo",
    )

    expect(servers.map((server) => server.name)).toEqual(["alpha", "zed"])
  })

  test("windows separators and case do not decide the scope", () => {
    const servers = configuredMcpServers(
      [document("C:\\Repo\\openbots.jsonc", { files: local(["npx"]) })],
      "c:/repo",
    )

    expect(servers[0]!.scope).toBe("project")
  })

  test("an unknown location keeps every definition global", () => {
    const servers = configuredMcpServers([document("/repo/openbots.jsonc", { files: local(["npx"]) })], undefined)

    expect(servers[0]!.scope).toBe("global")
  })
})

describe("MCP argument parsing", () => {
  test("splits on whitespace", () => {
    expect(parseArguments("-y @modelcontextprotocol/server-filesystem")).toEqual([
      "-y",
      "@modelcontextprotocol/server-filesystem",
    ])
  })

  test("keeps quoted groups together", () => {
    expect(parseArguments(`--dir "C:\\Program Files\\repo" --flag`)).toEqual([
      "--dir",
      "C:\\Program Files\\repo",
      "--flag",
    ])
    expect(parseArguments("--name 'my server'")).toEqual(["--name", "my server"])
  })

  test("keeps empty quoted arguments", () => {
    expect(parseArguments(`--empty ""`)).toEqual(["--empty", ""])
  })

  test("treats shell metacharacters as literal argument text", () => {
    expect(parseArguments("; rm -rf /")).toEqual([";", "rm", "-rf", "/"])
    expect(parseArguments("$(whoami)")).toEqual(["$(whoami)"])
    expect(parseArguments("`id`")).toEqual(["`id`"])
  })

  test("an empty argument string has no arguments", () => {
    expect(parseArguments("   ")).toEqual([])
  })
})

describe("MCP secrets", () => {
  test("rows start masked with only their names visible", () => {
    expect(secretRows({ TOKEN: "secret", HOST: "example.com" })).toEqual([
      { key: "TOKEN", value: "" },
      { key: "HOST", value: "" },
    ])
  })

  test("an untouched row keeps the stored value and a typed value replaces it", () => {
    expect(
      resolveSecretRows(
        [
          { key: "TOKEN", value: "" },
          { key: "HOST", value: "new.example.com" },
        ],
        { TOKEN: "secret", HOST: "old.example.com" },
      ),
    ).toEqual({ TOKEN: "secret", HOST: "new.example.com" })
  })

  test("removed rows and blank names are dropped", () => {
    expect(
      resolveSecretRows([{ key: " ", value: "x" }], { TOKEN: "secret", OTHER: "value" }),
    ).toEqual({})
  })
})

describe("MCP server configuration", () => {
  test("a local server combines the command with its parsed arguments", () => {
    const config = buildMcpServerConfig({
      transport: "local",
      command: "npx",
      arguments: '-y "server with space"',
      directory: "",
      url: "",
      timeout: "",
      environment: {},
      headers: {},
    })

    expect(config).toMatchObject({ type: "local", command: ["npx", "-y", "server with space"] })
  })

  test("editing keeps properties the form does not expose", () => {
    const config = buildMcpServerConfig({
      transport: "local",
      command: "uvx",
      arguments: "server",
      directory: "",
      url: "",
      timeout: "",
      environment: {},
      headers: {},
      original: local(["npx"], {
        disabled: false,
        codemode: false,
        protocol: "2026-07-28",
        timeout: { catalog: 5000 },
      }),
    })

    expect(config).toMatchObject({
      command: ["uvx", "server"],
      codemode: false,
      protocol: "2026-07-28",
      timeout: { catalog: 5000 },
    })
  })

  test("editing a remote server keeps its OAuth settings and headers", () => {
    const config = buildMcpServerConfig({
      transport: "remote",
      command: "",
      arguments: "",
      directory: "",
      url: "https://example.com/mcp",
      timeout: "",
      environment: {},
      headers: { Authorization: "Bearer stored" },
      original: remote("https://old.example.com/mcp", { oauth: { client_id: "client" } }),
    })

    expect(config).toMatchObject({
      type: "remote",
      url: "https://example.com/mcp",
      oauth: { client_id: "client" },
      headers: { Authorization: "Bearer stored" },
    })
  })

  test("switching transport drops properties that belong to the other transport", () => {
    const config = buildMcpServerConfig({
      transport: "local",
      command: "npx",
      arguments: "",
      directory: "",
      url: "",
      timeout: "",
      environment: {},
      headers: { Authorization: "Bearer stored" },
      original: remote("https://example.com/mcp", { oauth: { client_id: "client" } }),
    })

    expect(config).toMatchObject({ type: "local", command: ["npx"] })
    expect("oauth" in config).toBe(false)
    expect("url" in config).toBe(false)
  })

  test("blank optional fields stay absent instead of being written as empty values", () => {
    const config = buildMcpServerConfig({
      transport: "local",
      command: "npx",
      arguments: "",
      directory: "  ",
      url: "",
      timeout: "",
      environment: {},
      headers: {},
    })

    expect("cwd" in config).toBe(false)
    expect("environment" in config).toBe(false)
    expect("timeout" in config).toBe(false)
  })

  test("a startup timeout overrides only the startup value", () => {
    expect(buildTimeout({ catalog: 1000, startup: 500 }, "9000")).toEqual({ catalog: 1000, startup: 9000 })
    expect(buildTimeout({ catalog: 1000, startup: 500 }, "")).toEqual({ catalog: 1000, startup: 500 })
    expect(buildTimeout(undefined, "")).toBeUndefined()
  })
})

describe("MCP form validation", () => {
  const valid = {
    name: "filesystem",
    scope: "global" as const,
    directory: "/repo" as string | undefined,
    transport: "local" as const,
    command: "npx",
    url: "",
    timeout: "",
    taken: [] as string[],
  }

  test("accepts a complete local server", () => {
    expect(validateMcpDraft(valid)).toEqual({})
  })

  test("requires a name", () => {
    expect(validateMcpDraft({ ...valid, name: "  " })).toEqual({ name: "settings.mcp.error.nameRequired" })
  })

  test("rejects names that are not safe configuration keys", () => {
    expect(validateMcpDraft({ ...valid, name: "my server" })).toEqual({ name: "settings.mcp.error.nameInvalid" })
    expect(validateMcpDraft({ ...valid, name: "server.one" })).toEqual({ name: "settings.mcp.error.nameInvalid" })
    expect(isMcpServerName("filesystem_2")).toBe(true)
  })

  test("rejects a duplicate name in the same scope", () => {
    expect(validateMcpDraft({ ...valid, taken: ["filesystem"] })).toEqual({ name: "settings.mcp.error.nameTaken" })
  })

  test("requires a command for a local server", () => {
    expect(validateMcpDraft({ ...valid, command: "" })).toEqual({ command: "settings.mcp.error.commandRequired" })
  })

  test("requires an http or https remote URL", () => {
    const remoteDraft = { ...valid, transport: "remote" as const, command: "", url: "" }

    expect(validateMcpDraft(remoteDraft)).toEqual({ url: "settings.mcp.error.urlRequired" })
    expect(validateMcpDraft({ ...remoteDraft, url: "ftp://example.com/mcp" })).toEqual({
      url: "settings.mcp.error.urlInvalid",
    })
    expect(validateMcpDraft({ ...remoteDraft, url: "not a url" })).toEqual({ url: "settings.mcp.error.urlInvalid" })
    expect(validateMcpDraft({ ...remoteDraft, url: "https://example.com/mcp" })).toEqual({})
    expect(isSupportedUrl("http://localhost:3000/mcp")).toBe(true)
    expect(isSupportedUrl("file:///etc/passwd")).toBe(false)
  })

  test("requires a project for project scope", () => {
    expect(validateMcpDraft({ ...valid, scope: "project", directory: undefined })).toEqual({
      scope: "settings.mcp.error.scopeUnavailable",
    })
    expect(validateMcpDraft({ ...valid, scope: "project", directory: "/repo" })).toEqual({})
    expect(validateMcpDraft({ ...valid, scope: "global", directory: undefined })).toEqual({})
  })

  test("rejects a timeout that is not a positive integer", () => {
    expect(validateMcpDraft({ ...valid, timeout: "0" })).toEqual({ timeout: "settings.mcp.error.timeoutInvalid" })
    expect(validateMcpDraft({ ...valid, timeout: "1.5" })).toEqual({ timeout: "settings.mcp.error.timeoutInvalid" })
    expect(validateMcpDraft({ ...valid, timeout: "-5" })).toEqual({ timeout: "settings.mcp.error.timeoutInvalid" })
    expect(validateMcpDraft({ ...valid, timeout: "30000" })).toEqual({})
  })
})

describe("MCP descriptors", () => {
  test("transport labels name the configuration format", () => {
    expect(transportLabel(local(["npx"]))).toBe("settings.mcp.transport.local")
    expect(transportLabel(remote("https://example.com/mcp"))).toBe("settings.mcp.transport.remote")
    expect(transportLabel(undefined)).toBe("settings.mcp.transport.unknown")
  })

  test("commands are described without a shell", () => {
    expect(describeCommand(local(["npx", "-y", "@scope/server"]))).toBe("npx -y @scope/server")
    expect(describeCommand(remote("https://example.com/mcp"))).toBe("https://example.com/mcp")
  })
})
