import { randomUUID } from "node:crypto"
import { app, BrowserWindow } from "electron"
import { builtins } from "@openbots/gui-extensions/main"
import type { BridgeLayout, BridgeMenubarItem } from "@openbots/gui-extensions/sdk/bridge"
import {
  MenubarItem,
  type BaseContext,
  type Build,
  type Caller,
  type Catalog,
  type Cleanup,
  type Cli,
  type Definition,
  type Embeds,
  type Ipc,
  type IpcImpl,
  type IpcProvider,
  type IpcSpec,
  type Lifecycle,
  type Log,
  type MainContext,
  type MainSetup,
  type Messages,
  type OS,
  type Params,
  type Registry,
  type ServerEndpoint,
  type ServerEndpoints,
  type Windows,
} from "@openbots/gui-extensions/sdk/main"
import { Exit, Match, Predicate, Schema } from "effect"
import type { ExtensionEndpoint, ExtensionInstalled } from "../../shared/ipc-rpc/extensions"
import {
  ExtensionAvailable,
  ExtensionEvent,
  ExtensionMenubarItemsChanged,
  ExtensionState,
  ExtensionsChanged,
  type DesktopEvent,
} from "../../shared/ipc-rpc/events"
import { CHANNEL, VERSION } from "../constants"
import { emitIpcEvent } from "../ipc-events"
import { refreshMenu, setMenubarProvider } from "../native/menu"
import {
  formatNativeTemplate,
  nativeLocale,
  nativeMessage,
  nativePluralCategory,
  onNativeTranslations,
} from "../native/translations"
import { SidecarCredentials } from "../service/sidecar-credentials"
import type { Database } from "../storage/database"
import type { StateStore } from "../storage/state"
import { getLastFocusedWindow, getMainWindows, onMainWindow } from "../windows"
import { ExtensionError } from "./error"
import { createLifecycle, type ErrorLog, type Instance, type Revision } from "./lifecycle"
import { createManager } from "./manager"
import { Isolation } from "./isolation"
import { getStore } from "../storage/store"
import { createStorage, namespace } from "./storage"
import { createEmbeds } from "./embeds"
import { Capabilities } from "./capabilities"
import { ExecutionContext } from "./execution-context"
import * as Policy from "./policy"
import { Projects } from "./projects"
import { ExtensionRuntime } from "./runtime/runtime"
import { ExtensionFilesystem } from "./runtime/filesystem"

export type ExtensionHost = ReturnType<typeof createHost>

type Loaded = {
  readonly setup: MainSetup
  readonly i18n?: Catalog
  readonly stores?: Definition["stores"]
  /** A built-in's declared `provides`, the only Ipcs it may provide; unknown for an installed extension. */
  readonly provides?: NonNullable<Definition["provides"]>
}

/** An Ipc method with its spec erased: Ipcs of every spec share one table, and `call` runs the spec's codecs. */
type Method = IpcImpl<IpcSpec>[string]

/** A value one of an Ipc's schemas governs, erased like the methods that take it. */
type Value = Parameters<Method>[0]

type Provider = {
  readonly extension: string
  readonly signal: AbortSignal
  readonly spec: IpcSpec
  readonly methods: ReadonlyMap<string, Method>
  readonly state?: (window: number) => Value
}

/** The APIs a main context exposes as properties, as each instance creates them on first read. */
type HostApis = {
  -readonly [K in Exclude<keyof MainContext, keyof BaseContext | "scope" | "provide">]?: MainContext[K]
}

/** A contribution as `add` stores it, with its registry's item type erased; `list` restores it. */
type Item = Parameters<MainContext["add"]>[1]

type Entry = { readonly registry: string; readonly extension: string; readonly value: Item }

type Translation = { readonly catalog?: Catalog; messages: Messages }

const os = Match.value(process.platform).pipe(
  Match.when("darwin", () => "macos" as const),
  Match.when("win32", () => "windows" as const),
  Match.orElse(() => "linux" as const),
) satisfies OS

/**
 * The main-process GUI extension host. Every main extension is an app-scoped singleton; windows
 * reach its Ipcs over the bridge and main scopes state and events by `caller.window`.
 */
