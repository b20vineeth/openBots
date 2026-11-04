import { describe, expect, test } from "bun:test"
import type { PluginInfo } from "@openbots/client"
import { externalPlugins, pluginLabel, pluginLabels } from "./plugin"

const plugin = (info: PluginInfo): PluginInfo => info

const builtin = plugin({
  id: "tool.read",
  source: { type: "builtin" },
  features: { server: true },
  state: { status: "active" },
})

const pkg = plugin({
  id: "acme.assistant",
  source: { type: "package", target: "acme-assistant", version: "1.2.3" },
  features: { server: true },
  state: { status: "active" },
})

const local = plugin({
  source: { type: "local", path: "/repo/.openbots/plugin/greet.ts" },
  features: { server: true },
  state: { status: "failed", error: "boom", ref: "err_1" },
})

describe("plugin catalog", () => {
  test("keeps every external plugin and hides built-in registry entries", () => {
    expect(externalPlugins([builtin, pkg, local])).toEqual([pkg, local])
  })

  test("reports an empty list when only built-in tools are registered", () => {
    expect(externalPlugins([builtin])).toEqual([])
  })

  test("labels external plugins by identifier and falls back to their source", () => {
    expect(pluginLabel(pkg)).toBe("acme.assistant")
    expect(pluginLabel(local)).toBe("/repo/.openbots/plugin/greet.ts")
    expect(pluginLabels([builtin, pkg])).toEqual(["acme.assistant"])
  })
})
