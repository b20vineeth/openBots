export * as ScreenshotTool from "./screenshot.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { ScreenshotCompare } from "../../screenshot/compare.js"

/**
 * Comparing captured screenshots.
 *
 * Both images must live inside the authorized project, and the difference artifact is written to
 * the project's own screenshot directory, so a comparison can never read or write another
 * project's evidence. A comparison is visual evidence: it reports what changed, not whether the
 * change is a regression.
 */

const Region = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})

const Result = Schema.Struct({
  verdict: Schema.Literals(["identical", "changed", "dimensions_changed"]),
  identical: Schema.Boolean,
  dimensionChange: Schema.Boolean,
  before: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  after: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  tolerance: Schema.Number,
  allowedRatio: Schema.Number,
  pixels: Schema.Struct({
    total: Schema.Number,
    compared: Schema.Number,
    changed: Schema.Number,
    ratio: Schema.Number,
  }),
  bounds: Schema.optionalKey(Region),
  regions: Schema.Array(Region),
  ignored: Schema.Array(Region),
  diff: Schema.String,
})

const PNG = /\.png$/i

export const Plugin = {
  id: "tool.screenshot",
  effect: Effect.fn("ScreenshotTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service
    const location = yield* Location.Service

    yield* ctx.tool.transform((editor) => {
      editor.add({
        name: "compare",
        options: { namespace: "screenshot", codemode: false },
        description:
          "screenshot.compare: compare a before and an after PNG screenshot inside the project. Returns structured changed regions, an optional tolerance and excluded dynamic regions, and writes a difference image into `.openbots/screenshots`. A visual difference is evidence, not a confirmed regression: verify it against recorded tool results and assertions.",
        input: Schema.Struct({
          before: Schema.String.annotate({
            description: "Project-relative path of the approved baseline PNG",
          }),
          after: Schema.String.annotate({ description: "Project-relative path of the new PNG" }),
          tolerance: Schema.optionalKey(
            Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 255 })).annotate({
              description: "Per-channel difference to ignore, 0–255 (default 0)",
            }),
          ),
          allowedRatio: Schema.optionalKey(
            Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })).annotate({
              description: "Share of changed pixels still treated as identical, 0–1 (default 0)",
            }),
          ),
          ignore: Schema.optionalKey(Schema.Array(Region)).annotate({
            description: "Expected differences to exclude, such as animations, clocks or live counters",
          }),
          path: Schema.optionalKey(Schema.String).annotate({
            description: "Name of the difference PNG inside `.openbots/screenshots`",
          }),
        }),
        output: Result,
        execute: (input, context) =>
          Effect.gen(function* () {
            const before = yield* resolve(location.directory, input.before)
            const after = yield* resolve(location.directory, input.after)
            const artifacts = path.join(location.directory, ".openbots", "screenshots")
            const output =
              input.path === undefined
                ? path.join(artifacts, `compare-${Date.now()}.png`)
                : yield* resolve(artifacts, input.path)

            const comparison = yield* Effect.gen(function* () {
              yield* permission.assert({
                action: "screenshot.compare",
                resources: [input.before, input.after],
                save: ["*"],
                sessionID: context.sessionID as Parameters<typeof permission.assert>[0]["sessionID"],
                agent: context.agent as Parameters<typeof permission.assert>[0]["agent"],
                source: { type: "tool", messageID: context.messageID as never, id: context.id as never },
              })
              const images = yield* read([before, after])
              return yield* ScreenshotCompare.compare({
                before: images[0]!,
                after: images[1]!,
                ...(input.tolerance === undefined ? {} : { tolerance: input.tolerance }),
                ...(input.allowedRatio === undefined ? {} : { allowedRatio: input.allowedRatio }),
                ...(input.ignore === undefined ? {} : { ignore: input.ignore }),
              })
            }).pipe(
              Effect.mapError((error) =>
                error instanceof Error ? new ToolFailure({ message: error.message, error }) : error,
              ),
            )

            yield* Effect.tryPromise({
              try: async () => {
                await mkdir(artifacts, { recursive: true })
                await Bun.write(output, comparison.diff)
              },
              catch: (error) =>
                new ToolFailure({
                  message: `The difference image could not be written: ${error instanceof Error ? error.message : String(error)}`,
                  error,
                }),
            })

            const percent = (comparison.pixels.ratio * 100).toFixed(comparison.pixels.ratio === 0 ? 0 : 3)
            return {
              output: {
                verdict: comparison.verdict,
                identical: comparison.identical,
                dimensionChange: comparison.dimensionChange,
                before: comparison.before,
                after: comparison.after,
                tolerance: comparison.tolerance,
                allowedRatio: comparison.allowedRatio,
                pixels: comparison.pixels,
                ...(comparison.bounds === undefined ? {} : { bounds: comparison.bounds }),
                regions: comparison.regions,
                ignored: comparison.ignored,
                diff: output,
              },
              content: [
                comparison.identical
                  ? `Identical: no reported difference between ${input.before} and ${input.after}.`
                  : `${comparison.verdict}: ${comparison.pixels.changed} of ${comparison.pixels.compared} compared pixels differ (${percent}%).`,
                ...(comparison.dimensionChange
                  ? [`Size changed: ${size(comparison.before)} → ${size(comparison.after)}.`]
                  : []),
                ...(comparison.regions.length === 0
                  ? []
                  : [
                      "Changed regions:",
                      ...comparison.regions.map(
                        (region) => `- x=${region.x} y=${region.y} ${region.width}×${region.height}`,
                      ),
                    ]),
                ...(comparison.ignored.length === 0
                  ? []
                  : [`Excluded ${comparison.ignored.length} expected region(s).`]),
                `Difference image: ${path.relative(location.directory, output)}`,
                "A visual difference is evidence, not a confirmed regression; confirm it against tool results and assertions.",
              ].join("\n"),
              metadata: { verdict: comparison.verdict, regions: comparison.regions.length },
            }
          }).pipe(
            Effect.mapError((error) =>
              error instanceof ToolFailure ? error : new ToolFailure({ message: String(error), error }),
            ),
          ),
      })
    })
  }),
}

function size(value: { readonly width: number; readonly height: number }) {
  return `${value.width}×${value.height}`
}

/** A project-relative PNG path that cannot climb out of its directory. */
function resolve(directory: string, value: string) {
  return Effect.suspend(() => {
    const root = path.resolve(directory)
    const target = path.resolve(root, value)
    if (!PNG.test(target))
      return Effect.fail(new ToolFailure({ message: `Screenshot comparison only reads PNG files: ${value}` }))
    if (target !== root && !target.startsWith(root + path.sep))
      return Effect.fail(new ToolFailure({ message: `Screenshot paths must stay inside the project: ${value}` }))
    return Effect.succeed(target)
  })
}

function read(files: readonly string[]) {
  return Effect.tryPromise({
    try: () => Promise.all(files.map(async (file) => new Uint8Array(await Bun.file(file).arrayBuffer()))),
    catch: (error) =>
      new ToolFailure({
        message: `A screenshot could not be read: ${error instanceof Error ? error.message : String(error)}`,
        error,
      }),
  })
}