export function createHost(input: {
  readonly db: Database
  readonly state: StateStore
  readonly cli: Cli
  /** Windows per Ipc that asked for state; shared with the IPC layer, which records them first. */
  readonly subscriptions: Map<string, Set<number>>
  /** The server endpoints each window last pushed. */
  readonly servers: Map<number, readonly ExtensionEndpoint[]>
  readonly restart: (handoff?: () => void | Promise<void>) => Promise<void>
  readonly log: ErrorLog
  /** Extension logs at their own level. */
  readonly write: <Data extends Readonly<Record<string, unknown>>>(
    level: "debug" | "info" | "warn" | "error",
    message: string,
    data: Data,
  ) => void
}) {
  const definitions: readonly Definition[] = builtins
  const local = definitions.filter((definition) => !definition.os || definition.os.includes(os))

  // Installed code runs only behind the verified AppContainer runtime. Until that self-test passes,
  // archives stay visible and manageable but never execute in the privileged main process.
  const manager = createManager(
    input.db,
    (id) => id.startsWith("openbots") || definitions.some((definition) => definition.id === id),
    definitions,
    { platform: os, version: VERSION },
  )

  const embeds = createEmbeds()
  const entries = new Map<string, Entry>()
  const ipcs = new Map<string, Provider>()
  // Each live instance's catalog and messages, so a locale change reaches them.
  const translations = new Set<Translation>()
  const reloads = new Map<string, number>()
  const closed = new Set<(win: BrowserWindow) => void>()
  const status = { sequence: 0, disposed: false, menubarQueued: false }

  const broadcast = (event: DesktopEvent) => getMainWindows().forEach((win) => emitIpcEvent(win.webContents, event))
  const changed = () => broadcast(new ExtensionsChanged({ list: installed() }))

  const subscribers = (ipc: string, window?: number) => {
    const ids = input.subscriptions.get(ipc)

    if (!ids) return []

    return [...ids]
      .filter((id) => window === undefined || id === window)
      .flatMap((id) => {
        const win = BrowserWindow.fromId(id)

        if (win && !win.isDestroyed()) return [win]
        ids.delete(id)

        return []
      })
  }

  const pushState = (ipc: string, provider: Provider, window?: number) => {
    const schema = provider.spec.state
    const stateOf = provider.state

    if (!schema || !stateOf) return
    subscribers(ipc, window).forEach((win) => {
      const encoded = Schema.encodeUnknownExit(schema)(stateOf(win.id))

      if (Exit.isFailure(encoded))
        return input.log("extension state encoding failed", { ipc, cause: String(encoded.cause) })
      emitIpcEvent(win.webContents, new ExtensionState({ ipc, state: encoded.value }))
    })
  }

  const menubarItems = () => {
    const items = [...entries.values()].flatMap((entry) => {
      if (entry.registry !== MenubarItem.id) return []
      const item = read(entry)

      return isMenubarItem(item) ? [{ id: `${entry.extension}.${item.id}`, extension: entry.extension, item }] : []
    })

    const published = new Set(items.map((item) => item.id))

    // `after` names a sibling from the same extension by its local id, or a built-in item.
    return items.map((entry) => {
      const after = entry.item.after
      const sibling = `${entry.extension}.${after}`

      return { ...entry, after: after === undefined ? undefined : published.has(sibling) ? sibling : after }
    })
  }

  const publishMenubar = () => {
    status.menubarQueued = false

    if (status.disposed) return
    refreshMenu()
    broadcast(new ExtensionMenubarItemsChanged({ items: listMenubarItems() }))
  }

  const scheduleMenubar = () => {
    if (status.menubarQueued) return
    status.menubarQueued = true
    queueMicrotask(publishMenubar)
  }

  const listMenubarItems = (): BridgeMenubarItem[] =>
    menubarItems().map((entry) => {
      const item = {
        menu: entry.item.menu,
        id: entry.id,
        label: entry.item.label,
        enabled: entry.item.enabled?.() ?? true,
      }

      // The IPC schema takes `after` as an optional key: it is left out rather than undefined.
      return entry.after === undefined ? item : { ...item, after: entry.after }
    })

  const server = (id: string): ServerEndpoint | undefined => {
    const sidecar = SidecarCredentials.get()

    // The app's own server is known here first-hand; the renderer never holds its credential.
    if (id === "sidecar") {
      if (!sidecar) return undefined
      const authorization = SidecarCredentials.authorization(sidecar, sidecar.url)

      return { id, url: sidecar.url, headers: authorization ? { authorization } : {}, local: true }
    }

    const endpoint = [...input.servers]
      .reverse()
      .flatMap(([window, list]) => {
        if (BrowserWindow.fromId(window)) return list
        input.servers.delete(window)

        return []
      })
      .find((item) => item.id === id)

    if (!endpoint) return undefined

    const authorization = endpoint.password
      ? `Basic ${Buffer.from(`${endpoint.username ?? "openbots"}:${endpoint.password}`).toString("base64")}`
      : SidecarCredentials.authorization(sidecar, endpoint.url)

    return {
      id,
      url: endpoint.url,
      headers: authorization ? { authorization } : {},
      local: !!sidecar && URL.canParse(endpoint.url) && new URL(endpoint.url).origin === sidecar.url,
      username: endpoint.username,
      password: endpoint.password,
    }
  }

  const build = { version: VERSION, channel: CHANNEL, platform: "desktop", packaged: app.isPackaged } satisfies Build

  // What a person approved for each installed extension. A manifest only declares; this journal is the
  // authority every privileged access below consults, and a damaged journal decodes to no grants.
  let journal = Capabilities.load(input.state.get("extensions.capabilities", "journal") ?? undefined)

  const persist = (next: Capabilities.Journal) => {
    if (next === journal) return
    journal = next
    input.state.set("extensions.capabilities", "journal", Capabilities.serialize(next))
    input.state.flush()
  }

  const installedManifest = (id: string) => manager.installed().find((item) => item.id === id)?.manifest
  const declared = (id: string) => installedManifest(id)?.permissions ?? []
  const installationOf = (id: string) => installedManifest(id)?.version ?? ""
  const builtin = (id: string) => local.some((definition) => definition.id === id)

  // A server's project list is the only authority on which projects exist and where they live. The
  // desktop already holds that server's credential, so the resolver never needs anything from a
  // renderer beyond the id it wants confirmed.
  const resolvers = new Map<string, Projects.Resolver>()
  const resolverFor = (id: string) => {
    const existing = resolvers.get(id)

    if (existing) return existing
    const resolver = Projects.createResolver(() => {
      const endpoint = server(id)

      return endpoint ? { url: endpoint.url, headers: endpoint.headers } : undefined
    })

    resolvers.set(id, resolver)

    return resolver
  }

  /** The project a window's renderer last asked to be authorized for, after the backend confirmed it. */
  type Binding = {
    readonly server: string
    readonly project: ExecutionContext.Project
    readonly sessionID?: string
    readonly validatedAt: number
  }
  const bindings = new Map<number, Binding>()

  const resolveProject = async (serverID: string, projectID: string) => {
    const resolved = await resolverFor(serverID).resolve({ projectID })

    // A server that cannot confirm the project means no grant and no invocation for it.
    if (!resolved) throw new ExtensionError("projectNotFound")

    return resolved.id
  }

  /** Re-confirms a binding after a short window, so a removed project stops authorizing invocations. */
  const bindingFor = async (window: number) => {
    const binding = bindings.get(window)

    if (!binding) return undefined
    if (Date.now() - binding.validatedAt < 30_000) return binding
    const resolved = await resolverFor(binding.server).resolve({
      projectID: binding.project.id,
      sessionID: binding.sessionID,
    })

    if (!resolved) {
      bindings.delete(window)

      return undefined
    }

    const next: Binding = { ...binding, project: { id: resolved.id, root: resolved.root }, validatedAt: Date.now() }
    bindings.set(window, next)

    return next
  }

  /**
   * Builds the authorization one invocation runs under. The manifest, the journal and the confirmed
   * project are read here, never from extension code, and the journal reader stays live so a
   * revocation refuses the invocation's next sensitive access.
   */
  const authorize = async (id: string, caller: Caller) => {
    const binding = await bindingFor(caller.window)
    const project = binding?.project
    const scope = project?.id

    return ExecutionContext.create({
      extension: { id, version: installationOf(id), installation: installationOf(id) },
      ...(project === undefined ? {} : { project }),
      ...(binding?.sessionID === undefined ? {} : { sessionID: binding.sessionID }),
      invocationID: randomUUID(),
      declared: declared(id),
      granted: Capabilities.granted(journal, id, scope),
      signal: caller.signal,
      verify: (permission) => Capabilities.granted(journal, id, scope).includes(permission),
    })
  }

  const stale = (context: ExecutionContext.Context) => {
    try {
      ExecutionContext.validate(context)

      return false
    } catch {
      return true
    }
  }

  /** Refuses an approval for a permission the manifest did not declare or this build cannot classify. */
  const refuseUnknown = (id: string, permissions: readonly string[]) => {
    const declared = installedManifest(id)?.permissions ?? []
    const unknown = permissions.find(
      (permission) => !declared.includes(permission) || Policy.classify(permission) === undefined,
    )

    if (unknown !== undefined) throw new ExtensionError("undeclared", { message: unknown })
  }

  /**
   * Enforces one privileged access and journals the decision. Built-ins ship inside the app, so
   * installing them is the approval; an installed extension must declare the permission and hold a
   * grant in the access's scope. A project-scoped access also needs the invocation's confirmed
   * project. Denial throws {@link Capabilities.Denied} before the accessor yields anything.
   */
  const allow = (id: string, capability: Policy.Capability) => {
    const context = ExecutionContext.current()
    const scope = Policy.required[capability].scope
    const result = Policy.decide({
      journal,
      extension: id,
      declared: declared(id),
      capability,
      at: Date.now(),
      installation: installationOf(id),
      ...(scope === "project" && context?.project !== undefined ? { project: context.project.id } : {}),
      ...(context === undefined ? {} : { invocation: context.invocationID }),
      ...(context === undefined ? {} : { stale: stale(context) }),
      trusted: builtin(id),
      enabled: manager.enabled(id),
      installed: known(id) || builtin(id),
    })

    persist(result.journal)
    if (!result.allowed) throw result.denied
    // A permitted access proves the invocation is still authorized, so a long browser or workflow
    // task keeps its context alive one sensitive access at a time. A revoked grant never reaches
    // here: the live journal check denies it first.
    ExecutionContext.renew()
  }

  const serverEndpoints = { get: server } satisfies ServerEndpoints

  const desktopLog = {
    write: (level, message, data) => input.write(level, message, data ?? {}),
  } satisfies Log

  /** One isolated process per installed extension, created on first activation. */
  const runtimes = new Map<string, Promise<ExtensionRuntime.Runtime>>()

  const runtimeFor = (id: string) => {
    const existing = runtimes.get(id)

    if (existing) return existing
    const created = ExtensionRuntime.create({ operations: { call: bridgeCall } })
      .then((runtime) => {
        Isolation.set(runtime.status)
        changed()

        return runtime
      })
      .catch((cause: unknown) => {
        const reason = cause instanceof Error ? cause.message : String(cause)
        Isolation.block(reason)
        changed()

        throw cause
      })

    runtimes.set(id, created)

    return created
  }

  /** Activation needs every application-scoped declaration approved; project grants are checked per call. */
  const assertActivatable = (id: string) => {
    const unknown = declared(id).find((permission) => Policy.classify(permission) === undefined)

    if (unknown !== undefined) throw new Capabilities.Denied(id, unknown, "unknown_permission")

    const missing = Capabilities.pending(
      journal,
      id,
      declared(id).filter((permission) => Policy.classify(permission) === "application"),
    )

    missing.forEach((permission) =>
      persist(
        Capabilities.record(journal, {
          extension: id,
          permission,
          action: "denied",
          at: Date.now(),
          scope: "application",
          reason: "missing_grant",
        }),
      ),
    )

    if (missing[0] !== undefined) throw new Capabilities.Denied(id, missing[0], "missing_grant")
  }

  /** The context an activation runs under: application grants only, never a project. */
  const activationContext = (id: string) => {
    const controller = new AbortController()

    return ExecutionContext.create({
      extension: { id, version: installationOf(id), installation: installationOf(id) },
      invocationID: randomUUID(),
      declared: declared(id),
      granted: Capabilities.granted(journal, id),
      signal: controller.signal,
      verify: (permission) => Capabilities.granted(journal, id).includes(permission),
      lifetimeMs: 5 * 60_000,
    })
  }

  /**
   * Answers one operation the isolated runner asks for. The invocation context was created here, so a
   * forged project, grant or expiry in the runner has no effect; each privileged method is checked and
   * journaled again against the live journal before it reads or writes anything.
   */
  const bridgeCall = async (context: ExecutionContext.Context, method: string, params: unknown): Promise<unknown> => {
    const id = context.extension.id

    if (method === "log.write") {
      const value = isLog(params) ? params : undefined
      if (!value) throw new ExtensionError("input")
      input.write(value.level, value.message, value.data ?? {})
      return true
    }

    if (method === "storage.get") {
      allow(id, "storage")
      const key = storageKey(params)
      const stored = input.state.get(namespace(id), key)

      return stored === null ? null : JSON.parse(stored)
    }

    if (method === "storage.set") {
      allow(id, "storage")
      if (!isStorageSet(params)) throw new ExtensionError("input")
      const key = storageKey(params)
      const value = JSON.stringify(params.value)

      if (value.length > 1024 * 1024) throw new ExtensionError("tooLarge")
      input.state.set(namespace(id), key, value)
      input.state.flush()
      return true
    }

    if (method === "storage.remove") {
      allow(id, "storage")
      const key = storageKey(params)
      input.state.delete(namespace(id), key)
      input.state.flush()
      return true
    }

    if (method === "filesystem.read") {
      allow(id, "filesystemRead")
      return ExtensionFilesystem.read(context, readPath(params))
    }

    if (method === "filesystem.write") {
      allow(id, "filesystemWrite")
      return ExtensionFilesystem.write(context, params)
    }

    if (method === "filesystem.delete") {
      allow(id, "filesystemDelete")
      return ExtensionFilesystem.remove(context, readPath(params))
    }

    if (method === "filesystem.list") {
      allow(id, "filesystemRead")
      return ExtensionFilesystem.list(context, readPath(params))
    }

    if (method === "project.info") {
      allow(id, "projectInfo")
      return ExtensionFilesystem.project(context)
    }

    throw new ExtensionError("method", { message: method })
  }

  const lifecycle = createLifecycle({
    loader: (id) => loader(id),
    enabled: (id) => manager.enabled(id),
    changed: () => changed(),
    log: input.log,
  })

  const loader = (id: string): (() => Promise<Revision>) | undefined => {
    const builtin = local.find((definition) => definition.id === id)

    if (builtin) {
      const main = builtin.main

      if (!main) return undefined

      return () =>
        main().then((module) =>
          // SAFETY: a built-in's main entry exports a `MainSetup`, whose context this host builds.
          prepare(id, {
            setup: module.default as MainSetup,
            i18n: builtin.i18n,
            stores: builtin.stores,
            provides: builtin.provides ?? {},
          }),
        )
    }

    const manifest = manager.installed().find((item) => item.id === id)?.manifest
    const entry = manifest?.main

    if (!manifest || !entry) return undefined
    // Never evaluate an untrusted bundle in the main process. The isolated runtime owns the process;
    // a boundary that has not verified itself leaves the extension inactive with its reason recorded.
    if (!Isolation.available())
      return () =>
        Promise.reject(
          new ExtensionError("unavailable", { message: Isolation.status().reason ?? "The runtime is unavailable." }),
        )

    const source = manager.file(id, entry)

    if (!source) return () => Promise.reject(new ExtensionError("invalidManifest"))
    const code = source.toString("utf8")

    return () =>
      Promise.resolve((instance) => {
        instance.scope.addFinalizer(() => runtimeFor(id).then((runtime) => runtime.stop(), () => undefined))

        return {
          ready: Promise.resolve(),
          setup: async () => {
            assertActivatable(id)
            const runtime = await runtimeFor(id)

            await runtime.start({ id, version: manifest.version, bundle: code }, activationContext(id))
          },
        }
      })
  }

  const resolveMessages = async (catalog?: Catalog): Promise<Messages> => {
    const english = catalog?.en ?? {}
    const locale = nativeLocale()
    const source = locale === "en" ? undefined : catalog?.[locale]

    if (!source) return english
    const loaded = Predicate.isFunction(source) ? (await source()).default : source

    return { ...english, ...loaded }
  }

  /** A loaded revision of the extension's main code; each instance of it gets its own setup context. */
  const prepare =
    (id: string, loaded: Loaded): Revision =>
    (instance) =>
      createContext(id, loaded, instance)

  const createContext = (id: string, loaded: Loaded, instance: Instance): ReturnType<Revision> => {
    // Nothing a person has not approved may run. An unknown capability is refused outright: nobody
    // decided what it reaches. Activation needs the application-scoped approvals; a project-scoped
    // capability is checked again for the exact project each invocation is authorized for.
    if (!builtin(id)) {
      const unknown = declared(id).find((permission) => Policy.classify(permission) === undefined)

      if (unknown !== undefined) throw new Capabilities.Denied(id, unknown, "unknown_permission")

      const missing = Capabilities.pending(
        journal,
        id,
        declared(id).filter((permission) => Policy.classify(permission) === "application"),
      )

      for (const permission of missing)
        persist(
          Capabilities.record(journal, {
            extension: id,
            permission,
            action: "denied",
            at: Date.now(),
            scope: "application",
            reason: "missing_grant",
          }),
        )

      const first = missing[0]

      if (first !== undefined) throw new Capabilities.Denied(id, first, "missing_grant")
    }

    const signal = instance.scope.signal
    const contribute = instance.contribute
    // Registered first, so it runs last: the instance's embeds go after everything else it contributed. They are
    // owned by the instance, so releasing them never touches a replacement's.
    contribute(() => embeds.releaseOwner(instance))
    const translation: Translation = { catalog: loaded.i18n, messages: loaded.i18n?.en ?? {} }
    translations.add(translation)
    contribute(() => {
      translations.delete(translation)
    })
    // The instance's HostApis, each created on first read.
    const created: HostApis = {}

    function add<T>(registry: Registry<T>, item: T | (() => T | undefined)): Cleanup {
      if (signal.aborted) return () => {}

      const key = `${id}/${++status.sequence}`
      entries.set(key, { registry: registry.id, extension: id, value: item })

      if (registry.id === MenubarItem.id) scheduleMenubar()

      return contribute(() => {
        if (entries.delete(key) && registry.id === MenubarItem.id) scheduleMenubar()
      })
    }

    function list<T>(registry: Registry<T>): readonly T[] {
      return [...entries.values()].flatMap((entry) => {
        if (entry.registry !== registry.id) return []
        const value = read(entry)

        // SAFETY: only `add` stores entries, under the id of the typed registry it was given, so this registry's items
        // are T.
        return value === undefined ? [] : [value as T]
      })
    }

    function provide<S extends IpcSpec>(token: Ipc<S>, impl: IpcImpl<S>): IpcProvider<S>
    function provide(token: Ipc, impl: IpcImpl<IpcSpec>): IpcProvider<IpcSpec> {
      // Installed extensions are plain JavaScript: a contract token here has no spec to serve.
      if (token.kind !== "ipc") throw new Error("Contracts are provided by an extension's renderer entry")

      const ipc = token.id
      const declared = loaded.provides

      // A built-in's definition is known: it provides only the Ipcs it declares, so the windows' `uses` find them.
      if (declared && !Object.values(declared).some((item) => item.kind === "ipc" && item.id === ipc))
        throw new Error(`${id} provides Ipc "${ipc}" its definition does not declare in provides`)

      const current = ipcs.get(ipc)

      if (current && current.extension !== id)
        throw new Error(`Ipc "${ipc}" is already provided by ${current.extension}`)

      const methods = new Map(
        Object.keys(token.spec.methods).map((name) => {
          const method = Predicate.hasProperty(impl, name) ? impl[name] : undefined

          if (!isMethod(method)) throw new Error(`Ipc "${ipc}" is missing method "${name}"`)

          return [name, (value: Value, caller: Caller) => method.call(impl, value, caller)] as const
        }),
      )

      const stateOf = Predicate.hasProperty(impl, "state") ? impl.state : undefined

      const provider: Provider = {
        extension: id,
        signal,
        spec: token.spec,
        methods,
        state: isState(stateOf) ? (window) => stateOf.call(impl, window) : undefined,
      }

      const live = () => ipcs.get(ipc) === provider

      const dispose = signal.aborted
        ? () => {}
        : contribute(() => {
            if (!live()) return
            ipcs.delete(ipc)
            broadcast(new ExtensionAvailable({ ipc, available: false }))
          })

      if (!signal.aborted) {
        ipcs.set(ipc, provider)
        broadcast(new ExtensionAvailable({ ipc, available: true }))
        pushState(ipc, provider)
      }

      return {
        changed(window) {
          if (live()) pushState(ipc, provider, window)
        },
        emit(name, data, window) {
          if (!live()) return
          const schema = token.spec.events?.[name]

          if (!schema) throw new Error(`Ipc "${ipc}" has no event "${name}"`)
          const encoded = Schema.encodeUnknownExit(schema)(data)

          if (Exit.isFailure(encoded))
            return input.log("extension event encoding failed", { ipc, name, cause: String(encoded.cause) })
          const event = new ExtensionEvent({ ipc, name, data: encoded.value })

          if (window === undefined) return broadcast(event)
          const win = BrowserWindow.fromId(window)

          if (win && !win.isDestroyed()) emitIpcEvent(win.webContents, event)
        },
        dispose,
      }
    }

    const storage = () => (created.storage ??= createStorage(input.state, getStore, id))

    const context: MainContext = {
      id,
      scope: instance.scope,
      // The declared main stores, opened on the first read; main storage reads synchronously, so they are loaded.
      get stores() {
        allow(id, "storage")

        return (created.stores ??= Object.fromEntries(
          Object.entries(loaded.stores ?? {}).flatMap(([name, declaration]) =>
            declaration.scope === "main" ? [[name, storage().store(name, declaration)] as const] : [],
          ),
        ))
      },
      get storage() {
        allow(id, "storage")

        return storage()
      },
      get log() {
        return desktopLog
      },
      get lifecycle() {
        allow(id, "restart")

        return (created.lifecycle ??= {
          restart: (handoff, options) =>
            lifecycle.restart(options?.keep ?? instance.scope, () => input.restart(handoff)),
        } satisfies Lifecycle)
      },
      get build() {
        return build
      },
      get serverEndpoints() {
        allow(id, "serverEndpoints")

        return serverEndpoints
      },
      get windows() {
        return (created.windows ??= {
          get: (window) => getMainWindows().find((win) => win.id === window),
          list: getMainWindows,
          focused: () => getLastFocusedWindow() ?? undefined,
          on: (event, handler) => {
            if (event === "open") return contribute(onMainWindow(handler))
            closed.add(handler)

            return contribute(() => {
              closed.delete(handler)
            })
          },
        } satisfies Windows)
      },
      get embeds() {
        allow(id, "embeds")

        return (created.embeds ??= {
          create: (view, win) => {
            const embed = embeds.create(instance, view, win)

            // Created by a setup that outlived its instance: taken down at once, like any late contribution.
            if (signal.aborted) contribute(embed.dispose)

            return embed
          },
        } satisfies Embeds)
      },
      get cli() {
        allow(id, "cli")

        return input.cli
      },
      add,
      list,
      provide,
      t: (key: string, params?: Params) =>
        formatNativeTemplate(translation.messages[key] ?? nativeMessage(key) ?? key, params),
      plural: (key: string, count: number, params?: Params) => {
        const category = nativePluralCategory(count)

        const template =
          translation.messages[`${key}.${category}`] ??
          translation.messages[`${key}.other`] ??
          nativeMessage(`${key}.${category}`) ??
          nativeMessage(`${key}.other`) ??
          key

        return formatNativeTemplate(template, { ...params, count })
      },
    }

    return {
      ready: resolveMessages(loaded.i18n).then((messages) => {
        translation.messages = messages
      }),
      setup: () => loaded.setup(context),
    }
  }

  const known = (id: string) =>
    local.some((definition) => definition.id === id) || manager.installed().some((item) => item.id === id)

  const installed = (): ExtensionInstalled[] => [
    ...local.map((definition) => ({
      id: definition.id,
      // Built-ins are named by the renderer's own copy.
      name: definition.id,
      version: VERSION,
      builtin: true,
      enabled: manager.enabled(definition.id),
      permissions: [],
      grants: [],
      ...revision(reloads.get(definition.id)?.toString()),
      ...failure(lifecycle.failure(definition.id)),
    })),
    ...manager.installed().map((item) => ({
      id: item.id,
      name: item.manifest?.name ?? item.id,
      version: item.manifest?.version ?? "",
      installation: item.manifest?.version ?? "",
      builtin: false,
      enabled: item.enabled,
      permissions: [...item.permissions],
      grants: [...Capabilities.granted(journal, item.id)],
      denials: [...Capabilities.denied(journal, item.id)],
      projectGrants: Object.fromEntries(
        Capabilities.projects(journal, item.id).map((project) => [
          project,
          [...Capabilities.granted(journal, item.id, project)],
        ]),
      ),
      projectDenials: Object.fromEntries(
        Capabilities.projects(journal, item.id).map((project) => [
          project,
          [...Capabilities.denied(journal, item.id, project)],
        ]),
      ),
      isolation: Isolation.available() ? ("isolated" as const) : ("blocked" as const),
      ...(Isolation.available() ? {} : { isolationReason: Isolation.status().reason }),
      ...revision(item.revision),
      ...failure(item.manifest ? lifecycle.failure(item.id) : "invalidManifest"),
    })),
  ]

  const wire = (win: BrowserWindow) => {
    const window = win.id
    const forget = () => input.subscriptions.forEach((ids) => ids.delete(window))
    win.webContents.on(
      "did-start-navigation",
      (event: Electron.Event<{ isMainFrame: boolean; isSameDocument: boolean }>) => {
        if (!event.isMainFrame || event.isSameDocument) return
        // The renderer is reloading: it lays embeds out and subscribes again once it is back.
        embeds.reset(window)
        forget()
      },
    )
    win.once("closed", () => {
      embeds.releaseWindow(window)
      forget()
      bindings.delete(window)
      input.servers.delete(window)
      closed.forEach((listener) => listener(win))
    })
  }

  getMainWindows().forEach(wire)
  const stopWindows = onMainWindow(wire)

  const stopLocale = onNativeTranslations(() => {
    const locale = nativeLocale()
    void Promise.all(
      [...translations].map(async (translation) => {
        const messages = await resolveMessages(translation.catalog).catch(() => translation.catalog?.en ?? {})

        if (nativeLocale() === locale) translation.messages = messages
      }),
    ).then(scheduleMenubar)
  })

  setMenubarProvider(() =>
    menubarItems().map((entry) => ({
      menu: entry.item.menu,
      id: entry.id,
      label: entry.item.label,
      after: entry.after,
      enabled: () => entry.item.enabled?.() ?? true,
      run: () => entry.item.run(getLastFocusedWindow() ?? undefined),
    })),
  )

  return {
    /** Activates every enabled main extension. The app calls this once its first window is up. */
    async start() {
      // The boundary is verified once before any installed archive is activated, so Settings can
      // report the real state even when no archive is installed yet.
      await ExtensionRuntime.verify().then(
        (verification) => {
          if (verification.available) Isolation.set(verification)
          else Isolation.block(verification.reason)
        },
        (cause: unknown) => Isolation.block(cause instanceof Error ? cause.message : String(cause)),
      )
      changed()

      const installed = manager.installed()
      await Promise.all(
        installed.map((item) =>
          runtimeFor(item.id).catch((cause: unknown) => {
            input.log("extension runtime unavailable", { id: item.id, error: cause })
          }),
        ),
      )

      const ids = [...local.map((definition) => definition.id), ...installed.map((item) => item.id)]
      await Promise.all(ids.map((id) => lifecycle.activate(id)))
    },
    /** Runs one operation of an activated installed extension under a caller's trusted context. */
    async invoke(
      id: string,
      name: string,
      value: unknown,
      caller: Caller,
    ): Promise<unknown> {
      if (!known(id) || builtin(id)) throw new ExtensionError("notFound")
      const runtime = await runtimeFor(id)
      const context = await authorize(id, caller)

      ExecutionContext.validate(context)

      return runtime.invoke({ id, version: installationOf(id) }, name, value, context)
    },
    /** Activates the declared provider ahead of `start`, falling back to the Ipc id's extension prefix. */
    demand(ipc: string) {
      if (ipcs.has(ipc)) return

      const declared = local.find((definition) =>
        Object.values(definition.provides ?? {}).some((token) => token.id === ipc),
      )

      const id =
        declared?.id ??
        [...local.map((definition) => definition.id), ...manager.installed().map((item) => item.id)].find(
          (id) => ipc === id || ipc.startsWith(`${id}.`),
        )

      if (id) void lifecycle.activate(id)
    },
    snapshot(ipc: string, window: number) {
      const provider = ipcs.get(ipc)

      if (!provider) return { available: false }
      const schema = provider.spec.state
      const stateOf = provider.state

      if (!schema || !stateOf) return { available: true }

      return { available: true, state: Schema.encodeUnknownSync(schema)(stateOf(window)) }
    },
    async call(request: { readonly ipc: string; readonly method: string; readonly input?: unknown }, caller: Caller) {
      const provider = ipcs.get(request.ipc)

      if (!provider) throw new ExtensionError("unavailable")
      if (!builtin(provider.extension) && !Isolation.available())
        throw new ExtensionError("unavailable", { message: Isolation.status().reason })
      const method = provider.methods.get(request.method)
      const spec = method ? provider.spec.methods[request.method] : undefined

      if (!method || !spec) throw new ExtensionError("method")

      const value = spec.input
        ? await Schema.decodeUnknownPromise(spec.input)(request.input).catch((cause: unknown) => {
            throw new ExtensionError("input", { cause, message: String(cause) })
          })
        : undefined

      // Withdrawn while the input decoded: the disposed instance is not called.
      if (ipcs.get(request.ipc) !== provider) throw new ExtensionError("unavailable")

      const context = await authorize(provider.extension, caller)
      ExecutionContext.validate(context)

      // Admission authorizes the invocation's project; each privileged accessor then enforces the
      // one capability it needs. Requiring every declared project capability here would make an
      // unrelated unapproved permission block a capability the person did approve.
      const output = await ExecutionContext.run(context, () =>
        method(value, {
          window: caller.window,
          signal: AbortSignal.any([caller.signal, provider.signal]),
        }),
      )

      if (!spec.output) return undefined

      return Schema.encodeUnknownPromise(spec.output)(output).catch((cause: unknown) => {
        throw new ExtensionError("output", { cause, message: String(cause) })
      })
    },
    embed: (window: number, id: string, layout?: BridgeLayout) => embeds.layout(window, id, layout),
    release: (window: number, id: string) => embeds.release(window, id),
    capture: (window: number, id: string) =>
      embeds.capture(window, id).then((image) => (image ? new Uint8Array(image.toJPEG(90)) : undefined)),
    listMenubarItems,
    runMenubarItem(window: number, id: string) {
      const entry = menubarItems().find((item) => item.id === id)

      if (!entry || !(entry.item.enabled?.() ?? true)) return
      entry.item.run(BrowserWindow.fromId(window) ?? undefined)
    },
    list: installed,
    /** The projects a server's backend confirms, so a person can scope an approval to one of them. */
    projects: (serverID: string) => resolverFor(serverID).list(),
    /**
     * A person's approval of an installed extension's declared permissions, for the application or one
     * backend-confirmed project. The project id that is stored is the backend's, never the request's.
     */
    async grant(
      id: string,
      permissions: readonly string[],
      options: { readonly project?: string; readonly server?: string; readonly decision?: "grant" | "deny" } = {},
    ) {
      if (!known(id)) throw new ExtensionError("notFound")
      refuseUnknown(id, permissions)
      const project = options.project === undefined ? undefined : await resolveProject(options.server ?? "sidecar", options.project)
      const target = project === undefined ? {} : { project }
      const installation = installationOf(id)
      const at = Date.now()

      persist(
        options.decision === "deny"
          ? Capabilities.deny(journal, id, permissions, at, { ...target, installation })
          : Capabilities.grant(journal, id, permissions, at, { ...target, installation }),
      )
      changed()

      return installed()
    },
    /** Withdraws one approval; the next privileged access is denied immediately. */
    async revoke(id: string, permission: string, options: { readonly project?: string; readonly server?: string } = {}) {
      if (!known(id)) throw new ExtensionError("notFound")
      const project = options.project === undefined ? undefined : await resolveProject(options.server ?? "sidecar", options.project)

      persist(Capabilities.revoke(journal, id, permission, Date.now(), project === undefined ? {} : { project }))
      changed()

      return installed()
    },
    /** The project a window is currently authorized for, for the permission UI to show. */
    bound: (window: number) => bindings.get(window)?.project,
    /** Binds a window to a project the backend confirms, which authorizes its invocations for it. */
    async bindProject(
      window: number,
      input: { readonly server: string; readonly projectID: string; readonly sessionID?: string },
    ) {
      const resolved = await resolverFor(input.server).resolve(input)

      if (!resolved) {
        bindings.delete(window)

        return undefined
      }

      bindings.set(window, {
        server: input.server,
        project: { id: resolved.id, root: resolved.root },
        ...(input.sessionID === undefined ? {} : { sessionID: input.sessionID }),
        validatedAt: Date.now(),
      })

      return { id: resolved.id, root: resolved.root }
    },
    async enable(id: string) {
      if (!known(id)) throw new ExtensionError("notFound")
      manager.setEnabled(id, true)
      persist(Capabilities.reconcile(journal, id, installationOf(id), Date.now()))
      changed()
      await lifecycle.activate(id)
    },
    async disable(id: string) {
      if (!known(id)) throw new ExtensionError("notFound")
      manager.setEnabled(id, false)
      await lifecycle.deactivate(id)
      changed()
    },
    /** A development tool: packaged builds refuse it. A reload that fails keeps the last good revision running. */
    async reload(id: string) {
      if (!known(id)) throw new ExtensionError("notFound")

      if (local.some((definition) => definition.id === id)) reloads.set(id, (reloads.get(id) ?? 0) + 1)
      else manager.bump(id)
      await lifecycle.reload(id)
      changed()
    },
    async install(source: Uint8Array | string) {
      const manifest = await manager.install(source)
      // A new installation never inherits the previous build's project approvals.
      persist(Capabilities.reconcile(journal, manifest.id, manifest.version, Date.now()))
      lifecycle.forget(manifest.id)
      await lifecycle.deactivate(manifest.id)
      changed()
      await lifecycle.activate(manifest.id)
    },
    async remove(id: string) {
      if (local.some((definition) => definition.id === id)) throw new ExtensionError("builtin")

      if (!known(id)) throw new ExtensionError("notFound")
      // Inside the queue, so an activation queued meanwhile finds the extension already gone.
      await lifecycle.deactivate(id, () => {
        manager.remove(id)
        input.state.clear(namespace(id))
        persist(Capabilities.forget(journal, id, Date.now()))
        lifecycle.forget(id)
      })
      changed()
    },
    source(id: string) {
      const manifest = manager.installed().find((item) => item.id === id)?.manifest

      if (!manifest) throw new ExtensionError("notFound")
      const file = manager.file(id, manifest.renderer)

      if (!file) throw new ExtensionError("notFound")

      return file.toString("utf8")
    },
    /** Disposes every main extension but one a restart handoff keeps; quitting awaits their async cleanups. */
    async dispose() {
      status.disposed = true
      stopWindows()
      stopLocale()
      // The menu is not rebuilt from here on (`publishMenubar`), so a kept extension's items stay in it.
      await lifecycle.dispose()
      await Promise.all(
        [...runtimes.values()].map((runtime) => runtime.then((value) => value.stop(), () => undefined)),
      )
    },
  }
}

