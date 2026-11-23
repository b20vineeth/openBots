import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { load } from "../src/image/photon-loader.js"
import { compare, type Region } from "../src/screenshot/compare.js"

const photon = await Effect.runPromise(Effect.flatMap(load, (loaded) => loaded))

/** A solid PNG with one optional rectangle painted a different colour. */
function png(
  width: number,
  height: number,
  options: { readonly background?: readonly [number, number, number, number]; readonly block?: Region } = {},
) {
  const [r, g, b, a] = options.background ?? [24, 32, 48, 255]
  const pixels = new Uint8Array(width * height * 4)
  for (let index = 0; index < width * height; index++) {
    pixels[index * 4] = r
    pixels[index * 4 + 1] = g
    pixels[index * 4 + 2] = b
    pixels[index * 4 + 3] = a
  }
  const block = options.block
  if (block) {
    for (let y = block.y; y < block.y + block.height; y++) {
      for (let x = block.x; x < block.x + block.width; x++) {
        const offset = (y * width + x) * 4
        pixels[offset] = 250
        pixels[offset + 1] = 250
        pixels[offset + 2] = 250
        pixels[offset + 3] = 255
      }
    }
  }
  const image = new photon.PhotonImage(pixels, width, height)
  try {
    return new Uint8Array(image.get_bytes())
  } finally {
    image.free()
  }
}

const run = (input: Parameters<typeof compare>[0]) => Effect.runPromise(compare(input))

const size = (bytes: Uint8Array) => {
  const image = photon.PhotonImage.new_from_byteslice(bytes)
  try {
    return { width: image.get_width(), height: image.get_height() }
  } finally {
    image.free()
  }
}

describe("screenshot comparison", () => {
  test("identical screenshots report no difference and still produce a readable artifact", async () => {
    const before = png(120, 80)
    const result = await run({ before, after: png(120, 80) })

    expect(result.verdict).toBe("identical")
    expect(result.identical).toBe(true)
    expect(result.pixels.changed).toBe(0)
    expect(result.pixels.compared).toBe(120 * 80)
    expect(result.regions).toEqual([])
    expect(result.bounds).toBeUndefined()
    expect(size(result.diff)).toEqual({ width: 120, height: 80 })
  })

  test("a changed control is located as one region with an exact bounding box", async () => {
    const before = png(200, 160)
    const after = png(200, 160, { block: { x: 30, y: 40, width: 20, height: 10 } })
    const result = await run({ before, after })

    expect(result.verdict).toBe("changed")
    expect(result.identical).toBe(false)
    expect(result.pixels.changed).toBe(20 * 10)
    expect(result.bounds).toEqual({ x: 30, y: 40, width: 20, height: 10 })
    expect(result.regions).toHaveLength(1)
    const [region] = result.regions
    expect(region!.x).toBeLessThanOrEqual(30)
    expect(region!.y).toBeLessThanOrEqual(40)
    expect(region!.x + region!.width).toBeGreaterThanOrEqual(50)
    expect(region!.y + region!.height).toBeGreaterThanOrEqual(50)
  })

  test("the threshold ignores differences smaller than it allows", async () => {
    const before = png(40, 40, { background: [100, 100, 100, 255] })
    const after = png(40, 40, { background: [105, 105, 105, 255] })

    const strict = await run({ before, after })
    expect(strict.verdict).toBe("changed")
    expect(strict.pixels.changed).toBe(40 * 40)

    const tolerant = await run({ before, after, tolerance: 10 })
    expect(tolerant.verdict).toBe("identical")
    expect(tolerant.pixels.changed).toBe(0)
  })

  test("an allowed ratio keeps a few expected pixels from failing the comparison", async () => {
    const before = png(100, 100)
    const after = png(100, 100, { block: { x: 0, y: 0, width: 1, height: 1 } })
    const result = await run({ before, after, allowedRatio: 0.001 })

    expect(result.pixels.changed).toBe(1)
    expect(result.identical).toBe(true)
    expect(result.verdict).toBe("identical")
  })

  test("an excluded dynamic region hides an animation or clock difference", async () => {
    const before = png(160, 120)
    const after = png(160, 120, { block: { x: 100, y: 10, width: 40, height: 20 } })
    const ignore = [{ x: 90, y: 0, width: 70, height: 40 }]
    const result = await run({ before, after, ignore })

    expect(result.pixels.changed).toBe(0)
    expect(result.verdict).toBe("identical")
    // Excluded pixels are not part of the compared area, so they cannot inflate the ratio either.
    expect(result.pixels.compared).toBe(160 * 120 - 70 * 40)
    expect(result.ignored).toEqual(ignore)
  })

  test("a size change is reported instead of being cropped away", async () => {
    const result = await run({ before: png(100, 100), after: png(120, 100) })

    expect(result.verdict).toBe("dimensions_changed")
    expect(result.identical).toBe(false)
    expect(result.dimensionChange).toBe(true)
    expect(result.before).toEqual({ width: 100, height: 100 })
    expect(result.after).toEqual({ width: 120, height: 100 })
    // The area only the new screenshot covers is a difference, not padding.
    expect(result.bounds).toEqual({ x: 100, y: 0, width: 20, height: 100 })
    expect(size(result.diff)).toEqual({ width: 120, height: 100 })
  })

  test("a non-PNG input fails with a clear message", async () => {
    const failure = await Effect.runPromise(Effect.flip(compare({ before: new Uint8Array([1, 2, 3]), after: png(4, 4) })))

    expect(failure.message).toContain("could not be decoded as a PNG")
  })
})
