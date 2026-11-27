import { describe, expect, test } from "bun:test"
import type { PermissionRequest } from "@openbots/client/promise"
import {
  describeOperation,
  operationPermanent,
  operationTitle,
  operationWarning,
  permissionReply,
  permissionStatus,
  type InlinePermissionEntry,
} from "./inline-permission-details"

const request = (input: {
  resources?: string[]
  critical?: string[]
}): PermissionRequest => ({
  id: "per_1",
  sessionID: "ses_1",
  action: "shell",
  resources: input.resources ?? ["rm -rf ./test-data"],
  metadata: input.critical === undefined ? undefined : { critical: input.critical },
  source: { type: "tool", messageID: "msg_1", id: "call_1" },
})

const entry = (input: Partial<InlinePermissionEntry>): InlinePermissionEntry => ({
  request: request({ critical: ["folder_delete"] }),
  pending: true,
  ...input,
})

describe("describeOperation", () => {
  test("names a folder delete and the path it removes", () => {
    const operation = describeOperation(request({ critical: ["folder_delete", "file_delete"] }), {
      command: "rm -rf ./test-data",
    })

    expect(operation?.category).toBe("folder_delete")
    expect(operation?.target).toBe("./test-data")
    expect(operation?.command).toBe("rm -rf ./test-data")
    expect(operationPermanent(operation!.category)).toBe(true)
  })

  test("the most consequential category names the operation", () => {
    const operation = describeOperation(request({ critical: ["file_delete", "bulk_delete", "project_worktree_delete"] }), {
      command: "rm -rf .",
    })

    expect(operation?.category).toBe("project_worktree_delete")
  })

  test("a git target skips the subcommand", () => {
    const operation = describeOperation(request({ critical: ["file_delete"] }), {
      command: "git clean -fd ./build ./dist",
    })

    expect(operation?.target).toBe("./build, ./dist")
  })

  test("a file tool reports the path it writes", () => {
    const operation = describeOperation(request({ critical: ["sensitive_overwrite"] }), { path: ".env" })

    expect(operation?.category).toBe("sensitive_overwrite")
    expect(operation?.target).toBe(".env")
    expect(operation?.command).toBeUndefined()
  })

  test("a request the backend did not classify has no operation to describe", () => {
    expect(describeOperation(request({}), { command: "npm install" })).toBeUndefined()
    expect(describeOperation(request({ critical: ["not_a_category"] }), { command: "rm -rf build" })).toBeUndefined()
  })

  test("every category has a title and a warning", () => {
    for (const category of [
      "file_delete",
      "folder_delete",
      "bulk_delete",
      "sensitive_overwrite",
      "destructive_git",
      "destructive_shell",
      "database_change",
      "project_worktree_delete",
      "mcp_operation",
      "external_cli_operation",
      "browser_action",
      "security_credential_change",
    ] as const) {
      expect(operationTitle(category)).toBe(`session.permission.inline.title.${category}`)
      expect(operationWarning(category)).toBe(`session.permission.inline.warning.${category}`)
    }
  })
})

describe("permissionReply", () => {
  test("only an approval grants this request", () => {
    expect(permissionReply("allow")).toBe("once")
    expect(permissionReply("always")).toBe("always")
    expect(permissionReply("deny")).toBe("reject")
    // Cancelling refuses the request in the backend's terms: nothing here can grant permission.
    expect(permissionReply("cancel")).toBe("reject")
  })
})

describe("permissionStatus", () => {
  test("waits while the request is pending", () => {
    expect(permissionStatus(entry({}), { status: "running" })).toBe("pending")
  })

  test("reports the decision before the request leaves the pending list", () => {
    expect(permissionStatus(entry({ decision: "allow" }), { status: "running" })).toBe("approved")
    expect(permissionStatus(entry({ decision: "always" }), { status: "running" })).toBe("approved")
    expect(permissionStatus(entry({ decision: "deny" }), { status: "running" })).toBe("denied")
    expect(permissionStatus(entry({ decision: "cancel" }), { status: "running" })).toBe("cancelled")
  })

  test("separates approval from the execution that follows it", () => {
    expect(permissionStatus(entry({ pending: false, decision: "allow" }), { status: "running" })).toBe("executing")
    // The card keeps reporting the human decision after the tool finishes; only a failure overrides it.
    expect(permissionStatus(entry({ pending: false, decision: "allow" }), { status: "completed" })).toBe("approved")
    expect(permissionStatus(entry({ pending: false, decision: "allow" }), { status: "error" })).toBe("failed")
    expect(permissionStatus(entry({ pending: false, decision: "allow" }), { error: "exit 1" })).toBe("failed")
  })

  test("a request answered elsewhere expires instead of waiting forever", () => {
    expect(permissionStatus(entry({ pending: false }), { status: "running" })).toBe("expired")
  })

  test("a denial stays denied after the request is gone", () => {
    expect(permissionStatus(entry({ pending: false, decision: "deny" }), { status: "error" })).toBe("denied")
    expect(permissionStatus(entry({ pending: false, decision: "cancel" }), { status: "error" })).toBe("cancelled")
  })
})
