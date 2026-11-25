import { ConfigMigration } from "@openbots/core/config/migration"
import { Database } from "@openbots/core/database/database"
import { V1Migration } from "@openbots/core/database/v1-migration"
import { App } from "@openbots/core/app"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Node } from "@openbots/util/effect/app-node"
import { httpClient } from "@openbots/util/effect/app-node-platform"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Bus } from "@openbots/core/bus"
import { CatalogService } from "@openbots/core/catalog"
import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { EventLogger } from "@openbots/core/event-logger"
import { FileSystemSearch } from "@openbots/core/filesystem/search"
import { Credential } from "@openbots/core/credential"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
import { EnvironmentVariables } from "@openbots/core/environment-variables"
import { Schedule } from "@openbots/core/schedule"
import { KnowledgeBase } from "@openbots/core/knowledge-base"
import { Cli } from "@openbots/core/cli"
import { Config } from "@openbots/core/config"
import { PermissionSaved } from "@openbots/core/permission/saved"
import { ProjectApproval } from "@openbots/core/permission/approval"
import { PermissionAudit } from "@openbots/core/permission/audit"
import { PtyTicket } from "@openbots/core/pty/ticket"
import { PersistentPty } from "@openbots/core/persistent-pty"
import { Project } from "@openbots/core/project"
import { ProjectRoots } from "@openbots/core/project-roots"
import { ProjectV2 } from "@openbots/core/project-v2"
import { Worktree } from "@openbots/core/worktree"
import { Session } from "@openbots/core/session"
import { SessionStore } from "@openbots/core/session/store"
import { TaskStore } from "@openbots/core/session/task-store"
import { Instance } from "@openbots/core/instance/service"
import { SessionTransfer } from "@openbots/core/session/transfer"
import { ShellSelect } from "@openbots/core/shell/select"
import { Job } from "@openbots/core/job"
import { TaskProjection } from "@openbots/core/task"
import { Mcp } from "@openbots/core/mcp/index"
import { Global } from "@openbots/util/global"
import { FSUtil } from "@openbots/util/fs-util"
import { InstructionDiscovery } from "@openbots/core/instruction-discovery"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { LocationActivity } from "@openbots/core/location-activity"
import { ModelsDev } from "@openbots/core/models-dev"
import { SessionRestart } from "@openbots/core/session/execution/restart"
import { PluginUpdate } from "@openbots/core/plugin/update"
import { SdkPlugins } from "@openbots/core/plugin/sdk"
import { WellKnown } from "@openbots/core/wellknown"
import { Workspace } from "@openbots/core/workspace"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Context, Effect, Layer, Option } from "effect"
import { Api } from "./api"
import { ServerAuth } from "./auth"
import { CorsConfig } from "./cors"
import { handlers } from "./handlers"
import { authorizationLayer } from "./middleware/authorization"
import { schemaErrorLayer } from "./middleware/schema-error"
import { ServerPairing } from "./pairing"
import { layer } from "./location"
import { formLocationLayer } from "./middleware/form-location"
import { sessionInstanceLayer, sessionLocationLayer } from "./middleware/session-location"
import { ServerInfo } from "./server-info"
import { ScheduleTicker } from "./schedule-ticker"
import type { ServerOptions } from "./options"

const applicationServiceNodes = [
  Global.node,
  FSUtil.node,
  Database.node,
  Bus.node,
  EventLogger.node,
  httpClient,
  Job.node,
  TaskProjection.node,
  TaskStore.node,
  Project.node,
  ProjectV2.node,
  // Exposed to handlers directly: the session move check reads the caller's authorized folder set.
  ProjectRoots.node,
  Project.sweepNode,
  Worktree.node,
  Session.node,
  // Exposed to handlers directly: the Task Center reads stored sessions and execution claims.
  SessionStore.node,
  Instance.node,
  SessionTransfer.node,
  SdkPlugins.node,
  PluginUpdate.node,
  PermissionSaved.node,
  ProjectApproval.node,
  PermissionAudit.node,
  PtyTicket.node,
  PersistentPty.node,
  Credential.node,
  // Listed so `/api/info` can report how credentials are protected without reaching into Credential.
  CredentialKeyStore.node,
  EnvironmentVariables.node,
  Schedule.node,
  KnowledgeBase.node,
  Cli.node,
  WellKnown.node,
  ServerPairing.node,
  // The marketplace catalog is read-only metadata: a snapshot on disk, fetched only on refresh.
  CatalogService.node,
  // Extension approvals and their audit trail outlive the request; both are rows in the local database.
  ExtensionApproval.node,
  LocationServiceMap.node,
  LocationActivity.node,
  SessionRestart.node,
  Workspace.node,
] as const
const applicationServices = LayerNode.group(applicationServiceNodes)

/**
 * Detection runs before a client asks for anything. A previous installation that still holds data the
 * canonical tree does not have is reported once at startup, so an upgrading user is never left with an
 * unexplained empty workspace and an operator has the exact route to resolve it. Applying a migration is
 * always an explicit, authenticated request: this notice never copies or deletes anything.
 */
