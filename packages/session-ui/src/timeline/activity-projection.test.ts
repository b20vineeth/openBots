import { describe, expect, it } from "bun:test"
import type { SessionMessageAssistant, ToolContent } from "@openbots/client/promise"
import { projectActivities, redactSensitiveData, truncateTail } from "./activity-projection"

const okContent: [ToolContent, ...ToolContent[]] = [{ type: "text", text: "ok" }]

function mockAssistantMessage(
  id: string,
  content: SessionMessageAssistant["content"],
  completed: boolean = true,
): SessionMessageAssistant {
  return {
    id: id as any,
    type: "assistant",
    agent: "code" as any,
    model: { providerID: "test", modelID: "test" } as any,
    content,
    time: {
      created: 1000,
      completed: completed ? 2500 : undefined,
    },
  }
}

describe("Activity Projection & Event Model", () => {
  it("A. Single tool execution projects correctly", () => {
    const msg = mockAssistantMessage("msg_1", [
      {
        type: "tool",
        id: "call_1",
        name: "edit",
        state: {
          status: "completed",
          input: { path: "src/main.ts", patch: "@@ -1 +1 @@\n-old\n+new" },
          content: okContent,
        },
        time: { created: 1000, completed: 1500 },
      },
    ])

    const projection = projectActivities([msg])
    expect(projection.groups.length).toBe(1)
    expect(projection.totalActivities).toBe(1)
    const item = projection.groups[0].items[0]
    expect(item.name).toBe("edit")
    expect(item.kind).toBe("file_edit")
    expect(item.status).toBe("completed")
    expect(item.title).toBe("Edit src/main.ts")
    expect(item.durationMs).toBe(500)
    expect(item.details?.type).toBe("diff")
  })

  it("B. Multiple sequential tool calls are ordered", () => {
    const msg = mockAssistantMessage("msg_2", [
      {
        type: "tool",
        id: "call_1",
        name: "read",
        state: { status: "completed", input: { path: "src/a.ts" }, content: okContent },
        time: { created: 1000, completed: 1100 },
      },
      {
        type: "tool",
        id: "call_2",
        name: "edit",
        state: { status: "completed", input: { path: "src/a.ts" }, content: okContent },
        time: { created: 1105, completed: 1300 },
      },
    ])

    const projection = projectActivities([msg])
    const items = projection.groups[0].items
    expect(items.length).toBe(2)
    expect(items[0].name).toBe("read")
    expect(items[1].name).toBe("edit")
    expect(projection.groups[0].summary.text).toContain("1 file edited, 1 file read")
  })

  it("C. Concurrent tool calls in the same turn are projected", () => {
    const msg = mockAssistantMessage("msg_3", [
      {
        type: "tool",
        id: "call_c1",
        name: "grep",
        state: { status: "completed", input: { pattern: "test" }, content: okContent },
        time: { created: 1000, completed: 1200 },
      },
      {
        type: "tool",
        id: "call_c2",
        name: "glob",
        state: { status: "completed", input: { pattern: "*.ts" }, content: okContent },
        time: { created: 1000, completed: 1150 },
      },
    ])

    const projection = projectActivities([msg])
    expect(projection.groups[0].items.length).toBe(2)
    expect(projection.groups[0].items.map((i) => i.id)).toEqual(["call_c1", "call_c2"])
  })

  it("D. Streaming tool updates without completion mark status as running", () => {
    const msg = mockAssistantMessage(
      "msg_4",
      [
        {
          type: "tool",
          id: "call_stream",
          name: "shell",
          state: { status: "streaming", input: '{"command":"bun run test"}' },
          time: { created: 1000 },
        },
      ],
      false,
    )

    const projection = projectActivities([msg], { type: "busy" })
    const item = projection.groups[0].items[0]
    expect(item.status).toBe("running")
    expect(projection.groups[0].status).toBe("running")
    expect(projection.groups[0].isExpandedDefault).toBe(true)
  })

  it("E. Deduplicates repeated tool IDs within turn", () => {
    const toolCall = {
      type: "tool" as const,
      id: "call_dup",
      name: "read",
      state: { status: "completed" as const, input: { path: "src/dup.ts" }, content: okContent },
      time: { created: 1000, completed: 1100 },
    }

    const msg = mockAssistantMessage("msg_5", [toolCall, toolCall])
    const projection = projectActivities([msg])
    expect(projection.groups[0].items.length).toBe(1)
  })

  it("F. Missing completion event when session becomes idle is marked cancelled", () => {
    const msg = mockAssistantMessage(
      "msg_6",
      [
        {
          type: "tool",
          id: "call_hang",
          name: "shell",
          state: { status: "running", input: { command: "sleep 100" }, metadata: {} },
          time: { created: 1000 },
        },
      ],
      false,
    )

    const projection = projectActivities([msg], { type: "idle" })
    expect(projection.groups[0].items[0].status).toBe("cancelled")
    expect(projection.groups[0].status).toBe("cancelled")
  })

  it("G. Failed execution captures error details", () => {
    const msg = mockAssistantMessage("msg_7", [
      {
        type: "tool",
        id: "call_err",
        name: "shell",
        state: {
          status: "error",
          input: { command: "nonexistent_cmd" },
          error: { message: "Command not found", type: "exit_1" },
        },
        time: { created: 1000, completed: 1050 },
      },
    ])

    const projection = projectActivities([msg])
    const item = projection.groups[0].items[0]
    expect(item.status).toBe("failed")
    expect(item.error?.message).toBe("Command not found")
    expect(item.error?.code).toBe("exit_1")
    expect(projection.groups[0].status).toBe("failed")
    expect(projection.groups[0].isExpandedDefault).toBe(true)
  })

  it("H. Cancelled execution is marked when aborted", () => {
    const msg = mockAssistantMessage("msg_8", [
      {
        type: "tool",
        id: "call_abort",
        name: "write",
        state: { status: "running", input: { path: "test.txt" }, metadata: {} },
        time: { created: 1000 },
      },
    ])

    const projection = projectActivities([msg], { type: "idle" })
    expect(projection.groups[0].status).toBe("cancelled")
  })

  it("I. Grouped file edits summary rollups", () => {
    const msg = mockAssistantMessage("msg_9", [
      {
        type: "tool",
        id: "call_e1",
        name: "edit",
        state: { status: "completed", input: { path: "a.ts" }, content: okContent },
        time: { created: 1000, completed: 1100 },
      },
      {
        type: "tool",
        id: "call_e2",
        name: "write",
        state: { status: "completed", input: { path: "b.ts" }, content: okContent },
        time: { created: 1100, completed: 1200 },
      },
      {
        type: "tool",
        id: "call_e3",
        name: "patch",
        state: { status: "completed", input: { path: "c.ts" }, content: okContent },
        time: { created: 1200, completed: 1300 },
      },
    ])

    const projection = projectActivities([msg])
    expect(projection.groups[0].summary.filesEdited).toBe(3)
    expect(projection.groups[0].summary.text).toBe("3 files edited")
  })

  it("J. Terminal-output truncation clamps to 64 KB", () => {
    const hugeOutput = "A".repeat(100 * 1024)
    const truncated = truncateTail(hugeOutput, 64 * 1024)
    expect(truncated.length).toBeLessThan(70 * 1024)
    expect(truncated).toContain("[...truncated 36864 bytes...]")
  })

  it("K. Sensitive-data redaction cleans credentials", () => {
    const sensitive = "api_key=sk-1234567890abcdef123456 and token: ghp_123456789012345678901234567890123456"
    const cleaned = redactSensitiveData(sensitive)
    expect(cleaned).not.toContain("sk-1234567890abcdef123456")
    expect(cleaned).not.toContain("ghp_123456789012345678901234567890123456")
    expect(cleaned).toContain("[REDACTED]")
  })

  it("L. No chain-of-thought leakage into activity items", () => {
    const msg = mockAssistantMessage("msg_10", [
      {
        type: "reasoning",
        text: "SECRET MODEL REASONING SCRATCHPAD: Thinking step by step...",
      },
      {
        type: "text",
        text: "Here is the response",
      },
      {
        type: "tool",
        id: "call_t1",
        name: "read",
        state: { status: "completed", input: { path: "safe.txt" }, content: okContent },
        time: { created: 1000, completed: 1100 },
      },
    ])

    const projection = projectActivities([msg])
    expect(projection.groups[0].items.length).toBe(1)
    expect(projection.groups[0].items[0].title).toBe("Read safe.txt")
    const serialized = JSON.stringify(projection)
    expect(serialized).not.toContain("SECRET MODEL REASONING SCRATCHPAD")
  })

  it("M. Stable projection after conversation replay", () => {
    const msg = mockAssistantMessage("msg_11", [
      {
        type: "tool",
        id: "call_replay",
        name: "shell",
        state: { status: "completed", input: { command: "git status" }, content: okContent },
        time: { created: 1000, completed: 1200 },
      },
    ])

    const pass1 = projectActivities([msg])
    const pass2 = projectActivities([msg])
    expect(pass1).toEqual(pass2)
  })

  it("N. Browser and MCP event compatibility", () => {
    const msg = mockAssistantMessage("msg_12", [
      {
        type: "tool",
        id: "call_b1",
        name: "browser",
        state: { status: "completed", input: { action: "navigate", url: "https://example.com" }, content: okContent },
        time: { created: 1000, completed: 1400 },
      },
      {
        type: "tool",
        id: "call_m1",
        name: "mcp_sqlite_query",
        state: { status: "completed", input: { query: "SELECT 1" }, content: okContent },
        time: { created: 1400, completed: 1500 },
      },
    ])

    const projection = projectActivities([msg])
    expect(projection.groups[0].items[0].kind).toBe("browser")
    expect(projection.groups[0].items[0].title).toBe("Browser navigate: https://example.com")
    expect(projection.groups[0].items[1].kind).toBe("mcp")
    expect(projection.groups[0].items[1].title).toBe("MCP: mcp_sqlite_query")
  })
})

