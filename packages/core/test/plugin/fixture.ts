import { Agent } from "@openbots/core/agent"
import { AISDK } from "@openbots/core/aisdk"
import { CliAgent } from "@openbots/core/cli-agent"
import { Command } from "@openbots/core/command"
import { Config } from "@openbots/core/config"
import { Credential } from "@openbots/core/credential"
import { Database } from "@openbots/core/database/database"
import { FileAccess } from "@openbots/core/file-access"
import { LayerNodePlatform } from "@openbots/util/effect/app-node-platform"
import { AppProcess } from "@openbots/util/process"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { FileSystem } from "@openbots/core/filesystem"
import { FSUtil } from "@openbots/util/fs-util"
import { Form } from "@openbots/core/form"
import { Generate } from "@openbots/core/generate"
import { Integration } from "@openbots/core/integration"
import { Job } from "@openbots/core/job"
import { KV } from "@openbots/core/kv"
import { Location } from "@openbots/core/location"
import { ManagedPolicy } from "@openbots/core/managed-policy"
import { Mcp } from "@openbots/core/mcp/index"
import { Model } from "@openbots/core/model"
import { Npm } from "@openbots/util/npm"
import { Plugin } from "@openbots/core/plugin"
import { PluginManagement } from "@openbots/core/plugin/management"
import { PluginHooks } from "@openbots/core/plugin/hooks"
import { Provider } from "@openbots/core/provider"
import { Session } from "@openbots/core/session"
import { SubagentJob } from "@openbots/core/session/subagent-job"
import { TaskStore } from "@openbots/core/session/task-store"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { PersistentPty } from "@openbots/core/persistent-pty"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Permission } from "@openbots/core/permission"
import { Reference } from "@openbots/core/reference"
import { Rpc } from "@openbots/core/rpc"
import { Skill } from "@openbots/core/skill"
import { SkillDiscovery } from "@openbots/core/skill/discovery"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { Tool } from "@openbots/core/tool"
import { Vcs } from "@openbots/core/vcs"
import { WebSearch } from "@openbots/core/websearch"
import { Worktree } from "@openbots/core/worktree"
import { WorktreeStrategies } from "@openbots/core/worktree/strategies"
import { Effect, Layer } from "effect"
import { tempLocationLayer } from "../fixture/location"
import { emptyMcpLayer } from "../fixture/mcp"

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: (name) => Effect.succeed({ directory: "", name }),
    resolve: (name) => Effect.succeed({ directory: "", name }),
    manifest: () => Effect.succeed({}),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory: "", name }),
    which: () => Effect.undefined,
  }),
)

const generateLayer = Layer.succeed(Generate.Service, Generate.Service.of({ text: () => Effect.succeed("") }))

const configLayer = Config.testLayer()

const cliAgentLayer = Layer.mock(CliAgent.Service, { model: () => Effect.die("unused") })

const permissionLayer = Layer.succeed(
  Permission.Service,
  Permission.Service.of({
    close: Effect.void,
    ask: (input) => Effect.succeed({ id: input.id ?? Permission.ID.create(), effect: "ask" }),
    assert: () => Effect.void,
    reply: () => Effect.void,
    get: () => Effect.succeed(undefined),
    forSession: () => Effect.succeed([]),
    list: () => Effect.succeed([]),
  }),
)

export const makePluginTestLayer = (permission = permissionLayer) =>
  AppNodeBuilder.build(
    LayerNode.group([
      AppProcess.node,
      FileSystem.node,
      FSUtil.node,
      Location.node,
      Npm.node,
      Credential.node,
      Config.node,
      Database.node,
      FileAccess.node,
      Bus.node,
      Form.node,
      Generate.node,
      LayerNodePlatform.httpClient,
      Plugin.node,
      PluginManagement.node,
      Agent.node,
      AISDK.node,
      Provider.node,
      Model.node,
      Command.node,
      Integration.node,
      KV.node,
      ManagedPolicy.node,
      Mcp.node,
      Session.node,
      Job.node,
      SubagentJob.node,
      TaskStore.node,
      WorkspaceGate.node,
      PersistentPty.node,
      LocationServiceMap.node,
      Permission.node,
      PluginHooks.node,
      Reference.node,
      Rpc.node,
      Skill.node,
      SkillDiscovery.node,
      Tool.node,
      Vcs.node,
      Watcher.node,
      WebSearch.node,
      Worktree.node,
      WorktreeStrategies.node,
    ]),
    [
      Location.node.replace(tempLocationLayer),
      Npm.node.replace(npmLayer),
      Config.node.replace(configLayer),
      Mcp.node.replace(emptyMcpLayer),
      Generate.node.replace(generateLayer),
      Permission.node.replace(permission),
    ],
  ).pipe(Layer.provideMerge(configLayer), Layer.merge(cliAgentLayer))

export const PluginTestLayer = makePluginTestLayer()
