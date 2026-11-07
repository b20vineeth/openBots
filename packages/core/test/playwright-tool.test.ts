import { expect } from "bun:test"
import { Effect, Layer } from "effect"
import { Shell } from "@openbots/core/shell"
import { Tool } from "@openbots/core/tool"
import { PlaywrightTool } from "@openbots/core/tool/plugin/playwright"
import { testEffect } from "./lib/effect"
import { registerToolPlugin } from "./lib/tool"
import { PluginTestLayer } from "./plugin/fixture"

const it = testEffect(Layer.merge(PluginTestLayer, Layer.mock(Shell.Service, {})))

it.live("registers the browser actions and test lifecycle tools", () =>
  Effect.gen(function* () {
    yield* registerToolPlugin(PlaywrightTool.Plugin)
    const registry = yield* Tool.Service
    const ids = (yield* registry.list()).map((tool) => tool.id).sort()

    expect(ids).toEqual(
      expect.arrayContaining([
        "playwright_launch",
        "playwright_navigate",
        "playwright_click",
        "playwright_fill",
        "playwright_type",
        "playwright_select",
        "playwright_upload",
        "playwright_download",
        "playwright_press",
        "playwright_scroll",
        "playwright_wait",
        "playwright_inspect",
        "playwright_assert",
        "playwright_screenshot",
        "playwright_trace",
        "playwright_tabs",
        "playwright_new_tab",
        "playwright_select_tab",
        "playwright_close_tab",
        "playwright_close",
        "playwright_generate_tests",
        "playwright_run_tests",
      ]),
    )

    const snapshot = yield* registry.snapshot()
    const definitions = snapshot.definitions.map((definition) => definition.name)
    expect(definitions).toContain("playwright_upload")
    expect(definitions).toContain("playwright_run_tests")
    expect(definitions.filter((name) => name.startsWith("playwright_"))).toHaveLength(22)
  }),
)
