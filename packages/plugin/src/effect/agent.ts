import type { AgentApi } from "@openbots/client/effect/api"
import type { Agent } from "@openbots/schema/agent"
import type { Effect, Types } from "effect"
import type { Transform } from "./registration.js"

export interface AgentEditor {
  list(): readonly Types.DeepMutable<Agent.Info>[]
  get(id: string): Types.DeepMutable<Agent.Info> | undefined
  default(id: string | undefined): void
  update(id: string, update: (agent: Types.DeepMutable<Agent.Info>) => void): void
  origin(id: string, origin: Agent.Origin): void
  remove(id: string): void
}

/** Agent Management is a server settings surface, not part of the plugin SDK. */
type ManagementMethods =
  | "managed"
  | "managedGet"
  | "create"
  | "update"
  | "duplicate"
  | "enable"
  | "disable"
  | "reset"
  | "delete"
  | "history"

export interface AgentDomain extends Omit<AgentApi<unknown>, ManagementMethods> {
  readonly transform: Transform<AgentEditor>
  readonly reload: () => Effect.Effect<void>
}
