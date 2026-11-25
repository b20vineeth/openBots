export * as PluginManagement from "./management.js"

import { Host } from "@openbots/plugin/host"
import { Document, type Entry } from "@openbots/schema/config"
import { Plugin as PluginSchema } from "@openbots/schema/plugin"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"
import { Npm } from "@openbots/util/npm"
import { Context, Effect, Layer, Schema } from "effect"
import path from "path"
import { fileURLToPath } from "url"
import { Config } from "../config.js"
import { Plugin } from "../plugin.js"

export class Failure extends Schema.TaggedError<Failure>()("PluginManagement.Failure", {
  code: Schema.Literals(["INVALID", "NOT_FOUND", "CONFLICT", "FORBIDDEN", "UNAVAILABLE"]),
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

export interface Interface {
  /** The live inventory plus configured plugins that are currently disabled. */
  readonly list: () => Effect.Effect<PluginSchema.Info[]>
  /** Validates an installation source and returns the metadata the confirmation dialog displays. */
  readonly preview: (input: PluginSchema.PreviewInput) => Effect.Effect<PluginSchema.Preview, Failure>
  readonly install: (input: PluginSchema.InstallInput) => Effect.Effect<void, Failure>
  readonly remove: (input: PluginSchema.TargetInput) => Effect.Effect<void, Failure>
  readonly setEnabled: (input: PluginSchema.EnabledInput) => Effect.Effect<void, Failure>
  readonly configure: (input: PluginSchema.ConfigureInput) => Effect.Effect<void, Failure>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/PluginManagement") {}

type Configured = {
  readonly target: string
  readonly options?: Record<string, unknown>
  readonly added: boolean
  readonly disabled: boolean
}

const remotePermissions = ["server"] as const

const warning =
  "Plugins run inside the OpenBots server process and can access workspace files, the network, and configured credentials. OpenBots does not expose a per-plugin permission manifest in this version, so install only packages you trust."

const failure = (message: string, field?: string, code: Failure["code"] = "INVALID") => new Failure({ message, field, code })

const candidateTargets = (source: PluginSchema.Source) => {
  if (source.type === "package") return [source.target]
  if (source.type === "local") return [source.path, path.dirname(source.path)]
  return []
}

/** Resolves a configured string exactly as ConfigPluginSource does when it loads the plugin. */
const configuredTarget = (value: string, document: Document) => {
  if (value.startsWith("file://")) return fileURLToPath(value)
  if (!value.startsWith("./") && !value.startsWith("../")) return value
  const base = document.path ? path.dirname(document.path) : process.cwd()
  return path.resolve(base, value)
}

function configured(entries: readonly Entry[]) {
  const state = new Map<string, Configured>()
  for (const entry of entries) {
    if (entry.type !== "document" || !entry.path) continue
    for (const item of entry.info.plugins ?? []) {
      if (typeof item === "string") {
        if (item.startsWith("-")) {
          const target = configuredTarget(item.slice(1), entry)
          if (!target || target === "*" || target.endsWith(".*")) continue
          const previous = state.get(target)
          state.set(target, { target, options: previous?.options, added: previous?.added ?? false, disabled: true })
          continue
        }
        if (item === "*" || item.endsWith(".*")) continue
        const target = configuredTarget(item, entry)
        state.set(target, { target, added: true, disabled: false })
        continue
      }

      const target = configuredTarget(item.package, entry)
      if (!target || target === "*" || target.endsWith(".*")) continue
      state.set(target, { target, options: item.options, added: true, disabled: false })
    }
  }
  return state
}

const knownTarget = (plugin: PluginSchema.Info, state: ReadonlyMap<string, Configured>) =>
  candidateTargets(plugin.source).find((candidate) => state.has(candidate))

const management = (plugin: PluginSchema.Info, configured: Configured | undefined): PluginSchema.Management => {
  if (plugin.source.type === "builtin" || plugin.source.type === "sdk")
    return { enable: false, disable: false, configure: false, uninstall: false, update: false }
  return {
    enable: true,
    disable: true,
    configure: configured?.added === true,
    uninstall: configured?.added === true,
    update: plugin.source.type === "package",
  }
}

const isSecretKey = (key: string) =>
  /(?:api[_-]?key|secret|password|passwd|credential|access[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret)/i.test(key)

function assertNoSecrets(value: unknown, pathParts: string[] = []): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  for (const [key, item] of Object.entries(value)) {
    const next = [...pathParts, key]
    if (isSecretKey(key))
      throw failure(
        `Do not store secrets in plugin options (${next.join(".")}). Use an OB-ENV variable and reference its name instead.`,
        next.join("."),
      )
    assertNoSecrets(item, next)
  }
}

function author(value: unknown) {
  if (typeof value === "string") return value
  if (value && typeof value === "object" && "name" in value && typeof value.name === "string") return value.name
}

function packageName(spec: string) {
  const withoutVersion = spec.startsWith("@")
    ? spec.slice(0, spec.lastIndexOf("@") > 0 ? spec.lastIndexOf("@") : undefined)
    : spec.split("@")[0]
  return withoutVersion || spec
}

function packageVersion(spec: string) {
  if (spec.startsWith("@")) {
    const at = spec.lastIndexOf("@")
    return at > 0 ? spec.slice(at + 1) : undefined
  }
  const at = spec.lastIndexOf("@")
  return at > 0 ? spec.slice(at + 1) : undefined
}

const loadPackageJson = (fs: FSUtil.Interface, directory: string) =>
  fs.readJson(path.join(directory, "package.json")).pipe(
    Effect.map((value) =>
      value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {},
    ),
    Effect.orElseSucceed((): Record<string, unknown> => ({})),
  )

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const npm = yield* Npm.Service
    const config = yield* Config.Service
    const plugins = yield* Plugin.Service

    const entries = () => config.entries().pipe(Effect.map((value) => configured(value)))

    // A request can arrive while the supervisor is still activating plugins, and the inventory is
    // published only when that batch settles. Every management read waits for it instead of
    // reporting an empty list; the wait is the lifecycle's own latch, not a poll.
    const inventoryWhenReady = Effect.fnUntraced(function* () {
      yield* plugins.awaitActivation
      return yield* plugins.list()
    })

    const list = Effect.fn("PluginManagement.list")(function* () {
      const inventory = yield* inventoryWhenReady()
      const state = yield* entries()
      const rows: PluginSchema.Info[] = inventory.map((plugin) => {
        const configured = state.get(knownTarget(plugin, state) ?? "")
        return {
          ...plugin,
          ...(configured?.options ? { options: configured.options } : {}),
          management: management(plugin, configured),
        }
      })

      // A disabled plugin is not in the registry inventory. Its source stays in configuration so it can
      // be enabled again, and it remains visible here instead of disappearing from the screen.
      const present = new Set(inventory.flatMap((plugin) => candidateTargets(plugin.source)))
      for (const item of state.values()) {
        if (!item.disabled || present.has(item.target)) continue
        rows.push({
          source: path.isAbsolute(item.target)
            ? { type: "local", path: item.target }
            : { type: "package", target: item.target },
          features: { server: true },
          state: { status: "disabled" },
          ...(item.options ? { options: item.options } : {}),
          management: {
            enable: true,
            disable: false,
            configure: item.added,
            uninstall: item.added,
            update: false,
          },
        })
      }
      return rows
    })

    const validateLocal = Effect.fnUntraced(function* (input: string) {
      if (!path.isAbsolute(input))
        return yield* failure("Local plugins must use an absolute folder path.", "source.path")
      const directory = path.resolve(input)
      if (!(yield* fs.isDir(directory)))
        return yield* failure("The local plugin folder does not exist.", "source.path", "NOT_FOUND")
      const root = yield* fs.resolve(directory)
      const entrypoints = yield* Effect.sync(() => Host.resolve({ directory: root }))
      if (!entrypoints.server)
        return yield* failure(
          "The local plugin has no server entrypoint. A plugin folder must expose an index, server, or package entry.",
          "source.path",
          "NOT_FOUND",
        )
      const entrypoint = yield* fs.resolve(fileURLToPath(entrypoints.server))
      if (!FSUtil.contains(root, entrypoint))
        return yield* failure("The plugin entrypoint resolves outside the selected folder.", "source.path", "FORBIDDEN")
      return { target: root, entrypoint }
    })

    const validatePackage = Effect.fnUntraced(function* (input: string) {
      const spec = input.trim()
      if (!spec || spec.startsWith("-") || spec === "*" || spec.endsWith(".*"))
        return yield* failure("Enter an npm package or Git package specifier.", "source.package")
      if (!(yield* Effect.promise(() => Npm.isInstallablePackage(spec))))
        return yield* failure(
          "Only npm registry packages and Git package specifiers can be installed. Marketplace URLs and file uploads are not supported.",
          "source.package",
        )
      return spec
    })

    const preview = Effect.fn("PluginManagement.preview")(function* (input: PluginSchema.PreviewInput) {
      if (input.source.type === "package") {
        const spec = yield* validatePackage(input.source.package)
        const manifest = yield* npm
          .manifest(spec)
          .pipe(Effect.mapError((error) => failure(`Could not inspect package ${spec}: ${String(error.cause ?? error)}`, "source.package", "UNAVAILABLE")))
        return {
          name: manifest.name ?? packageName(spec),
          ...(manifest.version ?? packageVersion(spec) ? { version: manifest.version ?? packageVersion(spec) } : {}),
          ...(manifest.author ? { publisher: manifest.author } : {}),
          source: { type: "package" as const, target: spec, ...(manifest.version ? { version: manifest.version } : {}) },
          target: spec,
          permissions: [...remotePermissions],
          warning,
        }
      }

      const local = yield* validateLocal(input.source.path)
      const packageJson = yield* loadPackageJson(fs, local.target)
      const name = typeof packageJson.name === "string" ? packageJson.name : path.basename(local.target)
      const version = typeof packageJson.version === "string" ? packageJson.version : undefined
      const publisher = author(packageJson.author)
      return {
        name,
        ...(version ? { version } : {}),
        ...(publisher ? { publisher } : {}),
        source: { type: "local" as const, path: local.entrypoint },
        target: local.target,
        permissions: [...remotePermissions],
        warning,
      }
    })

    const install = Effect.fn("PluginManagement.install")(function* (input: PluginSchema.InstallInput) {
      if (!input.approve) return yield* failure("Review and approve the plugin's capabilities before installing.", "approve", "FORBIDDEN")
      if (input.options) {
        yield* Effect.try({ try: () => assertNoSecrets(input.options), catch: (cause) => cause as Failure })
      }

      const inventory = yield* inventoryWhenReady()
      if (input.source.type === "package") {
        const spec = yield* validatePackage(input.source.package)
        const state = yield* entries()
        const existing = state.get(spec)
        if (existing?.added) return yield* failure("This package is already configured.", "source.package", "CONFLICT")
        if (inventory.some((plugin) => plugin.source.type === "package" && plugin.source.target === spec))
          return yield* failure("This package is already active.", "source.package", "CONFLICT")
        const installed = yield* npm
          .add(spec)
          .pipe(Effect.mapError((error) => failure(`Package installation failed: ${String(error.cause ?? error)}`, "source.package", "UNAVAILABLE")))
        const entrypoints = yield* Effect.sync(() => Host.resolve(installed))
        if (!entrypoints.server)
          return yield* failure("The package has no server entrypoint, so it cannot be installed as a plugin.", "source.package", "INVALID")
        const root = yield* fs.resolve(installed.directory)
        const entrypoint = yield* fs.resolve(fileURLToPath(entrypoints.server))
        if (!FSUtil.contains(root, entrypoint))
          return yield* failure(
            "The package entrypoint resolves outside the installed package.",
            "source.package",
            "FORBIDDEN",
          )
        yield* config
          .updatePlugins!({ type: "add", target: spec, options: input.options })
          .pipe(Effect.mapError((error) => failure(`Could not save the plugin configuration: ${error.message}`, "source.package")))
        return
      }

      const local = yield* validateLocal(input.source.path)
      const state = yield* entries()
      if (state.get(local.target)?.added) return yield* failure("This folder is already configured.", "source.path", "CONFLICT")
      yield* config
        .updatePlugins!({ type: "add", target: local.target, options: input.options })
        .pipe(Effect.mapError((error) => failure(`Could not save the plugin configuration: ${error.message}`, "source.path")))
    })

    const remove = Effect.fn("PluginManagement.remove")(function* (input: PluginSchema.TargetInput) {
      const target = input.target.trim()
      if (!target) return yield* failure("A plugin target is required.", "target")
      const inventory = yield* inventoryWhenReady()
      const selected = inventory.find(
        (plugin) =>
          plugin.id === target ||
          plugin.source.type === "package" && plugin.source.target === target ||
          plugin.source.type === "local" && (plugin.source.path === target || path.dirname(plugin.source.path) === target),
      )
      if (selected?.source.type === "builtin" || selected?.source.type === "sdk")
        return yield* failure("Built-in and SDK plugins cannot be uninstalled.", "target", "FORBIDDEN")
      const state = yield* entries()
      const configured = state.get(target) ?? (selected ? state.get(knownTarget(selected, state) ?? "") : undefined)
      if (!configured?.added)
        return yield* failure(
          "This plugin was discovered automatically and is not listed in the global configuration. Remove its folder or config entry instead.",
          "target",
          "NOT_FOUND",
        )
      yield* config
        .updatePlugins!({ type: "remove", target: configured.target })
        .pipe(Effect.mapError((error) => failure(`Could not remove the plugin configuration: ${error.message}`, "target")))
    })

    const setEnabled = Effect.fn("PluginManagement.setEnabled")(function* (input: PluginSchema.EnabledInput) {
      const target = input.target.trim()
      if (!target) return yield* failure("A plugin target is required.", "target")
      const inventory = yield* inventoryWhenReady()
      const selected = inventory.find(
        (plugin) =>
          plugin.id === target ||
          plugin.source.type === "package" && plugin.source.target === target ||
          plugin.source.type === "local" && (plugin.source.path === target || path.dirname(plugin.source.path) === target),
      )
      if (selected?.source.type === "builtin" || selected?.source.type === "sdk")
        return yield* failure("Built-in and SDK plugins cannot be disabled.", "target", "FORBIDDEN")
      const state = yield* entries()
      const configured = state.get(target) ?? (selected ? state.get(knownTarget(selected, state) ?? "") : undefined)
      const resolved = configured?.target ?? target
      if (!configured && !selected)
        return yield* failure("The plugin is not in the current inventory.", "target", "NOT_FOUND")
      if (input.enabled && !configured?.added && !path.isAbsolute(resolved))
        return yield* failure("The plugin has no global configuration entry to enable.", "target", "NOT_FOUND")
      yield* config
        .updatePlugins!({ type: input.enabled ? "enable" : "disable", target: resolved })
        .pipe(Effect.mapError((error) => failure(`Could not update the plugin state: ${error.message}`, "target")))
    })

    const configure = Effect.fn("PluginManagement.configure")(function* (input: PluginSchema.ConfigureInput) {
      const target = input.target.trim()
      if (!target) return yield* failure("A plugin target is required.", "target")
      yield* Effect.try({ try: () => assertNoSecrets(input.options), catch: (cause) => cause as Failure })
      const state = yield* entries()
      const configured = state.get(target)
      if (!configured?.added)
        return yield* failure("This plugin has no global configuration entry to update.", "target", "NOT_FOUND")
      yield* config
        .updatePlugins!({ type: "configure", target: configured.target, options: input.options })
        .pipe(Effect.mapError((error) => failure(`Could not save plugin options: ${error.message}`, "target")))
    })

    return Service.of({ list, preview, install, remove, setEnabled, configure })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Config.node, FSUtil.node, Npm.node, Plugin.node],
})
