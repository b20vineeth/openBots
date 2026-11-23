import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { Location } from "@openbots/core/location"
import { Session } from "@openbots/core/session"
import { Rpc } from "@openbots/core/rpc"
import { Tool } from "@openbots/core/tool"
import { ScreenshotTool } from "@openbots/core/tool/plugin/screenshot"
import { load } from "../src/image/photon-loader.js"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"

const it = testEffect(PluginTestLayer)

// The plugin owns the desktop RPC domain as well as its tools, so the registry needs a live one.
const registerTools = Effect.gen(function* () {
  const rpc = yield* Rpc.Service

  yield* registerToolPlugin(ScreenshotTool.Plugin, {
    rpc: Object.assign(rpc.client, { register: rpc.register }),
  })
})

const sessionID = Session.ID.make("ses_screenshot_tool")
const call = (name: string, input: Record<string, unknown>) => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id: `call-${name}`, name, input },
})

const solid = async (width: number, height: number, colour: readonly [number, number, number, number]) => {
  const loaded = await Effect.runPromise(Effect.flatMap(load, (photon) => photon))
  const pixels = new Uint8Array(width * height * 4)
  for (let index = 0; index < width * height; index++) pixels.set(colour, index * 4)
  const image = new loaded.PhotonImage(pixels, width, height)
  try {
    return new Uint8Array(image.get_bytes())
  } finally {
    image.free()
  }
}

describe("screenshot tool", () => {
  it.live("registers the screenshot comparison tool and nothing broader", () =>
    Effect.gen(function* () {
      yield* registerTools
      const ids = (yield* (yield* Tool.Service).list()).map((tool) => tool.id)

      expect(ids).toEqual(["screenshot_capture", "screenshot_compare"])
    }),
  )

  it.live("refuses a path outside the project and a non-PNG before reading anything", () =>
    Effect.gen(function* () {
      yield* registerTools
      const registry = yield* Tool.Service

      const escaped = yield* executeTool(
        registry,
        call("screenshot_compare", { before: "../../outside.png", after: "after.png" }),
      )
      expect(escaped.status).toBe("error")
      expect(escaped.error?.message).toContain("must stay inside the project")

      const wrongType = yield* executeTool(
        registry,
        call("screenshot_compare", { before: "before.txt", after: "after.txt" }),
      )
      expect(wrongType.status).toBe("error")
      expect(wrongType.error?.message).toContain("only reads PNG files")
    }),
  )

  it.live("compares two project screenshots and writes the difference artifact", () =>
    Effect.gen(function* () {
      yield* registerTools
      const registry = yield* Tool.Service
      const directory = (yield* Location.Service).directory
      const before = yield* Effect.promise(() => solid(40, 30, [10, 20, 30, 255]))
      const after = yield* Effect.promise(() => solid(40, 30, [200, 20, 30, 255]))
      yield* Effect.promise(() => Bun.write(`${directory}/before.png`, before))
      yield* Effect.promise(() => Bun.write(`${directory}/after.png`, after))

      const result = yield* executeTool(
        registry,
        call("screenshot_compare", { before: "before.png", after: "after.png" }),
      )

      expect(result.status).toBe("completed")
      expect(result.output).toMatchObject({
        verdict: "changed",
        identical: false,
        dimensionChange: false,
        pixels: { total: 40 * 30, compared: 40 * 30, changed: 40 * 30 },
      })
      expect(result.output.bounds).toEqual({ x: 0, y: 0, width: 40, height: 30 })
      expect(result.output.diff).toContain(".openbots")
      expect(yield* Effect.promise(() => Bun.file(result.output.diff).exists())).toBe(true)
      expect(result.content?.some((part) => part.type === "text" && part.text.includes("visual difference is evidence"))).toBe(
        true,
      )
    }),
  )
})
