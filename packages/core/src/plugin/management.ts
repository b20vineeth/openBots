export * as PluginManagement from "./management.js"

import { Host } from "@openbots/plugin/host"
import { Document, type Entry } from "@openbots/schema/config"
import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Plugin as PluginSchema } from "@openbots/schema/plugin"
import type { Project } from "@openbots/schema/project"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"
import { Npm } from "@openbots/util/npm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import path from "path"
import { fileURLToPath } from "url"
import { Config } from "../config.js"
import { ExtensionApproval as Approvals } from "../extension-repository/approval.js"
import { Plugin } from "../plugin.js"

export class Failure extends Schema.TaggedError<Failure>()("PluginManagement.Failure", {
  code: Schema.Literals(["INVALID", "NOT_FOUND", "CONFLICT", "FORBIDDEN", "UNAVAILABLE"]),
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

/** Who performs the operation: the verified caller the server established, never the payload. */
type Caller = {
  readonly actor?: string
  readonly projectID?: Project.ID
}

export interface Interface {
  /** The live inventory plus configured plugins that are currently disabled. */
  readonly list: () => Effect.Effect<PluginSchema.Info[]>
  /** Validates an installation source and returns the metadata the confirmation dialog displays. */
  readonly preview: (input: PluginSchema.PreviewInput) => Effect.Effect<PluginSchema.Preview, Failure>
  /** Asks the backend to record an approval the caller can then answer. */
  readonly requestApproval: (input: PluginSchema.ApprovalInput & Caller) => Effect.Effect<ExtensionApproval.View, Failure>
  readonly install: (input: PluginSchema.InstallInput & Caller) => Effect.Effect<void, Failure>
  readonly remove: (input: PluginSchema.TargetInput & Caller) => Effect.Effect<void, Failure>
  readonly setEnabled: (input: PluginSchema.EnabledInput & Caller) => Effect.Effect<void, Failure>
  readonly configure: (input: PluginSchema.ConfigureInput & Caller) => Effect.Effect<void, Failure>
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

/** A global plugin target, spelled the same way when it is approved and when it is spent. */
export const describeTarget = (target: string) => (path.isAbsolute(target) ? `local:${target}` : target)

/** JSON with sorted keys, so the same options always produce the same digest. */
const canonical = (value: unknown): string => {
  if (value === undefined || value === null) return "null"
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`
  }
  return JSON.stringify(String(value))
}

const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex")

/** Bounds a folder digest so approving a huge tree fails closed instead of stalling the server. */
const digestFiles = 2_000
const digestBytes = 32 * 1024 * 1024

/**
 * Every file a local plugin folder would install, by relative path and content. A folder can change
 * without its path or its package version changing, so the installation approval is bound to these
 * bytes. Dependencies and dot-directories are not part of what runs from the folder itself.
 */
async function folderDigest(root: string) {
  const hash = createHash("sha256")
  let files = 0
  let total = 0
  const walk = async (relative: string): Promise<void> => {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true })
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name === "node_modules" || entry.name.startsWith(".")) continue
      const next = relative ? path.join(relative, entry.name) : entry.name
      if (entry.isDirectory()) {
        await walk(next)
        continue
      }
      if (!entry.isFile()) continue
      files += 1
      if (files > digestFiles) throw failure("The plugin folder has too many files to approve.", "source.path")
      const bytes = await readFile(path.join(root, next))
      total += bytes.byteLength
      if (total > digestBytes) throw failure("The plugin folder is too large to approve.", "source.path")
      hash.update(`${next.replaceAll(path.sep, "/")}\0${bytes.byteLength}\0`)
      hash.update(bytes)
    }
  }
  await walk("")
  return hash.digest("hex")
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const npm = yield* Npm.Service
    const config = yield* Config.Service
    const plugins = yield* Plugin.Service
    const approvals = yield* Approvals.Service

    const entries = () => config.entries().pipe(Effect.map((value) => configured(value)))

    // A request can arrive while the supervisor is still activating plugins, and the inventory is
    // published only when that batch settles. Every management read waits for it instead of
    // reporting an empty list; the wait is the lifecycle's own latch, not a poll.
    const inventoryWhenReady = Effect.fnUntraced(function* () {
      yield* plugins.awaitActivation
      return yield* plugins.list()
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

    /**
     * Everything an installation approval is bound to. The options digest and the resolved source
     * digest are part of it, so changing the options, the package version, or the local package
     * that would be installed invalidates an existing approval.
     */
    const installPlan = Effect.fnUntraced(function* (
      source: PluginSchema.InstallSource,
      options: Record<string, unknown> | undefined,
    ) {
      const withOptions = digest(canonical(options ?? {}))
      if (source.type === "package") {
        const spec = yield* validatePackage(source.package)
        const manifest = yield* npm
          .manifest(spec)
          .pipe(
            Effect.mapError((error) =>
              failure(`Could not inspect package ${spec}: ${String(error.cause ?? error)}`, "source.package", "UNAVAILABLE"),
            ),
          )
        const version = manifest.version ?? packageVersion(spec)
        return {
          spec,
          target: spec,
          request: {
            operation: "install" as const,
            kind: "plugin" as const,
            target: spec,
            scope: { type: "global" as const },
            source: spec,
            ...(version ? { version } : {}),
            digest: digest(`${spec}@${version ?? ""}|${withOptions}`),
            permissions: [...remotePermissions],
            dependencies: [],
            scripts: [],
            credentials: [],
          },
        }
      }

      const local = yield* validateLocal(source.path)
      const packageJson = yield* loadPackageJson(fs, local.target)
      const content = yield* Effect.promise(() => folderDigest(local.target))
      const version = typeof packageJson.version === "string" ? packageJson.version : undefined
      return {
        spec: local.target,
        target: local.target,
        request: {
          operation: "install" as const,
          kind: "plugin" as const,
          target: local.target,
          scope: { type: "global" as const },
          source: describeTarget(local.target),
          ...(version ? { version } : {}),
          digest: digest(`${content}|${withOptions}`),
          permissions: [...remotePermissions],
          dependencies: [],
          scripts: [],
          credentials: [],
        },
      }
    })

    /** Spends the caller's approval for exactly this request; anything else is refused. */
    const spend = Effect.fnUntraced(function* (
      approval: string,
      request: ExtensionApproval.Request,
      caller: Caller,
    ) {
      const decoded = Schema.decodeUnknownOption(ExtensionApproval.ID)(approval)
      if (Option.isNone(decoded))
        return yield* failure(
          "A plugin operation needs a server-issued approval. Request one and answer it before retrying.",
          "approval",
          "FORBIDDEN",
        )
      return yield* approvals
        .consume({
          id: decoded.value,
          request,
          actor: caller.actor ?? "unknown",
          ...(caller.projectID ? { projectID: caller.projectID } : {}),
        })
        .pipe(
          Effect.mapError((error) =>
            failure(error.message, "approval", error.code === "CHANGED" ? "CONFLICT" : "FORBIDDEN"),
          ),
        )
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

    /**
     * Records what the caller is asking to do. The caller supplies the intent only: the source, the
     * version, the resolved target and the options digest come from the backend's own inspection.
     */
    const requestApproval = Effect.fn("PluginManagement.requestApproval")(function* (input: PluginSchema.ApprovalInput & Caller) {
      if (input.action === "install") {
        if (!input.source) return yield* failure("Choose a plugin source to approve.", "source")
        const plan = yield* installPlan(input.source, input.options)
        return yield* approvals.submit({
          request: plan.request,
          requestedBy: input.actor ?? "unknown",
          ...(input.projectID ? { projectID: input.projectID } : {}),
        })
      }

      const target = (input.target ?? "").trim()
      if (!target) return yield* failure("A plugin target is required.", "target")
      const inventory = yield* inventoryWhenReady()
      const selected = inventory.find(
        (plugin) =>
          plugin.id === target ||
          plugin.source.type === "package" && plugin.source.target === target ||
          plugin.source.type === "local" && (plugin.source.path === target || path.dirname(plugin.source.path) === target),
      )
      const state = yield* entries()
      // A disabled plugin leaves the inventory but keeps its configuration entry, and enabling it is
      // exactly the case that needs approval, so the configured target is enough here.
      const configured = state.get(target) ?? (selected ? state.get(knownTarget(selected, state) ?? "") : undefined)
      if (!selected && !configured)
        return yield* failure("The plugin is not in the current inventory.", "target", "NOT_FOUND")
      const resolved = configured?.target ?? target
      return yield* approvals.submit({
        request: {
          operation: input.action,
          kind: "plugin",
          target: resolved,
          scope: { type: "global" },
          source: describeTarget(resolved),
          ...(selected?.source.type === "package" && selected.source.version ? { version: selected.source.version } : {}),
          permissions: [...remotePermissions],
          dependencies: [],
          scripts: [],
          credentials: [],
        },
        requestedBy: input.actor ?? "unknown",
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })
    })

    const installOnce = Effect.fnUntraced(function* (input: PluginSchema.InstallInput & Caller) {
      if (input.options) {
        yield* Effect.try({ try: () => assertNoSecrets(input.options), catch: (cause) => cause as Failure })
      }
      const plan = yield* installPlan(input.source, input.options)
      yield* spend(input.approval, plan.request, input)
      yield* approvals.audit({
        event: "installation.started",
        actor: input.actor ?? "unknown",
        outcome: "started",
        operation: "install",
        kind: "plugin",
        target: plan.target,
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })

      const inventory = yield* inventoryWhenReady()
      if (input.source.type === "package") {
        const spec = plan.spec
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
        yield* recordInstalled(input, plan.target)
        return
      }

      const local = yield* validateLocal(input.source.path)
      const state = yield* entries()
      if (state.get(local.target)?.added) return yield* failure("This folder is already configured.", "source.path", "CONFLICT")
      yield* config
        .updatePlugins!({ type: "add", target: local.target, options: input.options })
        .pipe(Effect.mapError((error) => failure(`Could not save the plugin configuration: ${error.message}`, "source.path")))
      yield* recordInstalled(input, local.target)
    })

    /** Records the refusal itself, so a failed installation is evidence rather than a silent error. */
    const install = Effect.fn("PluginManagement.install")(function* (input: PluginSchema.InstallInput & Caller) {
      return yield* installOnce(input).pipe(
        Effect.tapError((error) =>
          approvals.audit({
            event: "installation.failed",
            actor: input.actor ?? "unknown",
            outcome: error.code,
            operation: "install",
            kind: "plugin",
            target: input.source.type === "package" ? input.source.package : input.source.path,
            detail: error.message,
            ...(input.projectID ? { projectID: input.projectID } : {}),
          }),
        ),
      )
    })

    const recordInstalled = Effect.fnUntraced(function* (input: Caller, target: string) {
      yield* approvals.audit({
        event: "installation.completed",
        actor: input.actor ?? "unknown",
        outcome: "installed",
        operation: "install",
        kind: "plugin",
        target,
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })
    })

    const remove = Effect.fn("PluginManagement.remove")(function* (input: PluginSchema.TargetInput & Caller) {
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
      yield* spend(
        input.approval,
        {
          operation: "uninstall",
          kind: "plugin",
          target: configured.target,
          scope: { type: "global" },
          source: describeTarget(configured.target),
          ...(selected?.source.type === "package" && selected.source.version ? { version: selected.source.version } : {}),
          permissions: [...remotePermissions],
          dependencies: [],
          scripts: [],
          credentials: [],
        },
        input,
      )
      yield* config
        .updatePlugins!({ type: "remove", target: configured.target })
        .pipe(Effect.mapError((error) => failure(`Could not remove the plugin configuration: ${error.message}`, "target")))
      yield* approvals.audit({
        event: "extension.removed",
        actor: input.actor ?? "unknown",
        outcome: "removed",
        operation: "uninstall",
        kind: "plugin",
        target: configured.target,
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })
    })

    const setEnabled = Effect.fn("PluginManagement.setEnabled")(function* (input: PluginSchema.EnabledInput & Caller) {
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
      // Enabling starts the plugin's code again, so it is a privileged operation; disabling only stops it.
      if (input.enabled)
        yield* spend(
          input.approval ?? "",
          {
            operation: "enable",
            kind: "plugin",
            target: resolved,
            scope: { type: "global" },
            source: describeTarget(resolved),
            ...(selected?.source.type === "package" && selected.source.version ? { version: selected.source.version } : {}),
            permissions: [...remotePermissions],
            dependencies: [],
            scripts: [],
            credentials: [],
          },
          input,
        )
      yield* config
        .updatePlugins!({ type: input.enabled ? "enable" : "disable", target: resolved })
        .pipe(Effect.mapError((error) => failure(`Could not update the plugin state: ${error.message}`, "target")))
      yield* approvals.audit({
        event: input.enabled ? "extension.enabled" : "extension.disabled",
        actor: input.actor ?? "unknown",
        outcome: input.enabled ? "enabled" : "disabled",
        operation: input.enabled ? "enable" : "disable",
        kind: "plugin",
        target: resolved,
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })
    })

    const configure = Effect.fn("PluginManagement.configure")(function* (input: PluginSchema.ConfigureInput & Caller) {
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
      yield* approvals.audit({
        event: "permissions.changed",
        actor: input.actor ?? "unknown",
        outcome: "configured",
        operation: "configure",
        kind: "plugin",
        target: configured.target,
        // Option values are never recorded, only the names that changed.
        detail: Object.keys(input.options).join(", "),
        ...(input.projectID ? { projectID: input.projectID } : {}),
      })
    })

    return Service.of({ list, preview, requestApproval, install, remove, setEnabled, configure })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Config.node, FSUtil.node, Npm.node, Plugin.node, Approvals.node],
})
