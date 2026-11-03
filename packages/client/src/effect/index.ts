// TODO: Keep additional network capabilities inside Schema and Protocol as the client grows; /effect must never import
// Core or Server. Preserve these datatype exports so internal model reorganizations do not require caller migrations.
import type { Effect } from "effect"
import type { OpenCode } from "./client.js"

export * from "./generated/index"
export { OpenCode } from "./client.js"
export type {
  AgentApi,
  AppApi,
  CommandApi,
  ConfigApi,
  EventApi,
  IntegrationApi,
  ModelApi,
  PluginApi,
  ProviderApi,
  ReferenceApi,
  RpcApi,
  RpcClient,
  WebSearchApi,
  SessionApi,
  SkillApi,
} from "./api.js"
export { Agent } from "@openbots/schema/agent"
export { Command } from "@openbots/schema/command"
export { Config } from "@openbots/schema/config"
export { Credential } from "@openbots/schema/credential"
export { Event } from "@openbots/schema/event"
export { EventLog } from "@openbots/schema/event-log"
export { FileSystem } from "@openbots/schema/filesystem"
export { Form } from "@openbots/schema/form"
export { Integration } from "@openbots/schema/integration"
export { Location } from "@openbots/schema/location"
export { Model } from "@openbots/schema/model"
export { Permission } from "@openbots/schema/permission"
export { PermissionSaved } from "@openbots/schema/permission-saved"
export { Project } from "@openbots/schema/project"
export { Worktree } from "@openbots/schema/worktree"
export { Vcs } from "@openbots/schema/vcs"
export { Provider } from "@openbots/schema/provider"
export { Pty } from "@openbots/schema/pty"
export { Question } from "@openbots/schema/question"
export { Reference } from "@openbots/schema/reference"
export { WebSearch } from "@openbots/schema/websearch"
export { AbsolutePath, RelativePath } from "@openbots/schema/schema"
export { Session } from "@openbots/schema/session"
export { SessionInbox } from "@openbots/schema/session-inbox"
export { SessionMessage } from "@openbots/schema/session-message"
export { Skill } from "@openbots/schema/skill"
export { Prompt } from "@openbots/schema/prompt"
export { PromptInput } from "@openbots/schema/prompt-input"
export type { OpenCodeEvent } from "@openbots/protocol/groups/event"
export type OpenCodeClient = Effect.Success<ReturnType<typeof OpenCode.make>>
// Backwards-compatible aliases for the pre-migration names still used across the workspace.
export { OpenCode as openbots } from "./client.js"
export type { OpenCodeClient as openbotsClient }
export type { OpenCodeEvent as openbotsEvent } from "@openbots/protocol/groups/event"
