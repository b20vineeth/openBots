# WP-26: Agent Activity Event & Projection Model

**Status:** ARCHITECTURE SPECIFICATION (READ-ONLY AUDIT STAGE WP-26.01)  
**Package:** `WP-26` (Inline Agent Activity Timeline)  
**Document Location:** `d:\app\proj\openbots-dev\doc\fix\planning\WP-26-EVENT-MODEL.md`

---

## 1. Domain Event Mapping to Activity Model

OpenBots Core records durable facts using typed Effect events. Rather than creating a secondary, conflicting persistence store, the Codex-style activity timeline is derived through a reactive projection over existing durable messages and ephemeral runtime streams.

### 1.1 Source Event Mapping Table

| Runtime Event | Source Location | Activity Model Transition | Resulting Activity Status |
| :--- | :--- | :--- | :--- |
| `session.step.started` | [`packages/schema/src/session-event.ts#L349`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L349) | Open or expand an active `TurnActivity` block | `RUNNING` |
| `session.tool.called` | [`packages/schema/src/session-event.ts#L524`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L524) | Append new `ActivityRow` with tool name & arguments | `RUNNING` |
| `session.tool.progress`| [`packages/schema/src/session-event.ts#L537`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L537) | Update ephemeral progress subtitle / progress percentage | `RUNNING` |
| `session.tool.success` | [`packages/schema/src/session-event.ts#L547`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L547) | Attach outputs/diffs, compute elapsed duration | `COMPLETED` |
| `session.tool.failed`  | [`packages/schema/src/session-event.ts#L568`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L568) | Attach structured error message & exit code | `FAILED` |
| `session.execution.interrupted` | [`packages/schema/src/session-event.ts#L270`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L270) | Halt running rows; mark interrupted | `CANCELLED` |
| `session.step.ended`   | [`packages/schema/src/session-event.ts#L372`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L372) | Finalize turn summary rollup (token & cost totals) | `COMPLETED` |

---

## 2. Activity Data Structures (TypeScript / Effect Schema)

```ts
export type ActivityStatus = "running" | "completed" | "failed" | "cancelled"

export type ActivityKind = 
  | "file_edit"     // edit, write, patch
  | "file_read"     // read, glob, grep
  | "command"       // shell execution
  | "mcp_tool"      // external MCP tools
  | "subagent"      // nested child agent delegation
  | "generic_tool"  // other built-in tools

export interface ActivityItem {
  id: string                     // Matches tool call ID
  messageID: string              // Assistant message container
  kind: ActivityKind
  name: string                   // e.g. "edit", "shell", "grep"
  title: string                  // Human-readable summary: "Edited src/app.tsx"
  subtitle?: string              // Secondary line: "+24 -6 lines" or "exit code 0"
  status: ActivityStatus
  startedAt: number              // Epoch millis
  completedAt?: number           // Epoch millis
  error?: {
    message: string
    code?: string
  }
  // Lazy-loaded or bounded payload
  details?: {
    type: "diff"
    file: string
    patch?: string
  } | {
    type: "shell"
    command: string
    outputTail?: string          // Max 64 KB
    exitCode?: number
  } | {
    type: "params"
    input: Record<string, unknown>
    output?: unknown
  }
}

export interface ActivityGroup {
  id: string                     // e.g. "group_msg_123_turn_1"
  assistantMessageID: string
  turnIndex: number
  status: ActivityStatus
  items: ActivityItem[]
  summaryRollup: string          // e.g. "Edited 3 files, ran 2 commands"
  totalDurationMs: number
  isExpandedDefault: boolean
}
```

---

## 3. Grouping & Coalescing Rules

To eliminate chat visual clutter, sequential tool executions within an assistant turn are grouped using the following deterministic rules:

1. **Consecutive Read Operations:**
   - Multiple `read`, `grep`, and `glob` calls occurring sequentially coalesce into a single "Explored Codebase" group row.
   - Subtitle displays: `Read 5 files in packages/core`.
2. **File Modifications:**
   - Multiple edits to the same file merge into one unified entry reflecting cumulative diffs (`+42 -12`).
   - Group header displays: `Edited 3 files: index.ts, utils.ts, types.ts`.
3. **Command Executions:**
   - Shell commands display the primary executable and first argument: `Ran bun test`.
   - Subsequent test runs coalesce into sequential sub-items with clear pass/fail status markers.
4. **Final Execution Summary:**
   - When an assistant turn concludes, a compact summary footer is generated:
     `3 files edited, 1 command run (passed in 2.1s)`

---

## 4. Replay & Persistence Guarantees

- **No Schema Migrations Required:** Because all fields are derived from the durable `SessionMessageAssistant` and `AssistantTool` tables, existing sessions loaded from disk automatically project into this clean activity timeline on replay.
- **Offline / Historical Replay:** Historical messages display final `completed` or `failed` states with exact stored durations and diffs without making network requests.
- **Live Stream Resiliency:** If OpenBots is refreshed or restarted mid-execution, startup recovery transitions incomplete running rows to `interrupted` or `failed` based on the durable session claim status.