const namespaceMigrationNotice = Layer.effectDiscard(
  Effect.gen(function* () {
    const global = yield* Global.Service
    // Detection is advisory: an unreadable legacy directory must not stop the server from starting.
    const snapshot = yield* Effect.promise(() =>
      ConfigMigration.status({
        home: global.home,
        config: global.config,
        legacyConfig: global.legacyConfig,
        data: global.data,
        legacyData: global.legacyData,
        state: global.state,
      }),
    ).pipe(
      Effect.catchCause((cause) =>
        Effect.logDebug("Upgrade detection failed", { cause }).pipe(Effect.as(undefined)),
      ),
    )
    if (!snapshot?.required) return
    yield* Effect.logWarning("A previous installation can be upgraded into this one", {
      phase: snapshot.phase,
      counts: snapshot.counts,
      conflicts: snapshot.conflicts.length,
      // The legacy tree stays untouched until the user authorizes the copy.
      backup: { config: global.legacyConfig, data: global.legacyData },
      route: "POST /api/experimental/migration/namespace { confirm: true }",
    })
  }),
)

export function createRoutes(
  options: ServerOptions = {},
  serviceURLs: () => ReadonlyArray<string> = () => [],
  overrides: LayerNode.Replacements = [],
) {
  return makeRoutes(
    options.password
      ? ServerAuth.Config.configLayer({ password: Option.some(options.password) })
      : ServerAuth.Config.layer,
    options,
    serviceURLs,
    overrides,
  )
}

type InstanceNode = (
  replacements: () => LayerNode.Replacements,
) => LayerNode.Provider<Instance.Service, never, typeof Node.tags.values.global>

export function createEmbeddedRoutes(
  options: ServerOptions = {},
  overrides: LayerNode.Replacements = [],
  instances?: InstanceNode,
) {
  return makeRoutes(ServerAuth.Config.configLayer({ password: Option.none() }), options, () => [], overrides, instances)
}

function makeRoutes<AuthError, AuthServices>(
  auth: Layer.Layer<ServerAuth.Config, AuthError, AuthServices>,
  options: ServerOptions,
  serviceURLs: () => ReadonlyArray<string>,
  // Runtime-profile replacements (e.g. workerd) applied after the standard set, so later entries win.
  overrides: LayerNode.Replacements,
  instances?: InstanceNode,
) {
  const standard: LayerNode.Replacements = [
    Database.node.replace(Database.configured(options.database)),
    PersistentPty.node.replace(PersistentPty.configured(options.pty)),
    Bus.node.replace(Bus.configured({ persist: options.events?.persist })),
    App.node.replace(App.configured(options.app)),
    ModelsDev.node.replace(ModelsDev.configured(options.models)),
    Watcher.node.replace(Watcher.configured({ enabled: options.fs?.filewatcher })),
    FileSystemSearch.node.replace(FileSystemSearch.configured({ fff: options.fs?.fff })),
    Global.node.replace(Global.layerWith(options.config?.directory ? { config: options.config.directory } : {})),
    Config.node.replace(
      Config.configured({
        project: options.config?.project,
        claude: options.config?.claude,
        file: options.config?.file,
        content: options.config?.content,
      }),
    ),
    InstructionDiscovery.node.replace(InstructionDiscovery.configured({ project: options.config?.project })),
    ShellSelect.node.replace(ShellSelect.configured({ gitbash: options.windows?.gitbash })),
    Mcp.node.replace(
      Mcp.configured({
        clientInfo: {
          name: "openbots",
          version: options.app?.version ?? "unknown",
        },
      }),
    ),
  ]
  const build = (overrides: LayerNode.Replacements) => {
    const replacements: LayerNode.Replacements = [
      ...standard,
      // Private instances resolve this list lazily so they inherit the complete host graph, including the selector.
      ...(instances ? [Instance.node.replace(instances(() => replacements))] : []),
      ...overrides,
    ]
    return AppNodeBuilder.build(applicationServices, replacements)
  }
  const serviceLayer = options.simulation
    ? Layer.unwrap(
        Effect.gen(function* () {
          const { simulationReplacements } = yield* Effect.promise(() => import("@openbots/simulation/backend"))
          const simulation = yield* simulationReplacements({ version: App.make(options.app).version })
          return build([...overrides, ...simulation])
        }),
      )
    : build(overrides)
  return serviceLayer.pipe(
    Layer.flatMap((context) => {
      const services = Layer.succeedContext(context)
      // Handlers acquire these services inside endpoints, which records a request-level requirement
      // (HttpRouter.Request<"Requires", ...>) that only request-scoped services discharge. Provide the
      // whole built context so no handler leaves an unsatisfiable requirement on createRoutes.
      const requestServices = Layer.merge(
        Layer.succeedContext(context),
        ServerInfo.layer(serviceURLs, Context.get(context, Global.Service).tmp, options.app),
      )
      const api = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
        Layer.provide(handlers.pipe(Layer.provide(services), Layer.provide(Layer.succeed(CorsConfig, options)))),
        Layer.provide(formLocationLayer),
        Layer.provide(sessionLocationLayer),
        Layer.provide(sessionInstanceLayer),
        Layer.provide(layer),
        Layer.provide(authorizationLayer),
        Layer.provide(schemaErrorLayer),
        Layer.provide(auth),
        HttpRouter.provideRequest(requestServices),
        Layer.provideMerge(services),
        Layer.provideMerge(HttpRouter.layer),
      )
      // The scheduler runs as a scoped fiber beside the HTTP app: reminders fire at their due time
      // whether or not a client is connected, and stop with the server's application scope.
      return Layer.mergeAll(
        api,
        V1Migration.layer.pipe(Layer.provide(services)),
        ScheduleTicker.layer.pipe(Layer.provide(services)),
        namespaceMigrationNotice.pipe(Layer.provide(services)),
      )
    }),
  )
}
