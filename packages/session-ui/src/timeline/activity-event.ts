export type ActivityStatus = "running" | "completed" | "failed" | "cancelled"

export type ActivityKind =
  | "file_edit"     // edit, write, patch
  | "file_read"     // read, glob, grep
  | "command"       // shell execution
  | "search"        // websearch, codebase search
  | "browser"       // browser actions
  | "mcp"           // mcp tool or resource
  | "subagent"      // child agent
  | "generic_tool"  // other built-in tools

export interface ActivityToolCall {
  readonly id: string
  readonly name: string
  readonly input: Record<string, unknown>
  readonly status: ActivityStatus
  readonly output?: unknown
  readonly error?: string
  readonly startedAt: number
  readonly completedAt?: number
}

export type ActivityDetail =
  | {
      readonly type: "diff"
      readonly file: string
      readonly patch?: string
      readonly additions?: number
      readonly deletions?: number
    }
  | {
      readonly type: "command"
      readonly command: string
      readonly outputTail?: string
      readonly exitCode?: number
    }
  | {
      readonly type: "read"
      readonly files: readonly string[]
    }
  | {
      readonly type: "generic"
      readonly input: Record<string, unknown>
      readonly output?: unknown
    }

export interface ActivityItem {
  readonly id: string
  readonly messageID: string
  readonly kind: ActivityKind
  readonly name: string
  readonly title: string
  readonly subtitle?: string
  readonly status: ActivityStatus
  readonly startedAt: number
  readonly completedAt?: number
  readonly durationMs?: number
  readonly error?: {
    readonly message: string
    readonly code?: string
  }
  readonly details?: ActivityDetail
}

export interface ActivitySummary {
  readonly filesEdited: number
  readonly filesRead: number
  readonly commandsRun: number
  readonly totalDurationMs: number
  readonly text: string
}

export interface ActivityGroup {
  readonly id: string
  readonly assistantMessageID: string
  readonly turnIndex: number
  readonly status: ActivityStatus
  readonly items: readonly ActivityItem[]
  readonly summary: ActivitySummary
  readonly startedAt: number
  readonly completedAt?: number
  readonly isExpandedDefault: boolean
}

export interface ActivityProjection {
  readonly groups: readonly ActivityGroup[]
  readonly activeGroup?: ActivityGroup
  readonly totalActivities: number
}
