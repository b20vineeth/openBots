import { describe, expect, test } from "bun:test"
import { normalizeNewlines, renderStatements } from "../script/migration-text.js"

/**
 * The migration check runs on Windows checkouts and Linux CI from the same source. Git can hand a
 * Windows checkout CRLF SQL and a CRLF registry, while the renderer always emits LF. These cases
 * pin the equivalence the check relies on without weakening it: statement text and order still have
 * to match exactly.
 */
describe("migration text rendering", () => {
  test("renders identical statements from CRLF and LF migration SQL", () => {
    const sql = [
      "CREATE TABLE a (",
      "  id text PRIMARY KEY,",
      "  name text NOT NULL",
      ");",
      "--> statement-breakpoint",
      "CREATE UNIQUE INDEX a_name_idx ON a (name);",
    ].join("\n")

    expect(renderStatements(sql.replaceAll("\n", "\r\n"))).toBe(renderStatements(sql))
  })

  test("normalizes CRLF and lone CR before comparing a checked-in registry", () => {
    expect(normalizeNewlines("a\r\nb\rc\n")).toBe("a\nb\nc\n")
  })

  test("still distinguishes a changed statement", () => {
    const before = "CREATE TABLE a (id text);"
    const after = "CREATE TABLE a (id integer);"

    expect(renderStatements(before)).not.toBe(renderStatements(after))
  })
})
