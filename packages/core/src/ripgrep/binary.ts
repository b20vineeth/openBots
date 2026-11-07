import { chmod, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { Context, Duration, Effect, Exit, Layer, Schema } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Global } from "@openbots/util/global"
import { which } from "../util/which.js"
import { extractArchive, extractedExecutable, sha256, sha256File } from "./archive.js"
import binding, { type Binding } from "./binding.js"
import { archiveURL, cacheKey, executableName, targetFor, type Release, VERSION } from "./release.js"

/**
 * Locates the ripgrep executable a search runs. Packaged builds carry a verified copy, so they never
 * download a binary at runtime: the bundled resource wins over PATH so packaged behaviour stays
 * identical across machines, and a cache entry is only used when its bytes match the pinned release.
 */
export namespace RipgrepBinary {
  export class UnavailableError extends Schema.TaggedError<UnavailableError>()("RipgrepBinary.UnavailableError", {
    reason: Schema.Literals([
      "not_found",
      "unsupported_platform",
      "checksum_mismatch",
      "download_disabled",
      "invalid_binary",
    ]),
    platform: Schema.String,
    arch: Schema.String,
    /** Every location considered before giving up, so a bug report can show what was tried. */
    searched: Schema.Array(Schema.String),
    message: Schema.String,
    hint: Schema.String,
  }) {}

  interface Interface {
    readonly filepath: Effect.Effect<string, UnavailableError>
  }

  export class Service extends Context.Service<Service, Interface>()("@openbots/RipgrepBinary") {}

  /**
   * Resolution inputs. `binding` stands in for the bundled executable's metadata built into the
   * application: production omits it, so the compile-time binding applies, while a source checkout
   * has no binding to resolve and a test supplies one to reach the bundled branch. Nothing is stored
   * globally, so configurations in the same process stay independent.
   */
  export type Options = {
    readonly bin: string
    readonly workspace: string
    readonly binding?: Binding
  }

  const hints = {
    not_found:
      "Install ripgrep and put rg on PATH, or point openbots_RIPGREP_PATH at a ripgrep executable. Repository search stays unavailable until then.",
    unsupported_platform:
      "Install ripgrep and put rg on PATH, or point openbots_RIPGREP_PATH at a ripgrep executable for this platform.",
    checksum_mismatch:
      "Refusing to run a ripgrep binary that does not match the audited release. Reinstall OpenBots Editor, or set openbots_RIPGREP_PATH to a binary you trust.",
    download_disabled:
      "Packaged applications never download ripgrep. Install ripgrep on PATH, or set openbots_RIPGREP_PATH.",
    invalid_binary: "Install ripgrep and put rg on PATH, or point openbots_RIPGREP_PATH at a ripgrep executable.",
  } as const

  export const layer = Layer.effect(
    Service,
    Effect.gen(function* () {
      const global = yield* Global.Service
      return Service.of({ filepath: yield* cachedSuccess(resolve({ bin: global.bin, workspace: process.cwd() })) })
    }),
  )

  /**
   * A layer over one cache root and workspace root, so tests can resolve without the machine's real
   * global directory and without depending on where the test process happens to run.
   */
  export const configured = (input: Options) =>
    Layer.effect(
      Service,
      Effect.gen(function* () {
        return Service.of({ filepath: yield* cachedSuccess(resolve(input)) })
      }),
    )

  /**
   * Memoizes a resolution once it succeeds, but never memoizes a failure, so the same service instance
   * recovers when the environment is repaired instead of repeating one transient failure for the life
   * of the process. Concurrent callers still join a single in-flight attempt, so a burst of searches
   * does not race the filesystem.
   */
  function cachedSuccess<A, E, R>(self: Effect.Effect<A, E, R>) {
    return Effect.map(
      Effect.cachedInvalidateWithTTL(self, (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)),
      // The invalidation effect is unused: a failure is already expired, and a success is final.
      (cached) => cached[0],
    )
  }

  function resolve(input: Options): Effect.Effect<string, UnavailableError> {
    const platform = process.platform
    const arch = process.arch
    // The chain reports what it tried, so an unusable environment produces a diagnosis rather than a crash.
    return Effect.tryPromise({
      try: () => locate(input),
      catch: (cause) =>
        cause instanceof UnavailableError
          ? cause
          : new UnavailableError({
              reason: "invalid_binary",
              platform,
              arch,
              searched: [],
              message: cause instanceof Error ? cause.message : String(cause),
              hint: hints.invalid_binary,
            }),
    })
  }

