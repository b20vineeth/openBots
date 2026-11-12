import { NodeFileSystem } from "@effect/platform-node"
import { compile, emitEffectImported, emitEffectShape, emitPromise, write } from "@openbots/httpapi-codegen"
import { ClientApi, effectOmitEndpoints, groupNames, promiseOmitEndpoints } from "@openbots/protocol/client"
import { Agent } from "@openbots/schema/agent"
import { Command } from "@openbots/schema/command"
import { Config } from "@openbots/schema/config"
import { Cli } from "@openbots/schema/cli"
import { Credential } from "@openbots/schema/credential"
import { Event } from "@openbots/schema/event"
import { EventLog } from "@openbots/schema/event-log"
import { FileDiff } from "@openbots/schema/file-diff"
import { FileSystem } from "@openbots/schema/filesystem"
import { Form } from "@openbots/schema/form"
import { Instruction } from "@openbots/schema/instruction"
import { InstructionEntry } from "@openbots/schema/instruction-entry"
import { Integration } from "@openbots/schema/integration"
import { Knowledge } from "@openbots/schema/knowledge"
import { Location } from "@openbots/schema/location"
import { Mcp } from "@openbots/schema/mcp"
import { Model } from "@openbots/schema/model"
import { Money } from "@openbots/schema/money"
import { Permission } from "@openbots/schema/permission"
import { PermissionAudit } from "@openbots/schema/permission-audit"
import { PermissionSaved } from "@openbots/schema/permission-saved"
import { Plugin } from "@openbots/schema/plugin"
import { Project } from "@openbots/schema/project"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { Worktree } from "@openbots/schema/worktree"
import { AgentAttachment, FileAttachment, Prompt, PromptMention } from "@openbots/schema/prompt"
import { PromptInput } from "@openbots/schema/prompt-input"
import { Provider } from "@openbots/schema/provider"
import { Pty } from "@openbots/schema/pty"
import { PtyTicket } from "@openbots/schema/pty-ticket"
import { Question } from "@openbots/schema/question"
import { Reference } from "@openbots/schema/reference"
import { AbsolutePath, RelativePath } from "@openbots/schema/schema"
import { Schedule } from "@openbots/schema/schedule"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { SessionInbox } from "@openbots/schema/session-inbox"
import { Shell } from "@openbots/schema/shell"
import { Skill } from "@openbots/schema/skill"
import { Snapshot } from "@openbots/schema/snapshot"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskPlanView } from "@openbots/schema/task-plan-view"
import { TaskResult } from "@openbots/schema/task-result"
import { Vcs } from "@openbots/schema/vcs"
import { WebSearch } from "@openbots/schema/websearch"
import { Workspace } from "@openbots/schema/workspace"
import { Effect, Schema } from "effect"
import { fileURLToPath } from "url"

