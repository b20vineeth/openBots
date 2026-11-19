import path from "node:path"
import { describe, expect, test } from "bun:test"
import { scanRepository, scanText } from "../src/evidence-scan"
import { SECRET_RULES, isMasked, maskSecrets } from "../src/secret-patterns"

// Every value below is synthetic and shaped only so a rule matches it.
const shapes: Record<string, string> = {
  "openai-key": "sk-abcdefghijklmnop",
  "github-token": "ghp_abcdefghijklmnop",
  "slack-token": "xoxb-1234567890-abcd",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVl",
  "assigned-secret": "password=hunter2hunter2",
  "private-key": "-----BEGIN RSA PRIVATE KEY-----",
  "aws-access-key": "AKIAIOSFODNN7EXAMPLE",
  "npm-token": "npm_abcdefghijklmnopqrstuvwxyz0123456789",
}

const root = path.resolve(import.meta.dir, "../../..")

describe("secret patterns", () => {
  test("every rule has a sample, so a new rule cannot ship unscanned", () => {
    expect(Object.keys(shapes).sort()).toEqual(SECRET_RULES.map((rule) => rule.id).sort())
  })

  test("masks each shape and leaves no part of the value behind", () => {
    for (const value of Object.values(shapes)) {
      const masked = maskSecrets(`before ${value} after`)
      expect(masked).toContain("[redacted]")
      expect(masked).not.toContain(value.split("=").at(-1) ?? value)
      expect(masked.startsWith("before ")).toBe(true)
      expect(masked.endsWith(" after")).toBe(true)
    }
  })

  test("keeps the key that names an assigned secret, and its neighbour", () => {
    // A masked report still has to read as `token=[redacted]`, not as an unexplained hole.
    expect(maskSecrets("token=abcdef123&next=1")).toBe("token=[redacted]&next=1")
    expect(isMasked("token=[redacted]")).toBe(true)
    expect(isMasked("token=abcdef123")).toBe(false)
  })
})

describe("evidence scan", () => {
  test("reports the rule and line of a finding", () => {
    const findings = scanText("doc/fix/security/x/security-report.md", "clean line\nkey sk-abcdefghijklmnop\n")
    expect(findings).toEqual([{ file: "doc/fix/security/x/security-report.md", line: 2, rule: "openai-key" }])
  })

  test("never returns the matched value", () => {
    const value = "ghp_abcdefghijklmnop"
    const serialized = JSON.stringify(scanText("evidence.md", `token ${value}`))
    expect(serialized).not.toContain(value)
    expect(serialized).toContain("github-token")
  })

  test("accepts evidence the generator already redacted", () => {
    expect(scanText("evidence.md", "api_key=[redacted]\npassword=[redacted]\n")).toEqual([])
  })

  test("reports each rule once per line, not once per match", () => {
    expect(scanText("evidence.md", "sk-aaaaaaaaaaaa sk-bbbbbbbbbbbb")).toHaveLength(1)
  })

  test("finds nothing in the evidence this repository commits", async () => {
    // Historical reports were written before the scan existed, so this is the check that they are clean now.
    expect(await scanRepository(root)).toEqual([])
  })
})
