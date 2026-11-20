import { describe, expect, test } from "bun:test"
import { parsePatch, projectFileActivity, type FileActivityTool } from "./file-activity-model"
import { changedFileLabel, diffAvailability, responseChanges } from "./response-changes-model"

const patch = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,2 +1,3 @@", " const a = 1", "-const b = 2", "+const b = 3", "+const c = 4"].join("\n")

const tool = (name: string, input: Record<string, unknown>, status: FileActivityTool["status"] = "completed"): FileActivityTool => ({
  name,
  input,
  status,
})

describe("responseChanges", () => {
  test("a response's changed files become the panel's list with its totals", () => {
    const changes = responseChanges(
      projectFileActivity(
        [tool("edit", { path: "src/a.ts" }), tool("write", { path: "src/b.ts" })],
        [
          { file: "src/a.ts", additions: 2, deletions: 1, status: "modified", patch } as never,
          { file: "src/b.ts", additions: 5, deletions: 0, status: "added", patch } as never,
        ],
      ),
    )

    expect(changes.files.map((file) => file.path)).toEqual(["src/a.ts", "src/b.ts"])
    expect(changes).toMatchObject({ additions: 7, deletions: 1 })
  })

  test("a response that only read files has nothing to show", () => {
    const changes = responseChanges(projectFileActivity([tool("read", { path: "README.md" })], undefined))

    expect(changes.files).toHaveLength(0)
    expect(changes.additions).toBe(0)
  })

  test("repeated edits of one file stay one entry with the recorded patch", () => {
    const changes = responseChanges(
      projectFileActivity(
        [
          tool("edit", { path: "src/a.ts" }),
          tool("edit", { path: "src/a.ts" }),
        ],
        [{ file: "src/a.ts", additions: 2, deletions: 1, status: "modified", patch } as never],
      ),
    )

    expect(changes.files).toHaveLength(1)
    expect(changes.files[0]?.patch).toBe(patch)
  })

  test("a changed file with no recorded patch is reported as unavailable, never rebuilt from content", () => {
    const changes = responseChanges(
      projectFileActivity(
        [tool("edit", { path: "src/a.ts" })],
        [{ file: "src/a.ts", additions: 1, deletions: 1, status: "modified" } as never],
      ),
    )

    expect(diffAvailability(changes.files[0]!)).toBe("unavailable")
  })

  test("a binary patch is its own state", () => {
    const changes = responseChanges(
      projectFileActivity(
        [tool("edit", { path: "logo.png" })],
        [
          {
            file: "logo.png",
            additions: 0,
            deletions: 0,
            status: "modified",
            patch: "Binary files a/logo.png and b/logo.png differ",
          } as never,
        ],
      ),
    )

    expect(diffAvailability(changes.files[0]!)).toBe("binary")
  })

  test("a recorded textual patch is available and parses to hunks", () => {
    const changes = responseChanges(
      projectFileActivity([tool("edit", { path: "src/a.ts" })], [
        { file: "src/a.ts", additions: 2, deletions: 1, status: "modified", patch } as never,
      ]),
    )

    expect(diffAvailability(changes.files[0]!)).toBe("recorded")
    expect(parsePatch(patch)).toHaveLength(1)
  })

  test("deleted files keep their deletion status in the panel", () => {
    const changes = responseChanges(
      projectFileActivity([tool("patch", {})], [
        { file: "src/old.ts", additions: 0, deletions: 9, status: "deleted", patch: "" } as never,
      ]),
    )

    expect(changes.files[0]).toMatchObject({ path: "src/old.ts", status: "deleted", deletions: 9 })
  })
})

describe("changedFileLabel", () => {
  test("uses the singular for one file", () => {
    expect(changedFileLabel(1)).toBe("1 file changed")
    expect(changedFileLabel(3)).toBe("3 files changed")
  })
})