const promiseContract = compile(ClientApi, { groupNames, omitEndpoints: promiseOmitEndpoints })
const effectContract = compile(ClientApi, { groupNames, omitEndpoints: effectOmitEndpoints })
const effectTypeReferences = [
  ...namespaceTypes("Agent", "@openbots/schema/agent", Agent),
  ...namespaceTypes("Command", "@openbots/schema/command", Command),
  ...namespaceTypes("Config", "@openbots/schema/config", Config),
  ...namespaceTypes("Cli", "@openbots/schema/cli", Cli),
  ...namespaceTypes("Credential", "@openbots/schema/credential", Credential),
  ...namespaceTypes("Event", "@openbots/schema/event", Event),
  ...namespaceTypes("EventLog", "@openbots/schema/event-log", EventLog),
  ...namespaceTypes("FileDiff", "@openbots/schema/file-diff", FileDiff),
  ...namespaceTypes("FileSystem", "@openbots/schema/filesystem", FileSystem),
  ...namespaceTypes("Form", "@openbots/schema/form", Form),
  ...namespaceTypes("Instruction", "@openbots/schema/instruction", Instruction),
  ...namespaceTypes("InstructionEntry", "@openbots/schema/instruction-entry", InstructionEntry),
  ...namespaceTypes("Integration", "@openbots/schema/integration", Integration),
  ...namespaceTypes("Knowledge", "@openbots/schema/knowledge", Knowledge),
  typeReference("Location.PublicRef", "@openbots/schema/location", Location.PublicRef),
  typeReference("Location.PublicInfo", "@openbots/schema/location", Location.PublicInfo),
  ...namespaceTypes("Mcp", "@openbots/schema/mcp", Mcp),
  ...namespaceTypes("Model", "@openbots/schema/model", Model),
  ...namespaceTypes("Money", "@openbots/schema/money", Money),
  ...namespaceTypes("Permission", "@openbots/schema/permission", Permission),
  ...namespaceTypes("PermissionAudit", "@openbots/schema/permission-audit", PermissionAudit),
  ...namespaceTypes("PermissionSaved", "@openbots/schema/permission-saved", PermissionSaved),
  ...namespaceTypes("Plugin", "@openbots/schema/plugin", Plugin),
  ...namespaceTypes("Project", "@openbots/schema/project", Project),
  ...namespaceTypes("ProjectV2", "@openbots/schema/project-v2", ProjectV2),
  ...namespaceTypes("Worktree", "@openbots/schema/worktree", Worktree),
  ...namespaceTypes("PromptInput", "@openbots/schema/prompt-input", PromptInput),
  ...namespaceTypes("Provider", "@openbots/schema/provider", Provider),
  ...namespaceTypes("Pty", "@openbots/schema/pty", Pty),
  ...namespaceTypes("PtyTicket", "@openbots/schema/pty-ticket", PtyTicket),
  ...namespaceTypes("Question", "@openbots/schema/question", Question),
  ...namespaceTypes("Reference", "@openbots/schema/reference", Reference),
  ...namespaceTypes("Schedule", "@openbots/schema/schedule", Schedule),
  ...namespaceTypes("Session", "@openbots/schema/session", Session),
  ...namespaceTypes("SessionMessage", "@openbots/schema/session-message", SessionMessage),
  ...namespaceTypes("SessionInbox", "@openbots/schema/session-inbox", SessionInbox),
  ...namespaceTypes("Shell", "@openbots/schema/shell", Shell),
  ...namespaceTypes("Skill", "@openbots/schema/skill", Skill),
  ...namespaceTypes("Snapshot", "@openbots/schema/snapshot", Snapshot),
  ...namespaceTypes("TaskHistory", "@openbots/schema/task-history", TaskHistory),
  ...namespaceTypes("TaskPlan", "@openbots/schema/task-plan", TaskPlan),
  ...namespaceTypes("TaskPlanView", "@openbots/schema/task-plan-view", TaskPlanView),
  ...namespaceTypes("TaskResult", "@openbots/schema/task-result", TaskResult),
  ...namespaceTypes("Vcs", "@openbots/schema/vcs", Vcs),
  ...namespaceTypes("WebSearch", "@openbots/schema/websearch", WebSearch),
  ...namespaceTypes("Workspace", "@openbots/schema/workspace", Workspace),
  typeReference("Prompt", "@openbots/schema/prompt", Prompt),
  typeReference("PromptMention", "@openbots/schema/prompt", PromptMention),
  typeReference("FileAttachment", "@openbots/schema/prompt", FileAttachment),
  typeReference("AgentAttachment", "@openbots/schema/prompt", AgentAttachment),
  typeReference("AbsolutePath", "@openbots/schema/schema", AbsolutePath),
  typeReference("RelativePath", "@openbots/schema/schema", RelativePath),
]

await Effect.runPromise(
  Effect.all(
    [
      write(
        emitPromise(promiseContract, {
          mutableOutputs: true,
        }),
        fileURLToPath(new URL("../src/promise/generated", import.meta.url)),
      ),
      write(
        emitEffectImported(effectContract, {
          module: "../../contract",
          api: "ClientApi",
          shapeModule: "../api/api.js",
        }),
        fileURLToPath(new URL("../src/effect/generated", import.meta.url)),
      ),
      write(
        emitEffectShape(effectContract, {
          typeReferences: effectTypeReferences,
          outputTypes: {
            "event.subscribe": {
              name: "OpenCodeEvent",
              import: 'import type { OpenCodeEvent } from "@openbots/protocol/groups/event"',
            },
          },
        }),
        fileURLToPath(new URL("../src/effect/api", import.meta.url)),
      ),
    ],
    { concurrency: 3, discard: true },
  ).pipe(Effect.provide(NodeFileSystem.layer)),
)

function namespaceTypes(namespace: string, module: string, values: object) {
  return Object.entries(values).flatMap(([name, schema]) =>
    Schema.isSchema(schema) ? [typeReference(`${namespace}.${name}`, module, schema)] : [],
  )
}

function typeReference(name: string, module: string, schema: Schema.Top) {
  return {
    schema,
    name,
    import: `import type { ${name.split(".")[0]} } from ${JSON.stringify(module)}`,
  }
}
