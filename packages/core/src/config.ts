export * as Config from "./config.js"

import { makeLocationNode } from "@openbots/util/effect/app-node"
import path from "path"
import { isDeepStrictEqual } from "node:util"
import { createHash } from "node:crypto"
import { rename, rm } from "node:fs/promises"
import { applyEdits, modify, type ParseError, parse } from "jsonc-parser"
import { Context, Effect, FiberMap, Layer, Option, PubSub, Ref, Schema, Semaphore, Stream } from "effect"
import { Directory, Document, Info, type Patch, type Entry, Event } from "@openbots/schema/config"
import { ConfigAgent } from "@openbots/schema/config/agent"
import { Credential } from "./credential.js"
import { Bus } from "./bus.js"
import { Watcher } from "./filesystem/watcher.js"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { Location } from "./location.js"
import { AbsolutePath } from "./schema.js"
import { ConfigVariable } from "./config/variable.js"
import { ConfigNormalize } from "./config/normalize.js"
import { ConfigDiscovery } from "./config/discovery.js"
import type { Mcp } from "@openbots/schema/mcp"
import { ConfigWatch } from "./config/watch.js"
import { WellKnown } from "./wellknown.js"
import { AppProcess } from "@openbots/util/process"
import { ChildProcess } from "effect/process"

/**
 * The project configuration document for a location: an existing JSON config in the location directory, so a
 * project that already uses `openbots.json` keeps its file, otherwise a new `openbots.jsonc` there. A legacy
 * document is read but not continued: new writes land in the OpenBots-owned file.
 */
function projectConfigFile(sources: ConfigDiscovery.Sources, directory: string) {
  const existing = sources.direct.find(
    (item) => path.dirname(item) === directory && ConfigDiscovery.names.includes(path.basename(item)),
  )
  return existing ?? path.join(directory, "openbots.jsonc")
}

export function latest<K extends keyof Info>(entries: readonly Entry[], key: K): Info[K] | undefined {
  return entries.findLast((entry): entry is Document => entry.type === "document" && entry.info[key] !== undefined)
    ?.info[key]
}

export type AgentFileScope = "global" | "project"

export type AgentDocument = {
  readonly path: string
  /** Hash of the document text the agents were read from. */
  readonly revision: string
  readonly agents: Record<string, ConfigAgent.Info>
}

export type PluginChange =
  | { readonly type: "add"; readonly target: string; readonly options?: Record<string, unknown> }
  | { readonly type: "remove"; readonly target: string }
  | { readonly type: "enable"; readonly target: string }
  | { readonly type: "disable"; readonly target: string }
  | { readonly type: "configure"; readonly target: string; readonly options: Record<string, unknown> }

/** A configuration document could not be read as agent definitions, or changed before a write. */
export class AgentEditError extends Schema.TaggedError<AgentEditError>()("Config.AgentEditError", {
  code: Schema.Literals(["INVALID", "CONFLICT"]),
  message: Schema.String,
}) {}

const decodeConfigAgent = Schema.decodeUnknownOption(ConfigAgent.Info, {
  errors: "all",
  onExcessProperty: "ignore",
})

function parseAgents(text: string, filepath: string): Record<string, ConfigAgent.Info> {
  const errors: ParseError[] = []
  const value: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof value !== "object" || value === null || Array.isArray(value))
    throw new AgentEditError({
      code: "INVALID",
      message: `${filepath} is not a valid JSON configuration document.`,
    })
  const agents = "agents" in value ? value.agents : undefined
  if (agents === undefined) return {}
  if (typeof agents !== "object" || agents === null || Array.isArray(agents))
    throw new AgentEditError({ code: "INVALID", message: `"agents" in ${filepath} must be an object.` })
  return Object.fromEntries(
    Object.entries(agents).flatMap(([id, entry]) => {
      const agent = Option.getOrUndefined(decodeConfigAgent(entry))
      return agent ? [[id, agent] as const] : []
    }),
  )
}