  async function locate(input: Options): Promise<string> {
    const bin = input.bin
    const platform = process.platform
    const arch = process.arch
    const target = targetFor(platform, arch)
    const name = executableName(platform)
    const searched: string[] = []
    const unavailable = (reason: keyof typeof hints, message: string) =>
      new UnavailableError({ reason, platform, arch, searched: [...searched], message, hint: hints[reason] })

    // 1. Explicit packaged binary path: the seam for an installer that provisions its own rg.
    const explicit = process.env.openbots_RIPGREP_PATH
    if (explicit) {
      searched.push(`openbots_RIPGREP_PATH: ${explicit}`)
      const trusted = await trustedExecutable(explicit, input.workspace)
      if (trusted) return trusted
    }

    // 2. Bundled application resource, verified against the pinned release before it is installed.
    //    An injected binding replaces the compile-time one for this resolution only.
    const bundled = input.binding ?? binding
    if (bundled) {
      // Recorded before validation so a rejected asset still reports which copy was inspected.
      searched.push(`bundled: ${bundled.path} (${bundled.version})`)
      if (!target) throw unsupported(platform, arch, searched)
      if (bundled.version !== VERSION || bundled.sha256 !== target.executable)
        throw unavailable(
          "checksum_mismatch",
          `The bundled ripgrep (${bundled.version}, ${bundled.sha256.slice(0, 16)}) is not the audited ${VERSION} release for ${target.triple}.`,
        )
      return install(bin, bundled.path, target)
    }

    // 3. System PATH.
    const system = which(name)
    if (system) {
      searched.push(`PATH: ${system}`)
      const trusted = await trustedExecutable(system, input.workspace)
      if (trusted) return trusted
    }

    // 4. Existing verified cache: bytes must match the pinned executable, so a substituted file is skipped.
    if (target) {
      const cached = await verifiedCache(bin, target)
      if (cached) return cached
    }

    // 5. Development-only download behind an explicit opt-in, never in a packaged desktop app.
    if (process.env.openbots_RIPGREP_DOWNLOAD === "1") {
      searched.push("download: openbots_RIPGREP_DOWNLOAD=1")
      if (process.env.openbots_CLIENT === "desktop")
        throw unavailable(
          "download_disabled",
          "Refusing to download ripgrep for the desktop application; packaged builds must use their bundled copy.",
        )
      if (!target) throw unsupported(platform, arch, searched)
      return download(bin, target, searched)
    }

    // 6. Typed, actionable failure. Search reports this message instead of taking the server down.
    if (!target) throw unsupported(platform, arch, searched)
    throw unavailable(
      "not_found",
      `ripgrep ${name} was not found in a packaged resource, on PATH, or in the verified cache at ${cacheDirectory(bin, target)}.`,
    )
  }

  function unsupported(platform: string, arch: string, searched: readonly string[]) {
    return new UnavailableError({
      reason: "unsupported_platform",
      platform,
      arch,
      searched: [...searched],
      message: `No ripgrep release is published for ${platform}-${arch}.`,
      hint: hints.unsupported_platform,
    })
  }

  function cacheDirectory(bin: string, target: Release) {
    return path.join(bin, "ripgrep", cacheKey(target))
  }

  /**
   * Only absolute, regular, executable files outside the workspace are trusted. A repository can ship
   * a file named `rg`, so a candidate inside the directory being searched is never executed.
   */
  async function trustedExecutable(candidate: string, workspace: string) {
    if (!path.isAbsolute(candidate)) return undefined
    if (process.platform === "win32" && path.extname(candidate).toLowerCase() !== ".exe") return undefined
    const resolved = await realpath(candidate).catch(() => undefined)
    if (!resolved) return undefined
    // Canonicalize the workspace too: on macOS /var is a symlink to /private/var, so comparing a
    // resolved candidate with the raw workspace would let a repository-local binary through.
    const root = await realpath(workspace).catch(() => workspace)
    if (inside(root, resolved)) return undefined
    const info = await stat(resolved).catch(() => undefined)
    if (!info?.isFile()) return undefined
    if (process.platform !== "win32" && (info.mode & 0o111) === 0) return undefined
    return resolved
  }

