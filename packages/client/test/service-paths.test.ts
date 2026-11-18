import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registrationFile, stateDirectory, stateRoot } from "../src/service-paths"

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function root() {
  const directory = mkdtempSync(join(tmpdir(), "openbots-service-paths-"))
  roots.push(directory)
  return directory
}

test("a fresh installation registers in the OpenBots state directory", () => {
  const directory = root()
  expect(stateDirectory(directory)).toBe(join(directory, "openbots"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "openbots", "service-local.json"))
})

test("an existing legacy opencode directory cannot override the OpenBots directory", () => {
  const directory = root()
  mkdirSync(join(directory, "opencode"))
  // A registration left behind in the legacy directory must not be mistaken for the live one.
  writeFileSync(
    join(directory, "opencode", "service-local.json"),
    JSON.stringify({ pid: 1, url: "http://127.0.0.1:1" }),
  )

  expect(stateDirectory(directory)).toBe(join(directory, "openbots"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "openbots", "service-local.json"))
})

test("the OpenBots directory stays authoritative when both directories exist", () => {
  const directory = root()
  mkdirSync(join(directory, "opencode"))
  mkdirSync(join(directory, "openbots"))
  expect(registrationFile("service-local.json", directory)).toBe(join(directory, "openbots", "service-local.json"))
})

test("without an explicit root the registration file follows XDG_STATE_HOME, which isolates a desktop profile", () => {
  expect(registrationFile("service-local.json")).toBe(join(stateRoot(), "openbots", "service-local.json"))
})
