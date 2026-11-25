import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import {
  directoryBytes,
  planTemporaryCleanup,
  referencedByRunningProcess,
  removeTemporaryDirectories,
} from "../src/resource-cleanup"

const fixtures: string[] = []

const fixture = () => {
  const root = mkdtempSync(path.join(tmpdir(), "openbots-cleanup-test-"))
  fixtures.push(root)
  return root
}

afterEach(() => {
  for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe("cleanup ownership", () => {
  test("classifies by containment, age and live references", () => {
    const root = fixture()
    const stale = path.join(root, "openbots-stale")
    const recent = path.join(root, "openbots-recent")
    const active = path.join(root, "openbots-active")
    const foreign = path.join(path.dirname(root), "openbots-elsewhere")
    const plan = planTemporaryCleanup({
      root,
      entries: [
        { path: stale, ageHours: 48 },
        { path: recent, ageHours: 2 },
        { path: active, ageHours: 48 },
        { path: foreign, ageHours: 48 },
      ],
      processes: [{ pid: 1, name: "openbots.exe", command: `"openbots.exe" serve --profile ${active}` }],
    })
    expect(plan.removable.map((entry) => entry.path)).toEqual([stale])
    expect(plan.recent.map((entry) => entry.path)).toEqual([recent])
    expect(plan.active.map((entry) => entry.path)).toEqual([active])
    expect(plan.foreign.map((entry) => entry.path)).toEqual([foreign])
  })

  test("never treats a filesystem root as a temporary root", () => {
    const root = path.parse(process.cwd()).root
    expect(() => planTemporaryCleanup({ root, entries: [], processes: [] })).toThrow(/filesystem root/)
  })

  test("folds separators and case when matching a running process", () => {
    const target = path.join(tmpdir(), "openbots-Profile-ABC")
    expect(
      referencedByRunningProcess(target, [
        { pid: 7, name: "electron.exe", command: `electron.exe --user-data-dir="${target.replaceAll("\\", "/")}"` },
      ]),
    ).toBe(true)
    expect(referencedByRunningProcess(target, [{ pid: 7, name: "bun.exe", command: "bun test" }])).toBe(false)
  })

  test("removes only the removable bucket and reports the bytes it recovered", () => {
    const root = fixture()
    const stale = path.join(root, "openbots-stale")
    const recent = path.join(root, "openbots-recent")
    mkdirSync(stale, { recursive: true })
    mkdirSync(recent, { recursive: true })
    writeFileSync(path.join(stale, "payload.bin"), Buffer.alloc(2048))
    writeFileSync(path.join(recent, "payload.bin"), Buffer.alloc(1024))
    const plan = planTemporaryCleanup({
      root,
      entries: [
        { path: stale, ageHours: 48 },
        { path: recent, ageHours: 1 },
      ],
      processes: [],
    })
    expect(directoryBytes(stale)).toBe(2048)
    const result = removeTemporaryDirectories(plan)
    expect(result.removed.map((entry) => entry.path)).toEqual([stale])
    expect(result.bytes).toBe(2048)
    expect(result.failed).toEqual([])
    expect(Bun.file(path.join(recent, "payload.bin")).size).toBe(1024)
  })

  test("removes nothing when every directory is still owned", () => {
    const root = fixture()
    const active = path.join(root, "openbots-active")
    mkdirSync(active, { recursive: true })
    const plan = planTemporaryCleanup({
      root,
      entries: [{ path: active, ageHours: 96 }],
      processes: [{ pid: 2, name: "bun.exe", command: `bun run --cwd ${active} serve` }],
    })
    const result = removeTemporaryDirectories(plan)
    expect(result.removed).toEqual([])
    expect(existsSync(active)).toBe(true)
  })
})
