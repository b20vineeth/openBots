import type { useServerSDK } from "@/runtime/server/client"

type SDK = ReturnType<typeof useServerSDK>

export type AgentRow = Awaited<ReturnType<SDK["api"]["agent"]["managed"]>>[number]
export type AgentHistoryRow = Awaited<ReturnType<SDK["api"]["agent"]["history"]>>[number]
export type AgentScope = "global" | "project"

/** The editable fields Agent Management owns; the server validates them before writing. */
export type AgentDraft = {
  readonly description?: string
  readonly mode: "subagent" | "primary" | "all"
  readonly system?: string
  readonly hidden?: boolean
  readonly color?: string
  readonly steps?: number
  readonly routing?: {
    readonly mode: "automatic" | "preferred" | "fixed"
    readonly preferred?: { readonly providerID: string; readonly id: string; readonly variant?: string }
    readonly allowProviders?: ReadonlyArray<string>
    readonly denyProviders?: ReadonlyArray<string>
    readonly requireTools?: boolean
    readonly requireInput?: ReadonlyArray<string>
    readonly minContext?: number
    readonly maxInputCostPerMillionTokens?: number
  }
  readonly permissions?: ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
  readonly icon?: string
  readonly capabilities?: ReadonlyArray<string>
  readonly tools?: ReadonlyArray<string>
  readonly skills?: ReadonlyArray<string>
  readonly delegation?: {
    readonly maxDepth?: number
    readonly allow?: ReadonlyArray<string>
    readonly auto?: boolean
  }
}

export type AgentSave = {
  readonly id: string
  readonly scope: AgentScope
  readonly draft: AgentDraft
  readonly revision?: string
}