export interface Interface {
  /** Returns location config documents and discovery sources from lowest to highest priority. */
  readonly entries: () => Effect.Effect<Entry[]>
  /** Compatibility roots consumed by internal compatibility plugins. */
  readonly compatibility?: () => Effect.Effect<{
    readonly claude: readonly AbsolutePath[]
    readonly agents: readonly AbsolutePath[]
  }>
  /**
   * Streams raw filesystem updates under config roots. Config owns root
   * topology and watch reconciliation; domain owners filter this feed for the
   * source files they parse and rebuild their own state.
   */
  readonly changes: () => Stream.Stream<Watcher.Update>
  /** Updates supported global config fields while preserving unrelated JSONC content. */
  readonly update?: (patch: Patch) => Effect.Effect<void, FSUtil.Error>
  /**
   * Writes MCP server definitions into one configuration document. A null definition removes that server from
   * the document; everything else in the file, including comments and unknown keys, is preserved.
   */
  readonly updateMcp?: (input: {
    readonly scope: Mcp.ConfigScope
    readonly servers: Readonly<Record<string, Mcp.ServerConfig | null>>
  }) => Effect.Effect<void, FSUtil.Error>
  /**
   * Adds, removes, enables, disables, or configures one plugin in the global configuration document.
   * Disabling writes a removal directive so the plugin stays installed but is not activated.
   */
  readonly updatePlugins?: (change: PluginChange) => Effect.Effect<{ readonly changed: boolean }, FSUtil.Error>
  /** Reads the agents a configuration document defines, for Agent Management. */
  readonly agents?: (scope: AgentFileScope) => Effect.Effect<AgentDocument, FSUtil.Error | AgentEditError>
  /**
   * Writes one agent entry into a configuration document, preserving unrelated content. `agent: null`
   * removes the entry. A present `revision` must match the document, and an absent one creates the
   * entry only when the id is unused.
   */
  readonly updateAgent?: (input: {
    readonly scope: AgentFileScope
    readonly id: string
    readonly agent: ConfigAgent.Info | null
    readonly revision?: string
  }) => Effect.Effect<{ readonly revision: string }, FSUtil.Error | AgentEditError>
}

