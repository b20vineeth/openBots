import { Layer } from "effect"
import { GenerateHandler } from "./handlers/generate"
import { VoiceHandler } from "./handlers/voice"
import { MessageHandler } from "./handlers/message"
import { ModelHandler } from "./handlers/model"
import { ProviderHandler } from "./handlers/provider"
import { SessionHandler } from "./handlers/session"
import { PermissionHandler } from "./handlers/permission"
import { FileSystemHandler } from "./handlers/fs"
import { FormHandler } from "./handlers/form"
import { CommandHandler } from "./handlers/command"
import { SkillHandler } from "./handlers/skill"
import { RpcHandler } from "./handlers/rpc"
import { EventHandler } from "./handlers/event"
import { AgentHandler } from "./handlers/agent"
import { PluginHandler } from "./handlers/plugin"
import { ServerHandler } from "./handlers/server"
import { DebugHandler } from "./handlers/debug"
import { PtyHandler } from "./handlers/pty"
import { PersistentPtyHandler } from "./handlers/persistent-pty"
import { ShellHandler } from "./handlers/shell"
import { TaskHandler } from "./handlers/task"
import { RequirementHandler } from "./handlers/requirement"
import { ReferenceHandler } from "./handlers/reference"
import { LocationHandler } from "./handlers/location"
import { IntegrationHandler } from "./handlers/integration"
import { WebSearchHandler } from "./handlers/websearch"
import { McpHandler } from "./handlers/mcp"
import { CredentialHandler } from "./handlers/credential"
import { EnvironmentHandler } from "./handlers/environment"
import { ScheduleHandler } from "./handlers/schedule"
import { KnowledgeHandler } from "./handlers/knowledge"
import { ProjectHandler } from "./handlers/project"
import { WorktreeHandler } from "./handlers/worktree"
import { VcsHandler } from "./handlers/vcs"
import { EventFeed } from "./event-feed"
import { MigrationHandler } from "./handlers/migration"
import { NamespaceMigrationHandler } from "./handlers/namespace-migration"
import { ConfigHandler } from "./handlers/config"
import { CliHandler } from "./handlers/cli"
import { CatalogHandler } from "./handlers/catalog"
import { ExtensionHandler } from "./handlers/extension"

export const handlers = Layer.mergeAll(
  ServerHandler,
  DebugHandler,
  MigrationHandler,
  NamespaceMigrationHandler,
  LocationHandler,
  AgentHandler,
  PluginHandler,
  ExtensionHandler,
  SessionHandler,
  MessageHandler,
  ModelHandler,
  GenerateHandler,
  VoiceHandler,
  ProviderHandler,
  IntegrationHandler,
  WebSearchHandler,
  McpHandler,
  CredentialHandler,
  EnvironmentHandler,
  ScheduleHandler,
  KnowledgeHandler,
  ProjectHandler,
  FormHandler,
  PermissionHandler,
  FileSystemHandler,
  CommandHandler,
  SkillHandler,
  RpcHandler,
  EventHandler.pipe(Layer.provide(EventFeed.layer)),
  PtyHandler,
  PersistentPtyHandler,
  ShellHandler,
  TaskHandler,
  RequirementHandler,
  ReferenceHandler,
  WorktreeHandler,
  VcsHandler,
  ConfigHandler,
  CliHandler,
  CatalogHandler,
)
