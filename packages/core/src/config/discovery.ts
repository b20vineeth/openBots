export * as ConfigDiscovery from "./discovery.js"

import os from "os"
import path from "path"
import { Effect } from "effect"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { Location } from "../location.js"
import { AbsolutePath } from "../schema.js"
import type { Options } from "../config.js"

/** The project directory OpenBots owns. */
export const projectDirectory = ".openbots"

/** The project directory an earlier release used, read but never written. */
export const legacyProjectDirectory = ".opencode"

export const names = ["openbots.json", "openbots.jsonc"]

/**
 * File names written by the OpenCode generations this product descends from. They keep loading, at
 * lower priority than the OpenBots document beside them, so an existing installation does not lose
 * its configuration when it starts using the canonical namespace.
 */
export const legacyNames = ["opencode.json", "opencode.jsonc"]

/** Every configuration file name that is read, lowest priority first. */
export const readNames = [...legacyNames, ...names]

/** Eligible sources in priority order, including paths that may appear later. */
export interface Sources {
  readonly system?: { readonly path: AbsolutePath; readonly present: boolean }
  /** macOS MDM managed preferences plist (`ai.openbots.managed`), when one is deployed. */
  readonly preferences?: AbsolutePath
  readonly global?: AbsolutePath
  readonly explicit?: AbsolutePath
  readonly direct: readonly AbsolutePath[]
  /**
   * Legacy documents beside a direct one. They load through `direct`'s directory, but only these
   * explicit paths put them under the watcher, which is what makes editing one reload the config.
   */
  readonly legacyDirect: readonly AbsolutePath[]
  readonly project: readonly { readonly path: AbsolutePath; readonly present: boolean }[]
  /** Project directories an earlier release owned. Read and watched, never written. */
  readonly legacyProject: readonly { readonly path: AbsolutePath; readonly present: boolean }[]
  readonly claude: readonly AbsolutePath[]
  readonly agents: readonly AbsolutePath[]
}

/** Platform system configuration directory (`/Library/Application Support/openbots`, `/etc/openbots`, `%ProgramData%\openbots`). */
export function systemDirectory(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env) {
  if (platform === "darwin") return AbsolutePath.make("/Library/Application Support/openbots")
  if (platform === "win32") return AbsolutePath.make(path.join(env.ProgramData || "C:\\ProgramData", "openbots"))
  return AbsolutePath.make("/etc/openbots")
}

/**
 * The system directory an earlier release used. It is read below the canonical one so a machine
 * policy written for OpenCode still applies while the administrator migrates it.
 */
export function legacySystemDirectory(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env) {
  return AbsolutePath.make(path.join(path.dirname(systemDirectory(platform, env)), "opencode"))
}

/** macOS MDM managed preferences plists, most specific first; the first one present wins. */
export function preferencePaths(user: string) {
  return [
    AbsolutePath.make(path.join("/Library/Managed Preferences", user, "ai.openbots.managed.plist")),
    AbsolutePath.make("/Library/Managed Preferences/ai.openbots.managed.plist"),
  ]
}

/** The managed preference plists an earlier release read, used only when no OpenBots profile exists. */
export function legacyPreferencePaths(user: string) {
  return [
    AbsolutePath.make(path.join("/Library/Managed Preferences", user, "ai.opencode.managed.plist")),
    AbsolutePath.make("/Library/Managed Preferences/ai.opencode.managed.plist"),
  ]
}

/** Windows paths compare case-insensitively; POSIX paths do not. */
const comparable = (value: string) => (process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value))

// Keys macOS and MDM profiles inject into managed preferences that are not OpenBots config.
const preferenceMetadata = new Set([
  "PayloadDisplayName",
  "PayloadIdentifier",
  "PayloadType",
  "PayloadUUID",
  "PayloadVersion",
  "_manualProfile",
])

/** Removes MDM payload metadata from `plutil -convert json` output. */
export function stripPreferenceMetadata(json: string) {
  const parsed: unknown = JSON.parse(json)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json
  return JSON.stringify(Object.fromEntries(Object.entries(parsed).filter(([key]) => !preferenceMetadata.has(key))))
}

