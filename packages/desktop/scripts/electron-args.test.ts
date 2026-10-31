import { expect, test } from "bun:test"
import { electronArgs } from "./electron-args"

test("forwards Electron switches after the separator electron-vite requires", () => {
  expect(electronArgs(["--remote-debugging-port=9333"])).toEqual(["--", "--remote-debugging-port=9333"])
})

test("forwards several switches in order", () => {
  expect(electronArgs(["--remote-debugging-port=9333", "--inspect=9229"])).toEqual([
    "--",
    "--remote-debugging-port=9333",
    "--inspect=9229",
  ])
})

test("adds nothing when the launcher is given no extra arguments", () => {
  expect(electronArgs([])).toEqual([])
})
