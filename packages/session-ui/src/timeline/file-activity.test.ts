import { describe, expect, test } from "bun:test"
import { fileActivityCounts, projectFileActivity, type FileActivityTool } from "./file-activity-model"

const tool = (name: string, input: Record<string, unknown>, status: FileActivityTool["status"] = "completed"): FileActivityTool => ({
  name,
  input,
  status,
})

describe("projectFileActivity", () => {
  test("counts a changed file once and keeps its real diff counts", () => {
    const activity = projectFileActivity(
      [
        tool("write", { path: "src/new.ts" }, "error"),
        tool("edit", { path: "src/app.ts" }),
      ],
      [{ file: "src/app.ts", additions: 4, deletions: 2, status: "modified", patch: "" } as never],
    )

    // The failed write recorded no change, so it stays evidence rather than a changed file.
    expect(fileActivityCounts(activity)).toEqual({ changed: 1, analyzed: 1, all: 2 })
    expect(activity.analyzed[0]).toMatchObject({ path: "src/new.ts", failed: true })
    expect(activity.changed[0]).toMatchObject({
      path: "src/app.ts",
      status: "modified",
      additions: 4,
      deletions: 2,
      operations: 1,
      failed: false,
    })
  })

  test("a write without diff metadata counts the lines it actually wrote", () => {
    const activity = projectFileActivity(
      [tool("write", { path: "src/new.ts", content: "one\ntwo\nthree\n" })],
      undefined,
    )

    expect(activity.changed[0]).toMatchObject({ path: "src/new.ts", status: "added", additions: 3, deletions: 0 })
  })

  test("the same path read and edited is one file in All and stays out of Analyzed", () => {
    const activity = projectFileActivity(
      [tool("read", { path: "src/app.ts", offset: 20, limit: 10 }), tool("edit", { path: "src/app.ts" })],
      [{ file: "src/app.ts", additions: 1, deletions: 1, status: "modified", patch: "" } as never],
    )

    expect(fileActivityCounts(activity)).toEqual({ changed: 1, analyzed: 0, all: 1 })
    expect(activity.changed[0]?.ranges).toEqual([{ start: 20, end: 29 }])
    expect(activity.changed[0]?.tools).toEqual(["read", "edit"])
  })

  test("analyzed files keep the inspected range and their tool evidence", () => {
    const activity = projectFileActivity(
      [tool("read", { path: "README.md", offset: 5, limit: 15 }), tool("grep", { pattern: "release", path: "README.md" })],
      undefined,
    )

    expect(fileActivityCounts(activity)).toEqual({ changed: 0, analyzed: 1, all: 1 })
    expect(activity.analyzed[0]).toMatchObject({
      path: "README.md",
      status: "analyzed",
      operations: 2,
      tools: ["read", "grep"],
      ranges: [{ start: 5, end: 19 }],
    })
  })

  test("patch metadata lists every touched file with its own status", () => {
    const activity = projectFileActivity(
      [
        {
          name: "patch",
          input: {},
          status: "completed",
          files: [
            { file: "src/a.ts", additions: 2, deletions: 0, status: "added" },
            { file: "src/old.ts", additions: 0, deletions: 9, status: "deleted" },
          ],
        },
      ],
      undefined,
    )

    expect(activity.changed.map((file) => [file.path, file.status])).toEqual([
      ["src/a.ts", "added"],
      ["src/old.ts", "deleted"],
    ])
  })

  test("a failed read is evidence, and a failed edit with no change stays analyzed", () => {
    const activity = projectFileActivity(
      [tool("read", { path: "src/missing.ts" }, "error"), tool("edit", { path: "src/locked.ts" }, "error")],
      undefined,
    )

    expect(activity.changed).toHaveLength(0)
    expect(activity.analyzed.map((file) => [file.path, file.failed])).toEqual([
      ["src/locked.ts", true],
      ["src/missing.ts", true],
    ])
  })

  test("directories and glob patterns are not files", () => {
    const activity = projectFileActivity([tool("glob", { pattern: "src/**/*.ts" })], undefined)

    expect(activity.all).toHaveLength(0)
    expect(activity.operations).toBe(0)
  })
})
