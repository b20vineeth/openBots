import { describe, expect, test } from "bun:test"
import path from "node:path"

// Core owns credential resolution, project authorization, scheduler execution and the context
// orchestrator. A feature UI must be able to come and go — including as an extension that can be
// disabled — so no path from core may reach an application or extension UI package. This guard
// fails the moment one does, which is the boundary an extraction depends on.

const root = path.join(import.meta.dirname, "..")

/** Packages that are interfaces onto core, never dependencies of it. */
const forbidden = ["@openbots/app", "@openbots/desktop", "@openbots/gui-extensions", "@openbots/tui"]

const specifiers = (source: string) =>
  [...source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)(["'])([^"']+)\1/g)].map((match) => match[2]!)

describe("core package boundary", () => {
  test("no core source imports an application or extension UI package", async () => {
    const files = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync({ cwd: root })]

    expect(files.length).toBeGreaterThan(500)

    const violations: string[] = []

    for (const file of files) {
      const source = await Bun.file(path.join(root, file)).text()

      if (!source.includes("@openbots/")) continue

      for (const specifier of specifiers(source))
        if (forbidden.some((name) => specifier === name || specifier.startsWith(`${name}/`)))
          violations.push(`${file} → ${specifier}`)
    }

    expect(violations).toEqual([])
  })
})