export const discover = Effect.fn("ConfigDiscovery.discover")(function* (options?: Options) {
  const fs = yield* FSUtil.Service
  const global = yield* Global.Service
  const location = yield* Location.Service
  const system = (() => {
    if (options?.system === false) return
    if (typeof options?.system === "string") return AbsolutePath.make(path.resolve(options.system))
    return systemDirectory()
  })()
  const globalDirectory = AbsolutePath.make(global.config)
  const globalAgentsDirectory = AbsolutePath.make(path.join(global.home, ".agents"))
  const globalClaudeDirectory = AbsolutePath.make(path.join(global.home, ".claude"))
  const configDirectories = [...(system ? [system] : []), globalDirectory]
  const globalRoots = yield* Effect.forEach(
    [...configDirectories, globalClaudeDirectory, globalAgentsDirectory],
    (item) => fs.resolve(item),
  )
  const current = yield* fs.resolve(location.directory)
  // The home-level OpenBots directory holds application state (plans, requirements, seeded skills),
  // so it is never a project configuration root. A project kept under the home directory would
  // otherwise inherit that state as its own configuration.
  const stateHomes = [global.home, os.homedir()].map((directory) => comparable(directory))
  const directories =
    globalRoots.slice(0, configDirectories.length).includes(current) || options?.project === false
      ? []
      : (yield* fs.up({ targets: ["."], start: location.directory }).pipe(Effect.orDie)).filter(
          (directory) => !stateHomes.includes(comparable(directory)),
        )
  const discovered = yield* Effect.forEach(directories, (directory) =>
    Effect.gen(function* () {
      // Resolve the parent too: missing children must honor symlinked global roots.
      const parent = yield* fs.resolve(directory)
      return yield* Effect.forEach(
        [".claude", ".agents", projectDirectory, legacyProjectDirectory, ...names.toReversed()],
        (name) =>
        fs
          .resolve(path.join(parent, name))
          .pipe(Effect.map((resolved) => ({ item: AbsolutePath.make(path.join(directory, name)), resolved }))),
      )
    }),
  ).pipe(
    Effect.map((items) => items.flat()),
    Effect.orDie,
  )

  const globalEnabled = options?.global !== false
  const globalFiles = yield* Effect.forEach(
    configDirectories.flatMap((directory) => names.map((name) => path.join(directory, name))),
    (file) => fs.resolve(file),
  )
  // Global sources must not re-enter through the project walk.
  const visible = discovered
    .filter(({ resolved }) =>
      globalEnabled
        ? !globalRoots.includes(resolved) && !globalFiles.includes(resolved)
        : !globalRoots.some((root) => resolved === root || resolved.startsWith(root + path.sep)),
    )
    .map(({ item }) => item)

  // A custom system directory replaces platform discovery, so it also skips host MDM preferences.
  const managedPreferences =
    globalEnabled && (options?.system ?? true) === true && process.platform === "darwin"
  const preferenceUser = managedPreferences
    ? yield* Effect.try(() => os.userInfo().username).pipe(Effect.orElseSucceed(() => "user"))
    : undefined
  const preferences = preferenceUser
    ? ((yield* Effect.filter(preferencePaths(preferenceUser), fs.isFile)).at(0) ??
      (yield* Effect.filter(legacyPreferencePaths(preferenceUser), fs.isFile)).at(0))
    : undefined

  return {
    system: globalEnabled && system ? { path: system, present: yield* fs.isDir(system) } : undefined,
    preferences,
    global: globalEnabled ? globalDirectory : undefined,
    explicit: options?.file ? AbsolutePath.make(path.resolve(options.file)) : undefined,
    direct: visible
      .filter((item) => ![".agents", ".claude", projectDirectory, legacyProjectDirectory].includes(path.basename(item)))
      .toReversed(),
    // Reading a legacy document already happens per directory in `Config.load`; these paths exist for
    // the watcher, so an edit to one is noticed exactly like an edit to the canonical document.
    legacyDirect: [
      ...new Set(
        visible
          .filter((item) => ![".agents", ".claude", projectDirectory, legacyProjectDirectory].includes(path.basename(item)))
          .map((item) => path.dirname(item))
          .flatMap((directory) => legacyNames.map((name) => path.join(directory, name)))
          .map((file) => AbsolutePath.make(file)),
      ),
    ],
    project: yield* Effect.forEach(
      visible.filter((item) => path.basename(item) === projectDirectory).toReversed(),
      (directory) => fs.isDir(directory).pipe(Effect.map((present) => ({ path: directory, present }))),
    ),
    // A project that has not migrated keeps loading its `.opencode` directory, below the canonical one.
    legacyProject: yield* Effect.forEach(
      visible.filter((item) => path.basename(item) === legacyProjectDirectory).toReversed(),
      (directory) => fs.isDir(directory).pipe(Effect.map((present) => ({ path: directory, present }))),
    ),
    claude:
      options?.claude === false
        ? []
        : [
            ...new Set([
              ...(globalEnabled ? [globalClaudeDirectory] : []),
              ...visible.filter((item) => path.basename(item) === ".claude").toReversed(),
            ]),
          ],
    agents: [
      ...new Set([
        ...(globalEnabled ? [globalAgentsDirectory] : []),
        ...visible.filter((item) => path.basename(item) === ".agents").toReversed(),
      ]),
    ],
  } satisfies Sources
})
