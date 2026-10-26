import { ensurePluginRuntime, provides } from "@openbots/plugin/runtime"
import { Plugin, PluginContextProvider, usePlugin } from "@openbots/plugin/tui"
import { ensureRuntimePluginSupport } from "@opentui/solid/runtime-plugin-support/configure"

ensurePluginRuntime()
ensureRuntimePluginSupport({
  additional: {
    "@openbots/plugin/tui": { Plugin, PluginContextProvider, usePlugin },
  },
  preserve: provides,
})
