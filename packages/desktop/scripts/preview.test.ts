import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { check, newest, staleness } from "./preview"

const root = () => mkdtempSync(path.join(tmpdir(), "openbots-preview-"))

const write = (file: string, text: string, time?: number) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  if (time !== undefined) utimesSync(file, time / 1000, time / 1000)
}

describe("staleness", () => {
  test("no renderer build at all is missing", () => {
    expect(staleness({ built: undefined, source: 100 })).toBe("missing")
  })

  test("a build older than its sources is stale", () => {
    expect(staleness({ built: 100, source: 200 })).toBe("stale")
  })

  test("a build at least as new as its sources is what should run", () => {
    expect(staleness({ built: 200, source: 200 })).toBeUndefined()
    expect(staleness({ built: 300, source: 200 })).toBeUndefined()
  })
})

describe("check", () => {
  test("compares the built renderer with the newest source file", () => {
    const dir = root()
    const source = path.join(dir, "src", "main", "index.ts")
    const renderer = path.join(dir, "out", "renderer", "index.html")
    write(source, "source", Date.now() - 60_000)

    expect(check(dir)).toBe("missing")

    write(renderer, "build", Date.now())
    expect(check(dir)).toBeUndefined()

    // A checkout or edit that touches a source after the last build must not preview the old window.
    write(source, "edited", Date.now() + 60_000)
    expect(check(dir)).toBe("stale")
  })
})

describe("newest", () => {
  test("ignores directories and reads nested files", () => {
    const dir = root()
    write(path.join(dir, "older", "a.ts"), "a", Date.now() - 60_000)
    write(path.join(dir, "newer", "nested", "b.ts"), "b", Date.now())
    mkdirSync(path.join(dir, "empty"), { recursive: true })

    expect(newest(path.join(dir, "newer"))).toBeGreaterThan(newest(path.join(dir, "older")))
    expect(newest(path.join(dir, "empty"))).toBe(0)
    expect(newest(path.join(dir, "missing"))).toBe(0)
  })
})
