import { describe, expect, test } from "bun:test"
import { evaluateMain, mainImportAllowed } from "./module"

describe("installed extension modules", () => {
  test("Electron and Node builtins never cross the boundary", async () => {
    for (const name of ["electron", "node:fs", "fs", "node:child_process", "node:module"])
      expect(mainImportAllowed(name)).toBe(false)

    await expect(evaluateMain("module.exports.default = () => {}", ["electron"])).rejects.toThrow("electron")
    await expect(evaluateMain("module.exports.default = () => {}", ["node:fs"])).rejects.toThrow("node:fs")
  })

  test("the extension SDK remains available", () => {
    expect(mainImportAllowed("@openbots/gui-extensions/sdk/main")).toBe(true)
    expect(mainImportAllowed("@openbots/schema/rpc")).toBe(true)
    expect(mainImportAllowed("@openbots/client")).toBe(true)
  })

  test("a bundle can only require a module the manifest imported", async () => {
    const loaded = await evaluateMain(
      "module.exports.default = () => { try { require('@openbots/client/effect') } catch (error) { return String(error) } }",
      [],
    )

    expect(loaded.setup({} as never)).toContain("@openbots/client/effect")
  })
})
