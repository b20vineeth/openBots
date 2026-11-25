import { Schema } from "effect"
import { ExtensionError } from "./error"

const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum))

/** A path inside the archive: relative, slash-separated, and never climbing out (`..`). */
const path = text(1_024).check(Schema.isPattern(/^(?!.*(?:^|\/)\.\.(?:\/|$))[^/\\:][^\\:]*$/))

/** Platforms an extension can name in its manifest. `linux` covers Linux and every other desktop platform. */
export const Platform = Schema.Literals(["windows", "macos", "linux"])

export type Platform = typeof Platform.Type

/**
 * Permissions are `area.operation` names chosen from the documented set, e.g. `project.read` or
 * `storage.extension`. The manifest only declares them; the host decides what each one admits.
 */
const permission = text(64).check(Schema.isPattern(/^[a-z][a-z0-9]*(\.[a-z0-9]+)+$/))

/** `manifest.json` at the root of an installed extension archive. */
export const Manifest = Schema.Struct({
  schema: Schema.Literal("openbots.gui-extension/1"),
  id: text(128).check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/)),
  name: text(256),
  version: text(128),
  /** Who publishes the extension, shown with the other metadata. */
  publisher: Schema.optionalKey(text(256)),
  description: Schema.optionalKey(text(2_048)),
  /**
   * CommonJS bundle a future installed-renderer host would evaluate. Optional, and evaluated by
   * nothing today: an extension whose only window presence is a declarative `ui` document needs no
   * bundle at all.
   */
  renderer: Schema.optionalKey(path),
  /** CommonJS bundle the main host evaluates; it exports `default` (the setup) and optionally `i18n`. */
  main: Schema.optionalKey(path),
  style: Schema.optionalKey(path),
  /**
   * Declarative UI contribution. The host validates the document named here and the window renders it
   * from its own components, so no extension code runs in the OpenBots renderer.
   */
  ui: Schema.optionalKey(path),
  /** Modules each bundle may `require`; the hosts supply them. */
  imports: Schema.Struct({
    renderer: Schema.Array(Schema.String),
    main: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  /**
   * What the extension needs from the build it is installed into. Omitting a field places no
   * requirement; an empty platform list is refused rather than read as "anywhere".
   */
  compatibility: Schema.optionalKey(
    Schema.Struct({
      platforms: Schema.optionalKey(
        Schema.Array(Platform).check(Schema.isMinLength(1), Schema.isMaxLength(3)),
      ),
      /** Oldest OpenBots version the extension runs on, compared segment by segment. */
      minAppVersion: Schema.optionalKey(text(64)),
    }),
  ),
  /** Capabilities the extension asks for, shown before installation and never silently granted. */
  permissions: Schema.optionalKey(
    Schema.Array(permission).check(
      Schema.isMaxLength(64),
      // Repeating a permission says nothing new, so the manifest names each one once.
      Schema.makeFilter((values: readonly string[]) => new Set(values).size === values.length),
    ),
  ),
})

export type Manifest = typeof Manifest.Type

export const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(Manifest))

/** The build an installation is judged against. */
export interface Host {
  readonly platform: Platform
  readonly version: string
}

/** Numeric segments, so `2.0.20` sorts above `2.0.9`; a pre-release suffix does not compare. */
export function compareVersions(left: string, right: string) {
  const segments = (value: string) =>
    value
      .split(/[-+]/, 1)[0]!
      .split(/[^0-9]+/)
      .filter(Boolean)
      .map(Number)

  const a = segments(left)
  const b = segments(right)

  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const one = a[index] ?? 0
    const other = b[index] ?? 0

    if (one !== other) return one < other ? -1 : 1
  }

  return 0
}

/**
 * Why this extension cannot run on this build, if it cannot. A build that cannot report its own
 * version refuses an extension with a minimum rather than assuming it is new enough.
 */
export function compatibilityFailure(manifest: Manifest, host: Host) {
  const platforms = manifest.compatibility?.platforms

  if (platforms && !platforms.includes(host.platform))
    return new ExtensionError("incompatiblePlatform", {
      message: `Requires ${platforms.join(", ")}; this build is ${host.platform}.`,
    })

  const minimum = manifest.compatibility?.minAppVersion

  if (minimum && (host.version === "" || compareVersions(host.version, minimum) < 0))
    return new ExtensionError("incompatibleVersion", {
      message: `Requires OpenBots ${minimum} or newer; this build is ${host.version || "unknown"}.`,
    })

  return undefined
}

/** Archive paths are relative, slash-separated, and never climb out of the archive. */
export function archivePath(value: string) {
  if (
    !value ||
    value.includes("\\") ||
    value.includes(":") ||
    /[\u0000-\u001f]/.test(value) ||
    value.startsWith("/") ||
    value.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new ExtensionError("invalidPath")

  return value
}
