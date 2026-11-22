import { describe, expect, test } from "bun:test"
import {
  addedCode,
  fileActivityCounts,
  fileActivityEvidence,
  fileActivityTotals,
  parsePatch,
  projectFileActivity,
  type FileActivityTool,
} from "./file-activity-model"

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

  test("totals count only recorded changes, never a file that was only read", () => {
    const activity = projectFileActivity(
      [
        tool("read", { path: "src/read.ts" }),
        tool("edit", { path: "src/a.ts" }),
        tool("write", { path: "src/b.ts" }),
      ],
      [
        { file: "src/a.ts", additions: 4, deletions: 2, status: "modified", patch: "" } as never,
        { file: "src/b.ts", additions: 7, deletions: 0, status: "added", patch: "" } as never,
      ],
    )

    expect(fileActivityTotals(activity)).toEqual({ additions: 11, deletions: 2 })
  })

  test("a recorded diff keeps its patch for the inline viewer", () => {
    const patch = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,2 +1,2 @@", "-const a = 1", "+const a = 2", " const b = 3"].join(
      "\n",
    )
    const activity = projectFileActivity(
      [tool("edit", { path: "src/a.ts" })],
      [{ file: "src/a.ts", additions: 1, deletions: 1, status: "modified", patch } as never],
    )

    expect(activity.changed[0]?.patch).toBe(patch)
  })

  test("tool metadata carries a patch when no turn diff loaded", () => {
    const patch = "@@ -1 +1 @@\n-old\n+new"
    const activity = projectFileActivity(
      [
        {
          name: "edit",
          input: { path: "src/a.ts" },
          status: "completed",
          files: [{ file: "src/a.ts", additions: 1, deletions: 1, status: "modified", patch }],
        },
      ],
      undefined,
    )

    expect(activity.changed[0]?.patch).toBe(patch)
  })

  test("a script's generated artifacts are changed files, not analyzed inputs", () => {
    const activity = projectFileActivity(
      [
        {
          name: "script_execute",
          input: { language: "python", purpose: "generate the report" },
          status: "completed",
          files: [{ file: "acceptance-artifact.txt" }],
        },
      ],
      undefined,
    )

    expect(fileActivityCounts(activity)).toEqual({ changed: 1, analyzed: 0, all: 1 })
    expect(activity.changed[0]).toMatchObject({
      path: "acceptance-artifact.txt",
      status: "modified",
      tools: ["script_execute"],
      failed: false,
    })
  })

  test("repeated edits of one file stay one changed entry", () => {
    const activity = projectFileActivity(
      [tool("edit", { path: "src/a.ts", oldString: "one", newString: "two" }), tool("edit", { path: "src/a.ts", oldString: "two", newString: "three" })],
      undefined,
    )

    expect(fileActivityCounts(activity)).toEqual({ changed: 1, analyzed: 0, all: 1 })
    expect(activity.changed[0]?.operations).toBe(2)
  })
})

describe("parsePatch", () => {
  test("numbers added, removed and context lines from the hunk header", () => {
    const hunks = parsePatch(
      [
        "diff --git a/src/a.ts b/src/a.ts",
        "index 111..222 100644",
        "--- a/src/a.ts",
        "+++ b/src/a.ts",
        "@@ -10,3 +10,4 @@ export function run() {",
        " const a = 1",
        "-const b = 2",
        "+const b = 3",
        "+const c = 4",
        " const d = 5",
      ].join("\n"),
    )

    expect(hunks).toHaveLength(1)
    expect(hunks[0]?.lines.map((line) => [line.kind, line.oldNumber, line.newNumber])).toEqual([
      ["context", 10, 10],
      ["remove", 11, undefined],
      ["add", undefined, 11],
      ["add", undefined, 12],
      ["context", 12, 13],
    ])
  })

  test("a binary patch has no textual hunks to show", () => {
    expect(parsePatch("Binary files a/logo.png and b/logo.png differ")).toEqual([])
  })

  test("a patch without hunks yields nothing rather than invented lines", () => {
    expect(parsePatch("--- a/empty.ts\n+++ b/empty.ts")).toEqual([])
  })
})

describe("addedCode", () => {
  test("copies only the lines the change adds", () => {
    const hunks = parsePatch("@@ -1,1 +1,2 @@\n-const a = 1\n+const a = 2\n+const b = 3")

    expect(addedCode(hunks)).toBe("const a = 2\nconst b = 3\n")
  })
})

describe("fileActivityEvidence", () => {
  test("describes recorded statuses and reads without claiming intent", () => {
    const activity = projectFileActivity(
      [
        tool("write", { path: "src/new.ts" }),
        tool("edit", { path: "src/a.ts" }),
        tool("read", { path: "src/read.ts" }),
      ],
      [
        { file: "src/new.ts", additions: 1, deletions: 0, status: "added", patch: "" } as never,
        { file: "src/a.ts", additions: 1, deletions: 1, status: "modified", patch: "" } as never,
      ],
    )

    expect(fileActivityEvidence(activity)).toBe("Created 1 file, modified 1 file and read 1 more.")
  })

  test("a read-only turn says it only read files", () => {
    const activity = projectFileActivity([tool("read", { path: "a.ts" })], undefined)

    expect(fileActivityEvidence(activity)).toBe("Read 1 file.")
  })
})
