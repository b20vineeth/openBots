import { describe, expect, test } from "bun:test"
import { Wildcard } from "@openbots/core/util/wildcard"

describe("Wildcard.match", () => {
  test("matches the text a pattern describes and nothing else", () => {
    // Permission rules depend on this: a pattern that matched too much would widen an allow.
    const cases: Array<[input: string, pattern: string, expected: boolean]> = [
      ["shell", "*", true],
      ["shell", "shell", true],
      ["shell.rm", "shell", false],
      ["shell", "shell*", true],
      ["shell.rm", "shell*", true],
      ["read", "read|write", false],
      ["rm -rf dist", "rm -rf *", true],
      ["rm -rf dist", "rm -rf dist", true],
      ["src/index.ts", "src/*.ts", true],
      ["src/nested/index.ts", "src/*.ts", true],
      ["src\\index.ts", "src/*.ts", true],
      ["src/index.ts", "src/*.js", false],
      ["file.ts", "file.?s", true],
      ["file.tsx", "file.?s", false],
      // A pattern's regular-expression metacharacters are text, not syntax.
      ["a+b", "a+b", true],
      ["aab", "a+b", false],
      ["value (1)", "value (1)", true],
      ["value 1", "value (1)", false],
      ["$HOME", "$HOME", true],
    ]
    for (const [input, pattern, expected] of cases)
      expect(Wildcard.match(input, pattern), `${input} ~ ${pattern}`).toBe(expected)
  })

  test("includes the trailing case pattern only when the text has it", () => {
    expect(Wildcard.match("git status", "git status *")).toBe(true)
    expect(Wildcard.match("git status --short", "git status *")).toBe(true)
    expect(Wildcard.match("git statuses", "git status *")).toBe(false)
  })

  test("repeats the same answer for a pattern it has already compiled", () => {
    // Patterns are compiled once and reused on every evaluation; repetition must not change meaning.
    for (let index = 0; index < 3; index++) {
      expect(Wildcard.match("src/index.ts", "src/*.ts")).toBe(true)
      expect(Wildcard.match("src/index.js", "src/*.ts")).toBe(false)
    }
  })
})
