import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registrationFile, stateDirectory } from "../src/service-paths"

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function root() {
  const directory = mkdtempSync(join(tmpdir(), "openbots-service-paths-"))
  roots.push(directory)
  return directory
}

test("a fresh installation registers in the current state directory", () => {
  const directory = root()
  expect(stateDirectory(directory)).toBe(join(directory, "openbots"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "openbots", "service-local.json"))
})

test("an installation that still has the legacy state directory keeps registering there", () => {
  const directory = root()
  mkdirSync(join(directory, "opencode"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "opencode", "service-local.json"))
})

test("the current directory wins once it exists", () => {
  const directory = root()
  mkdirSync(join(directory, "opencode"))
  mkdirSync(join(directory, "openbots"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "openbots", "service-local.json"))
})