export const Options = Schema.Struct({
  project: Schema.optional(Schema.Boolean),
  // false skips the system and global config dirs, ~/.claude, and ~/.agents;
  // wellknown, file, and content entries still load.
  global: Schema.optional(Schema.Boolean),
  system: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  // false skips ~/.claude and project .claude dirs.
  claude: Schema.optional(Schema.Boolean),
  file: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@opencode/Config") {}

export interface TestInterface extends Interface {
  /** Replaces the entries returned by subsequent entries() calls. */
  readonly setEntries: (entries: Entry[]) => Effect.Effect<void>
  /** Emits one filesystem update to every changes() subscriber. */
  readonly emitChange: (update: Watcher.Update) => Effect.Effect<void>
}

export class Test extends Context.Service<Test, TestInterface>()("@opencode/Config/Test") {}

/** In-memory config for tests: static entries with replaceable state and a test-driven change feed. */
export const testLayer = (
  initial: Entry[] = [],
  compatibility: { readonly claude: readonly AbsolutePath[]; readonly agents: readonly AbsolutePath[] } = {
    claude: [],
    agents: [],
  },
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const entries = yield* Ref.make(initial)
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const service = Test.of({
        entries: () => Ref.get(entries),
        compatibility: () => Effect.succeed(compatibility),
        changes: () => Stream.fromPubSub(updates),
        setEntries: (next) => Ref.set(entries, next),
        emitChange: (update) => PubSub.publish(updates, update).pipe(Effect.asVoid),
      })
      return Context.empty().pipe(Context.add(Service, service), Context.add(Test, service))
    }),
  )

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fs = yield* FSUtil.Service
      const location = yield* Location.Service
      const watcher = yield* Watcher.Service
      const bus = yield* Bus.Service
      const credentials = yield* Credential.Service
      const globalService = yield* Global.Service
      const wellknown = yield* WellKnown.Service
      const processes = yield* AppProcess.Service
      const reloadLock = Semaphore.makeUnsafe(1)
      const updateLock = Semaphore.makeUnsafe(1)
      const agentLock = Semaphore.makeUnsafe(1)
      const decodeOptions = { errors: "all", onExcessProperty: "ignore" } as const
      const decodeInfo = Schema.decodeUnknownOption(Info, decodeOptions)
      const parseInfo = Effect.fn("Config.parseInfo")(function* (text: string, source: string) {
        const errors: ParseError[] = []
        const input: unknown = parse(text, errors, { allowTrailingComma: true })
        if (errors.length) {
          yield* Effect.logWarning("configuration normalization diagnostic", {
            source,
            path: "$",
            kind: "invalid",
            action: "rejected malformed JSON or JSONC document",
          })
          return
        }
        const result = ConfigNormalize.normalize(input)
        yield* Effect.forEach(result.diagnostics, (diagnostic) =>
          Effect.logWarning("configuration normalization diagnostic", {
            source,
            path: diagnostic.path[0] === "$" ? "$" : `$.${diagnostic.path.join(".")}`,
            kind: diagnostic.kind,
            action: diagnostic.message,
          }),
        )
        if (result.type === "rejected") return
        const info = Option.getOrUndefined(decodeInfo(result.encoded))
        if (info) return info
        yield* Effect.logWarning("configuration normalization diagnostic", {
          source,
          path: "$",
          kind: "invalid",
          action: "rejected canonical configuration after final validation",
        })
      })

      const loadFile = Effect.fnUntraced(function* (filepath: string) {
        const text = yield* fs.readFileStringSafe(filepath)
        if (text === undefined) return
        const substituted = yield* ConfigVariable.substitute({ type: "path", path: filepath, text })
        const info = yield* parseInfo(substituted, filepath)
        if (!info) return
        return new Document({ type: "document", path: AbsolutePath.make(filepath), info })
      })

      const loadWellknownEntry = Effect.fnUntraced(function* (entry: WellKnown.Entry) {
        const auth = entry.manifest.auth
        const credential = (yield* credentials.list(entry.integrationID)).at(-1)
        const variables = auth && credential?.value.type === "key" ? { [auth.env]: credential.value.key } : undefined
        // A failed refresh, including a missing credential, keeps the last resolved config so remote providers
        // and allowlists do not disappear; only removing the source clears it.
        const configs = yield* (
          variables ? wellknown.resolve(entry, variables) : Effect.fail(new Error("No usable wellknown credential"))
        ).pipe(
          Effect.catch((error) =>
            Effect.logWarning("failed to load wellknown config", { source: entry.origin, error }).pipe(
              Effect.andThen(wellknown.cached(entry.origin)),
            ),
          ),
        )
        return yield* Effect.forEach(configs, (config) =>
          ConfigVariable.substitute({
            type: "virtual",
            source: entry.origin,
            dir: entry.origin,
            text: JSON.stringify(config),
            env: variables,
          }).pipe(
            Effect.flatMap((text) => parseInfo(text, entry.origin)),
            Effect.map((info) => (info ? new Document({ type: "document", info }) : undefined)),
          ),
        ).pipe(Effect.map((documents) => documents.filter((document) => document !== undefined)))
      })

      const loadWellknown = Effect.fn("Config.loadWellknown")(function* () {
        const entries = yield* wellknown
          .entries()
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to discover wellknown config", { error }).pipe(Effect.as([] as const)),
            ),
          )
        return yield* Effect.forEach(entries, loadWellknownEntry).pipe(Effect.map((documents) => documents.flat()))
      })

      const loadPreferences = Effect.fn("Config.loadPreferences")(function* (plist: AbsolutePath) {
        const result = yield* processes
          .run(ChildProcess.make("plutil", ["-convert", "json", "-o", "-", plist], { stdin: "ignore" }), {
            timeout: "10 seconds",
          })
          .pipe(Effect.flatMap(AppProcess.requireSuccess), Effect.option)
        if (Option.isNone(result)) {
          yield* Effect.logWarning("failed to convert managed preferences", { source: plist })
          return []
        }
        const text = yield* ConfigVariable.substitute({
          type: "virtual",
          source: plist,
          dir: path.dirname(plist),
          text: ConfigDiscovery.stripPreferenceMetadata(result.value.stdout.toString()),
        })
        const info = yield* parseInfo(text, plist)
        return info ? [new Document({ type: "document", path: plist, info })] : []
      })

      // Legacy documents are read first so the canonical document beside them overrides scalars.
      const loadDirectory = Effect.fnUntraced(function* (directory: AbsolutePath) {
        return [
          ...(yield* Effect.forEach(ConfigDiscovery.readNames, (file) => loadFile(path.join(directory, file))).pipe(
            Effect.map((configs) => configs.filter((config): config is Document => config !== undefined)),
          )),
          new Directory({ type: "directory", path: directory }),
        ]
      })

      // A directory holds the OpenBots documents plus the OpenCode documents an earlier release wrote.
      // Both load, in that precedence, so an installation keeps every setting it already had.
      const loadDocuments = Effect.fnUntraced(function* (directory: string, files: readonly string[]) {
        const legacy = yield* Effect.forEach(ConfigDiscovery.legacyNames, (name) => loadFile(path.join(directory, name)))
        const canonical = yield* Effect.forEach(files, (filepath) => loadFile(filepath))
        return [...legacy, ...canonical].filter((entry): entry is Document => entry !== undefined)
      })

      const load = Effect.fn("Config.load")(function* (sources: ConfigDiscovery.Sources) {
        const direct = yield* Effect.forEach(
          Array.from(Map.groupBy(sources.direct, (filepath) => path.dirname(filepath))),
          ([directory, files]) => loadDocuments(directory, files),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )

        const explicit = sources.explicit
          ? yield* loadFile(sources.explicit).pipe(
              Effect.map((config) => (config ? [config] : [])),
              Effect.orDie,
            )
          : []
        const content =
          options?.content !== undefined
            ? yield* ConfigVariable.substitute({
                type: "virtual",
                source: "openbots_CONFIG_CONTENT",
                dir: location.directory,
                text: options.content,
              }).pipe(
                Effect.flatMap((text) => parseInfo(text, "openbots_CONFIG_CONTENT")),
                Effect.map((info) => (info ? [new Document({ type: "document", info })] : [])),
                Effect.orDie,
              )
            : []

        // Managed settings load last so they override everything, and MDM
        // preferences outrank the system directory as in V1. Policies evaluate
        // in reverse load order, so managed policies split off and load first
        // to keep final file-based authority.
        // A platform policy written for OpenCode still applies, below the canonical system directory.
        const legacySystem =
          sources.system?.path === ConfigDiscovery.systemDirectory() ? ConfigDiscovery.legacySystemDirectory() : undefined
        const managed = [
          ...(legacySystem && (yield* fs.isDir(legacySystem))
            ? yield* loadDirectory(legacySystem).pipe(Effect.orDie)
            : []),
          ...(sources.system?.present ? yield* loadDirectory(sources.system.path).pipe(Effect.orDie) : []),
          ...(sources.preferences ? yield* loadPreferences(sources.preferences).pipe(Effect.orDie) : []),
        ]
        const managedPolicies = managed
          .flatMap((entry) =>
            entry.type === "document" && entry.info.policies
              ? [
                  new Document({
                    type: "document",
                    path: entry.path,
                    info: new Info({ policies: entry.info.policies }),
                  }),
                ]
              : [],
          )
          .toReversed()
        const managedSettings = managed.map((entry) =>
          entry.type === "document" && entry.info.policies
            ? new Document({ ...entry, info: new Info({ ...entry.info, policies: undefined }) })
            : entry,
        )
        // Global entries sit below explicit and direct files; project directories rank above them.
        const globalSupplementary = sources.global ? yield* loadDirectory(sources.global).pipe(Effect.orDie) : []
        const projectSupplementary = yield* Effect.forEach(sources.project, (root) =>
          Effect.gen(function* () {
            // A project that still uses `.opencode` keeps its configuration and skills, read-only, below
            // the OpenBots document beside it.
            const legacy = AbsolutePath.make(
              path.join(path.dirname(root.path), ConfigDiscovery.legacyProjectDirectory),
            )
            const legacyEntries = yield* fs.isDir(legacy).pipe(
              Effect.flatMap((present) => (present ? loadDirectory(legacy) : Effect.succeed([] as Entry[]))),
            )
            if (!root.present) return legacyEntries
            return [...legacyEntries, ...(yield* loadDirectory(root.path))]
          }),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )
        return [
          ...managedPolicies,
          ...(yield* loadWellknown().pipe(Effect.orDie)),
          ...globalSupplementary,
          ...explicit,
          ...direct,
          ...projectSupplementary,
          ...content,
          ...managedSettings,
        ]
      })

      const initial = yield* ConfigDiscovery.discover(options)
      let sources = initial
      let configs = yield* load(initial)
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const reloads = yield* PubSub.sliding<void>(1)
      // Readiness rescans recover writes made before a watch attached.
      const requestReload = PubSub.publish(reloads, undefined).pipe(Effect.asVoid)
      const watched = yield* FiberMap.make<string>()
      const reconcile = Effect.fn("Config.reconcileWatches")(function* (sources: ConfigDiscovery.Sources) {
        const plan = ConfigWatch.plan(sources)
        for (const key of Array.from(watched, ([key]) => key)) {
          if (!plan.has(key)) yield* FiberMap.remove(watched, key)
        }
        for (const [key, target] of plan) {
          yield* watcher
            .subscribe(target, requestReload)
            .pipe(
              Effect.flatMap(
                Stream.runForEach((update) => PubSub.publish(updates, update).pipe(Effect.andThen(requestReload))),
              ),
              FiberMap.run(watched, key, { onlyIfMissing: true, startImmediately: true }),
            )
        }
      })

      const reload = Effect.fn("Config.reload")(
        function* () {
          const discovered = yield* ConfigDiscovery.discover(options)
          const next = yield* load(discovered)
          yield* reconcile(discovered)
          const compatibilityChanged =
            !isDeepStrictEqual(sources.claude, discovered.claude) ||
            !isDeepStrictEqual(sources.agents, discovered.agents)
          if (isDeepStrictEqual(configs, next) && !compatibilityChanged) return
          sources = discovered
          configs = next
          yield* bus.publish(Event.Updated, {})
        },
        (effect) => reloadLock.withPermit(effect),
      )

      // Subscribe eagerly so synchronous watch readiness isn't dropped.
      const pendingReloads = yield* PubSub.subscribe(reloads)
      yield* Stream.fromSubscription(pendingReloads).pipe(
        Stream.debounce("100 millis"),
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* bus.subscribe(Credential.Event.Switched).pipe(
        Stream.filterEffect((event) =>
          wellknown.entries().pipe(
            Effect.map((entries) => entries.some((entry) => entry.integrationID === event.data.integrationID)),
            Effect.orElseSucceed(() => false),
          ),
        ),
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload wellknown config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* bus.subscribe(WellKnown.Event.Updated).pipe(
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload wellknown sources", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* Effect.sleep("10 minutes").pipe(
        Effect.andThen(
          Effect.suspend(() => {
            if (!wellknown.snapshot().length) return Effect.void
            return Effect.gen(function* () {
              const changed = yield* wellknown
                .refresh()
                .pipe(
                  Effect.catch((error) =>
                    Effect.logWarning("failed to refresh wellknown manifests", { error }).pipe(Effect.as(false)),
                  ),
                )
              if (!changed) yield* reload()
            }).pipe(Effect.catchCause((cause) => Effect.logWarning("failed to refresh wellknown config", { cause })))
          }),
        ),
        Effect.forever,
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* reloadLock.withPermit(reconcile(initial))

      const configFile = Effect.fnUntraced(function* (directory: string) {
        // An existing legacy document keeps receiving writes; a new one is canonical.
        const candidates = ConfigDiscovery.readNames.map((name) => path.join(directory, name))
        return (yield* Effect.filter(candidates, fs.isFile)).at(-1) ?? path.join(directory, "openbots.jsonc")
      })

      const writeConfigFile = Effect.fnUntraced(function* (
        filepath: string,
        method: string,
        edit: (text: string) => string,
      ) {
        const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
        const updated = yield* Effect.try({
          try: () => edit(text),
          catch: (cause) => new FSUtil.FileSystemError({ method, cause }),
        })
        yield* fs.writeWithDirs(filepath, updated.endsWith("\n") ? updated : `${updated}\n`)
        yield* requestReload
      })

      const update = Effect.fn("Config.update")(
        function* (patch: Patch) {
          const filepath = yield* configFile(initial.global ?? globalService.config)
          yield* writeConfigFile(filepath, "config.update", (text) =>
            applyEdits(
              text,
              modify(text, ["shell"], patch.shell ?? undefined, {
                formattingOptions: { tabSize: 2, insertSpaces: true },
              }),
            ),
          )
        },
        (effect) => updateLock.withPermit(effect),
      )

      const updateMcp = Effect.fn("Config.updateMcp")(
        function* (input: { readonly scope: Mcp.ConfigScope; readonly servers: Record<string, Mcp.ServerConfig | null> }) {
          const filepath =
            input.scope === "global"
              ? yield* configFile(initial.global ?? globalService.config)
              : projectConfigFile(initial, location.directory)
          yield* writeConfigFile(filepath, "config.updateMcp", (text) =>
            Object.entries(input.servers).reduce(
              (current, [name, config]) =>
                applyEdits(
                  current,
                  modify(current, ["mcp", "servers", name], config ?? undefined, {
                    formattingOptions: { tabSize: 2, insertSpaces: true },
                  }),
                ),
              text,
            ),
          )
        },
        (effect) => updateLock.withPermit(effect),
      )

      const updatePlugins = Effect.fn("Config.updatePlugins")(
        function* (change: PluginChange) {
          const filepath = yield* configFile(initial.global ?? globalService.config)
          const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
          const errors: ParseError[] = []
          const document: unknown = parse(text, errors, { allowTrailingComma: true })
          if (errors.length || typeof document !== "object" || document === null || Array.isArray(document))
            throw new Error(`Invalid global configuration: ${filepath}`)
          const plugins = "plugins" in document ? document.plugins : undefined
          if (plugins !== undefined && !Array.isArray(plugins))
            throw new Error(`Invalid plugins configuration: ${filepath}`)
          const entries = (plugins ?? []) as unknown[]
          const target = change.target.trim()
          if (!target || target.startsWith("-") || target === "*" || target.endsWith(".*"))
            throw new Error(`Invalid plugin target: ${change.target}`)
          const packageOf = (entry: unknown) =>
            typeof entry === "string"
              ? entry.startsWith("-")
                ? undefined
                : entry
              : typeof entry === "object" && entry !== null && "package" in entry && typeof entry.package === "string"
                ? entry.package
                : undefined
          const disabled = (entry: unknown) => typeof entry === "string" && entry === `-${target}`
          const matches = (entry: unknown) => packageOf(entry) === target || disabled(entry)
          const remove = (values: unknown[]) => values.filter((entry) => !matches(entry))
          const add = (values: unknown[], options?: Record<string, unknown>) => {
            const index = values.findIndex((entry) => packageOf(entry) === target)
            if (index === -1) return [...values, options === undefined ? target : { package: target, options }]
            if (options === undefined) return values
            return values.map((entry, current) => (current === index ? { package: target, options } : entry))
          }
          const next = (() => {
            switch (change.type) {
              case "add":
                return add(remove(entries), change.options)
              case "remove":
                return remove(entries)
              case "disable":
                return [...entries.filter((entry) => !disabled(entry)), `-${target}`]
              case "enable":
                return entries.filter((entry) => !disabled(entry))
              case "configure": {
                const index = entries.findIndex((entry) => packageOf(entry) === target)
                if (index === -1) throw new Error(`Plugin is not configured globally: ${target}`)
                return entries.map((entry, current) =>
                  current === index ? { package: target, options: change.options } : entry,
                )
              }
            }
          })()
          if (JSON.stringify(next) === JSON.stringify(entries)) return { changed: false }
          yield* writeConfigFile(filepath, "config.updatePlugins", (current) =>
            applyEdits(
              current,
              modify(current, ["plugins"], next, { formattingOptions: { tabSize: 2, insertSpaces: true } }),
            ),
          )
          return { changed: true }
        },
        (effect) => updateLock.withPermit(effect),
      )

      const revisionOf = (text: string) => createHash("sha256").update(text).digest("hex")

      const agentPath = Effect.fnUntraced(function* (scope: AgentFileScope) {
        if (scope === "global") return yield* configFile(initial.global ?? globalService.config)
        return projectConfigFile(initial, location.directory)
      })

      const agents = Effect.fn("Config.agents")(function* (scope: AgentFileScope) {
        const filepath = yield* agentPath(scope)
        const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
        return {
          path: filepath,
          revision: revisionOf(text),
          agents: yield* Effect.try({
            try: () => parseAgents(text, filepath),
            catch: (cause) =>
              cause instanceof AgentEditError
                ? cause
                : new AgentEditError({ code: "INVALID", message: String(cause) }),
          }),
        }
      })

      const updateAgent = Effect.fn("Config.updateAgent")(
        function* (input: {
          readonly scope: AgentFileScope
          readonly id: string
          readonly agent: ConfigAgent.Info | null
          readonly revision?: string
        }) {
          const filepath = yield* agentPath(input.scope)
          const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
          // The caller's revision is the document it read, so a concurrent write is reported instead of overwritten.
          if (input.revision !== undefined && input.revision !== revisionOf(text))
            return yield* new AgentEditError({
              code: "CONFLICT",
              message: "The agent configuration changed on disk after it was loaded. Reload it before saving.",
            })
          const current = yield* Effect.try({
            try: () => parseAgents(text, filepath),
            catch: (cause) =>
              cause instanceof AgentEditError
                ? cause
                : new AgentEditError({ code: "INVALID", message: String(cause) }),
          })
          if (input.revision === undefined && current[input.id] !== undefined)
            return yield* new AgentEditError({
              code: "CONFLICT",
              message: `An agent named ${input.id} already exists in this configuration scope.`,
            })
          const updated = applyEdits(
            text,
            modify(text, ["agents", input.id], input.agent ?? undefined, {
              formattingOptions: { tabSize: 2, insertSpaces: true },
            }),
          )
          const content = updated.endsWith("\n") ? updated : `${updated}\n`
          // A sibling temporary file keeps a failed write from truncating the configuration document.
          const temporary = `${filepath}.${createHash("sha256").update(`${Date.now()}-${input.id}`).digest("hex").slice(0, 12)}.tmp`
          yield* fs.writeWithDirs(temporary, content)
          yield* Effect.tryPromise({
            try: () => rename(temporary, filepath),
            catch: (cause) => new FSUtil.FileSystemError({ method: "config.updateAgent", cause }),
          }).pipe(
            Effect.tapError(() => Effect.promise(() => rm(temporary, { force: true })).pipe(Effect.ignore)),
          )
          yield* requestReload
          return { revision: revisionOf(content) }
        },
        (effect) => agentLock.withPermit(effect),
      )

      return Service.of({
        entries: Effect.fnUntraced(function* () {
          return configs
        }),
        compatibility: () =>
          Effect.all({
            claude: Effect.filter(sources.claude, fs.isDir),
            agents: Effect.filter(sources.agents, fs.isDir),
          }),
        changes: () => Stream.fromPubSub(updates),
        update,
        updateMcp,
        updatePlugins,
        agents,
        updateAgent,
      })
    }),
  )

export function configured(options?: Options) {
  return makeLocationNode({
    service: Service,
    layer: layer(options),
    deps: [
      Watcher.node,
      Bus.node,
      FSUtil.node,
      Global.node,
      Location.node,
      Credential.node,
      WellKnown.node,
      AppProcess.node,
    ],
  })
}

export const node = configured()
