import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { resolveBuiltCliPackage } from "./utils"

/**
 * Which CLI package a local desktop build stages.
 *
 * The contract is narrow on purpose: a distribution may hold any number of target directories, and
 * staging the wrong one produces an application that fails on the machine it is installed on. The
 * single-target development build (the `-baseline` variant's plain sibling) is the case that made the
 * documented local packaging path fail.
 */
const windowsX64 = { os: "win32", cpu: "x64", package: "@openbots/cli-windows-x64-baseline" } as const

let root = ""

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "openbots-cli-dist-"))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const stage = async (name: string, binary = "openbots.exe") => {
  mkdirSync(path.join(root, name, "bin"), { recursive: true })
  await Bun.write(path.join(root, name, "bin", binary), "")
}

describe("built CLI resolution", () => {
  test("stages the named baseline package when the distribution has it", async () => {
    stage("cli-windows-x64-baseline")

    expect(await resolveBuiltCliPackage(root, windowsX64)).toBe(path.join(root, "cli-windows-x64-baseline"))
  })

  test("stages the same target's plain package when it is what the build emitted", async () => {
    stage("cli-windows-x64")

    expect(await resolveBuiltCliPackage(root, windowsX64)).toBe(path.join(root, "cli-windows-x64"))
  })

  test("prefers the named package when both variants exist", async () => {
    stage("cli-windows-x64")
    stage("cli-windows-x64-baseline")

    expect(await resolveBuiltCliPackage(root, windowsX64)).toBe(path.join(root, "cli-windows-x64-baseline"))
  })

  test("never substitutes another target's package", async () => {
    stage("cli-windows-arm64")

    await expect(resolveBuiltCliPackage(root, windowsX64)).rejects.toThrow(/cli-windows-x64-baseline/)
  })

  test("a target directory without its binary is not a candidate", async () => {
    mkdirSync(path.join(root, "cli-windows-x64"), { recursive: true })

    await expect(resolveBuiltCliPackage(root, windowsX64)).rejects.toThrow(/No built CLI for win32\/x64/)
  })

  test("names the expected path and what the distribution actually holds", async () => {
    await stage("cli-linux-x64", "openbots")

    await expect(resolveBuiltCliPackage(root, windowsX64)).rejects.toThrow(/cli-linux-x64/)
  })

  test("an empty distribution says to build the CLI first", async () => {
    await expect(resolveBuiltCliPackage(root, windowsX64)).rejects.toThrow(/distribution is empty/i)
  })
})