function isLog(value: unknown): value is { level: "debug" | "info" | "warn" | "error"; message: string; data?: Record<string, unknown> } {
  if (typeof value !== "object" || value === null) return false
  if (!("level" in value) || !("message" in value)) return false
  if (typeof value.message !== "string" || value.message.length > 4_096) return false

  return value.level === "debug" || value.level === "info" || value.level === "warn" || value.level === "error"
}

function readPath(value: unknown) {
  if (typeof value !== "object" || value === null || !("path" in value)) throw new ExtensionError("input")

  return value.path
}

function storageKey(value: unknown) {
  if (typeof value !== "object" || value === null || !("key" in value) || typeof value.key !== "string")
    throw new ExtensionError("input")
  if (value.key.length === 0 || value.key.length > 512) throw new ExtensionError("input")

  return value.key
}

function isStorageSet(value: unknown): value is { key: string; value: unknown } {
  return typeof value === "object" && value !== null && "key" in value && "value" in value
}

function read(entry: Entry) {
  return isGetter(entry.value) ? entry.value() : entry.value
}

// Installed extensions are plain JavaScript: these check the shapes the SDK types promise before the host relies on them.
function isGetter(value: Item): value is () => Item {
  return Predicate.isFunction(value)
}

function isMethod(value: unknown): value is Method {
  return Predicate.isFunction(value)
}

function isState(value: unknown): value is (window: number) => Value {
  return Predicate.isFunction(value)
}

function isMenubarItem(value: Item): value is MenubarItem {
  return (
    Predicate.hasProperty(value, "id") &&
    Predicate.hasProperty(value, "menu") &&
    Predicate.hasProperty(value, "label") &&
    Predicate.hasProperty(value, "run") &&
    Predicate.isString(value.id) &&
    Predicate.isString(value.label) &&
    Predicate.isFunction(value.run)
  )
}

function revision(value: string | undefined) {
  return value === undefined ? {} : { revision: value }
}

function failure(value: string | undefined) {
  return value === undefined ? {} : { error: value }
}
