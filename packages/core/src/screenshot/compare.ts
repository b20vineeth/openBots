export * as ScreenshotCompare from "./compare.js"

import { Effect } from "effect"
import { load } from "../image/photon-loader.js"

/**
 * Compares two PNG screenshots pixel by pixel.
 *
 * The decoder and encoder are the Photon runtime this build already ships for image normalization,
 * so comparison adds no dependency. Differences inside an ignored region are expected (an animation,
 * a clock, a live counter) and never reported. A difference is visual evidence, not proof of a
 * regression: the caller decides against recorded tool results and assertions, and the verdict here
 * only says whether the pixels changed.
 */

export type Region = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type Input = {
  readonly before: Uint8Array
  readonly after: Uint8Array
  /** Per-channel tolerance from 0 to 255; a smaller delta counts as unchanged. */
  readonly tolerance?: number
  /** A changed share of the compared pixels at or below this is still identical. */
  readonly allowedRatio?: number
  /** Regions whose differences are expected, in the `after` image's coordinates. */
  readonly ignore?: readonly Region[]
}

export type Pixels = {
  readonly total: number
  readonly compared: number
  readonly changed: number
  readonly ratio: number
}

export type Result = {
  readonly before: { readonly width: number; readonly height: number }
  readonly after: { readonly width: number; readonly height: number }
  readonly tolerance: number
  readonly allowedRatio: number
  readonly pixels: Pixels
  readonly identical: boolean
  readonly dimensionChange: boolean
  /** The bounding box of every reported difference, when there is one. */
  readonly bounds?: Region
  /** Coarse clusters of adjacent changed tiles, largest first. */
  readonly regions: readonly Region[]
  readonly ignored: readonly Region[]
  /** A PNG in which unchanged pixels are dimmed and changed pixels are red. */
  readonly diff: Uint8Array
  readonly verdict: "identical" | "changed" | "dimensions_changed"
}

/** A screenshot larger than this is refused before any pixel buffer is allocated. */
const MAX_PIXELS = 25_000_000
/** Changed pixels are clustered on a coarse grid so one dialog is one region, not thousands. */
const TILE = 16
const MAX_REGIONS = 12

export const compare = Effect.fn("ScreenshotCompare.compare")(function* (input: Input) {
  const loadPhoton = yield* load
  const photon = yield* loadPhoton

  const image = (bytes: Uint8Array) =>
    Effect.acquireRelease(
      Effect.try({
        try: () => {
          const decoded = photon.PhotonImage.new_from_byteslice(bytes)
          return { decoded, width: decoded.get_width(), height: decoded.get_height(), raw: decoded.get_raw_pixels() }
        },
        catch: (error) =>
          new Error(
            `The screenshot could not be decoded as a PNG: ${error instanceof Error ? error.message : String(error)}`,
          ),
      }),
      (value) => Effect.sync(() => value.decoded.free()),
    )

  return yield* Effect.gen(function* () {
    const before = yield* image(input.before)
    const after = yield* image(input.after)
    const width = Math.max(before.width, after.width)
    const height = Math.max(before.height, after.height)

    if (width * height > MAX_PIXELS)
      return yield* Effect.fail(
        new Error(`The screenshots are too large to compare (${width}×${height}); the limit is ${MAX_PIXELS} pixels.`),
      )

    const tolerance = clamp(Math.round(input.tolerance ?? 0), 0, 255)
    const allowedRatio = clamp(input.allowedRatio ?? 0, 0, 1)
    const ignored = input.ignore ?? []
    const dim = Math.round(255 * 0.25)
    const diff = new Uint8Array(width * height * 4)
    const columns = Math.ceil(width / TILE)
    const marked = new Uint8Array(columns * Math.ceil(height / TILE))
    let changedPixels = 0
    let compared = 0
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const target = (y * width + x) * 4
        // Both images keep their own row stride, so a size change is compared pixel for pixel
        // instead of shifting every row of the narrower image.
        const beforeOffset = x < before.width && y < before.height ? (y * before.width + x) * 4 : -1
        const afterOffset = x < after.width && y < after.height ? (y * after.width + x) * 4 : -1
        const ignoredPixel = inRegion(ignored, x, y)
        const delta = difference(before.raw, beforeOffset, after.raw, afterOffset)
        if (!ignoredPixel) compared++
        // An ignored pixel is painted unchanged whatever it contains: its difference is expected.
        if (ignoredPixel || delta <= tolerance) {
          paint(diff, target, after.raw, afterOffset, before.raw, beforeOffset, dim)
          continue
        }
        changedPixels++
        diff[target] = 255
        diff[target + 1] = 40
        diff[target + 2] = 40
        diff[target + 3] = 255
        marked[Math.floor(y / TILE) * columns + Math.floor(x / TILE)] = 1
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }

    const ratio = compared === 0 ? 0 : changedPixels / compared
    const dimensionChange = before.width !== after.width || before.height !== after.height
    const writer = new photon.PhotonImage(diff, width, height)
    const encoded = yield* Effect.try({
      try: () => {
        try {
          // Photon owns a copy of the buffer, so the result outlives the writer.
          return new Uint8Array(writer.get_bytes())
        } finally {
          writer.free()
        }
      },
      catch: (error) =>
        new Error(`The difference image could not be encoded: ${error instanceof Error ? error.message : String(error)}`),
    })

    return {
      before: { width: before.width, height: before.height },
      after: { width: after.width, height: after.height },
      tolerance,
      allowedRatio,
      pixels: { total: width * height, compared, changed: changedPixels, ratio },
      identical: !dimensionChange && ratio <= allowedRatio,
      dimensionChange,
      ...(changedPixels === 0 ? {} : { bounds: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } }),
      regions: cluster(marked, columns, width, height),
      ignored,
      diff: encoded,
      verdict: dimensionChange
        ? ("dimensions_changed" as const)
        : ratio <= allowedRatio
          ? ("identical" as const)
          : ("changed" as const),
    } satisfies Result
  }).pipe(Effect.scoped)
})