  function inside(directory: string, candidate: string) {
    // A workspace rooted at a filesystem root cannot exclude anything, and every install location
    // would otherwise be refused.
    if (path.parse(directory).root === directory) return false
    const relative = path.relative(directory, candidate)
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
  }

  async function verifiedCache(bin: string, target: Release) {
    const name = executableName(process.platform)
    for (const candidate of [path.join(cacheDirectory(bin, target), name), path.join(bin, name)]) {
      if (!(await matches(candidate, target.executable))) continue
      // A symlink elsewhere in a shared cache proves content, not provenance.
      const info = await lstat(candidate).catch(() => undefined)
      if (!info?.isFile() || info.isSymbolicLink()) continue
      return candidate
    }
    return undefined
  }

  /** Copies a release executable into the cache, verifying it before the atomic rename and after. */
  async function install(bin: string, source: string, target: Release) {
    const bytes = new Uint8Array(await readFile(source))
    if (sha256(bytes) !== target.executable) throw new Error(`ripgrep does not match the audited release: ${source}`)
    await privateDirectory(path.join(bin, "ripgrep"))
    await privateDirectory(cacheDirectory(bin, target))
    return writeExecutable(cacheDirectory(bin, target), executableName(process.platform), bytes, target.executable)
  }

  async function download(bin: string, target: Release, searched: string[]) {
    const url = archiveURL(target)
    searched.push(`download: ${url}`)
    const response = await fetch(url, { redirect: "follow" })
    if (!response.ok) throw new Error(`ripgrep download failed with HTTP ${response.status}: ${url}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const archived = sha256(bytes)
    if (archived !== target.archived)
      throw new Error(`ripgrep archive checksum mismatch: expected ${target.archived}, received ${archived} (${url})`)

    await privateDirectory(path.join(bin, "ripgrep"))
    const scratch = await mkdtemp(path.join(bin, "ripgrep", "download-"))
    try {
      const archive = path.join(scratch, path.basename(new URL(url).pathname))
      await writeFile(archive, bytes)
      await extractArchive({ archive, target, directory: scratch })
      return await install(bin, extractedExecutable(scratch, target), target)
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  }

  async function writeExecutable(directory: string, name: string, bytes: Uint8Array, expected: string) {
    const destination = path.join(directory, name)
    if (await matches(destination, expected)) return destination
    const temporary = path.join(directory, `${name}.${process.pid}.${crypto.randomUUID()}.tmp`)
    try {
      const file = await open(temporary, "wx", 0o700)
      try {
        await file.writeFile(bytes)
        await file.sync()
      } finally {
        await file.close()
      }
      await chmod(temporary, 0o755)
      await rename(temporary, destination).catch(async (error) => {
        if (!(await matches(destination, expected))) throw error
      })
    } finally {
      await rm(temporary, { force: true })
    }
    return validate(destination, expected)
  }

  async function privateDirectory(directory: string) {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const info = await lstat(directory)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Unsafe ripgrep directory: ${directory}`)
    const uid = typeof process.getuid === "function" ? process.getuid() : undefined
    if (uid !== undefined && info.uid !== uid) throw new Error(`ripgrep directory is owned by another user: ${directory}`)
    await chmod(directory, 0o700)
  }

  async function matches(file: string, expected: string) {
    const info = await stat(file).catch(() => undefined)
    if (!info?.isFile()) return false
    return (await sha256File(file).catch(() => undefined)) === expected
  }

  async function validate(file: string, expected: string) {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Unsafe ripgrep executable: ${file}`)
    const uid = typeof process.getuid === "function" ? process.getuid() : undefined
    if (uid !== undefined && info.uid !== uid) throw new Error(`ripgrep executable is owned by another user: ${file}`)
    if ((await sha256File(file)) !== expected) throw new Error(`Cached ripgrep checksum mismatch: ${file}`)
    await chmod(file, 0o755)
    return file
  }

  export const node = makeGlobalNode({
    service: Service,
    layer: layer,
    deps: [Global.node],
  })
}
