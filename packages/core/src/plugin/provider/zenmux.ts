import { Effect } from "effect"
import { define } from "@openbots/plugin/effect/plugin"

export const ZenmuxPlugin = define({
  id: "tool.provider.zenmux",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.provider.transform((evt) => {
      for (const item of evt.list()) {
        if (item.provider.package !== "@openbots/ai/providers/openai-compatible") continue
        if (item.provider.settings?.baseURL !== "https://zenmux.ai/api/v1") continue
        evt.update(item.provider.id, (provider) => {
          provider.headers = {
            "HTTP-Referer": "https://opencode.ai/",
            "X-Title": "openbots",
            ...provider.headers,
          }
        })
      }
    })
  }),
})