/**
 * The largest per-channel delta between two images, or 255 where only one image has a pixel. A
 * dimension change is therefore visible as a difference rather than silently cropped away.
 */
function difference(before: Uint8Array, beforeOffset: number, after: Uint8Array, afterOffset: number) {
  if (beforeOffset < 0 || afterOffset < 0) return 255
  if (beforeOffset + 3 >= before.length || afterOffset + 3 >= after.length) return 255
  return Math.max(
    Math.abs(before[beforeOffset]! - after[afterOffset]!),
    Math.abs(before[beforeOffset + 1]! - after[afterOffset + 1]!),
    Math.abs(before[beforeOffset + 2]! - after[afterOffset + 2]!),
    Math.abs(before[beforeOffset + 3]! - after[afterOffset + 3]!),
  )
}

/** Dim the after image where it has a pixel, otherwise the before image; outside both, stay black. */
function paint(
  diff: Uint8Array,
  target: number,
  after: Uint8Array,
  afterOffset: number,
  before: Uint8Array,
  beforeOffset: number,
  dim: number,
) {
  const offset = afterOffset < 0 ? beforeOffset : afterOffset
  const source = afterOffset < 0 ? before : after
  if (offset < 0 || offset + 3 >= source.length) return
  diff[target] = Math.round((source[offset]! * dim) / 255)
  diff[target + 1] = Math.round((source[offset + 1]! * dim) / 255)
  diff[target + 2] = Math.round((source[offset + 2]! * dim) / 255)
  diff[target + 3] = 255
}

function inRegion(regions: readonly Region[], x: number, y: number) {
  return regions.some(
    (region) => x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height,
  )
}

/** Connected components of changed tiles, as rectangles in page pixels, largest first. */
function cluster(marked: Uint8Array, columns: number, width: number, height: number) {
  const rows = Math.ceil(height / TILE)
  const seen = new Uint8Array(marked.length)
  const regions: Region[] = []

  for (let start = 0; start < marked.length; start++) {
    if (marked[start] === 0 || seen[start] === 1) continue
    const queue = [start]
    seen[start] = 1
    let minColumn = start % columns
    let maxColumn = minColumn
    let minRow = Math.floor(start / columns)
    let maxRow = minRow

    while (queue.length > 0) {
      const tile = queue.pop()!
      const column = tile % columns
      const row = Math.floor(tile / columns)
      minColumn = Math.min(minColumn, column)
      maxColumn = Math.max(maxColumn, column)
      minRow = Math.min(minRow, row)
      maxRow = Math.max(maxRow, row)

      for (const next of [
        column > 0 ? tile - 1 : -1,
        column + 1 < columns ? tile + 1 : -1,
        row > 0 ? tile - columns : -1,
        row + 1 < rows ? tile + columns : -1,
      ]) {
        if (next < 0 || next >= marked.length || marked[next] === 0 || seen[next] === 1) continue
        seen[next] = 1
        queue.push(next)
      }
    }

    const x = minColumn * TILE
    const y = minRow * TILE
    regions.push({
      x,
      y,
      width: Math.min((maxColumn - minColumn + 1) * TILE, width - x),
      height: Math.min((maxRow - minRow + 1) * TILE, height - y),
    })
  }

  return regions
    .sort((left, right) => right.width * right.height - left.width * left.height)
    .slice(0, MAX_REGIONS)
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum)
}
