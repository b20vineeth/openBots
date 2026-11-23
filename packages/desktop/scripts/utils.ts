import { existsSync } from "node:fs"
import { chmod, copyFile, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { Option, Schema } from "effect"

const CLI_VERSION = "dev"

const Manifest = Schema.fromJsonString(Schema.Struct({ version: Schema.NonEmptyString }))

export type Channel = "dev" | "beta" | "prod"

export function resolveChannel(): Channel {
  const raw = process.env.openbots_CHANNEL

  if (raw === "dev" || raw === "beta" || raw === "prod") return raw

  if (raw === "latest") return "prod"

  return "dev"
}

export const CLI_BINARIES: Array<{ target: string; package: string; os: string; cpu: string }> = [
  {
    target: "aarch64-apple-darwin",
    package: "@openbots/cli-darwin-arm64",
    os: "darwin",
    cpu: "arm64",
  },
  {
    target: "x86_64-apple-darwin",
    package: "@openbots/cli-darwin-x64-baseline",
    os: "darwin",
    cpu: "x64",
  },
  {
    target: "aarch64-pc-windows-msvc",
    package: "@openbots/cli-windows-arm64",
    os: "win32",
    cpu: "arm64",
  },
  {
    target: "x86_64-pc-windows-msvc",
    package: "@openbots/cli-windows-x64-baseline",
    os: "win32",
    cpu: "x64",
  },
  {
    target: "x86_64-unknown-linux-gnu",
    package: "@openbots/cli-linux-x64-baseline",
    os: "linux",
    cpu: "x64",
  },
  {
    target: "aarch64-unknown-linux-gnu",
    package: "@openbots/cli-linux-arm64",
    os: "linux",
    cpu: "arm64",
  },
]

export const CLI_TARGET = process.env.openbots_CLI_TARGET

function nativeTarget() {
  const { platform, arch } = process

  if (platform === "darwin") return arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin"

  if (platform === "win32") return arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc"

  if (platform === "linux") return arch === "arm64" ? "aarch64-unknown-linux-gnu" : "x86_64-unknown-linux-gnu"
  throw new Error(`Unsupported platform: ${platform}/${arch}`)
}

export function getCurrentCli(target = process.env.openbots_CLI_TARGET ?? nativeTarget()) {
  const binaryConfig = CLI_BINARIES.find((item) => item.target === target)

  if (!binaryConfig) throw new Error(`CLI configuration not available for target '${target}'`)

  return binaryConfig
}

export function nodePtyPackage(target?: string) {
  const cli = getCurrentCli(target)

  return `@lydell/node-pty-${cli.os}-${cli.cpu}`
}

export async function downloadCliToResources(version = CLI_VERSION, dest = windowsify("resources/openbots-cli")) {
  const { $ } = await import("bun")
  const cli = getCurrentCli()
  const directory = await mkdtemp(join(tmpdir(), "openbots-cli-"))

  try {
    await $`bun install --no-save --cwd ${directory} ${`${cli.package}@${version}`} ${`--os=${cli.os}`} ${`--cpu=${cli.cpu}`}`
    await copyCliToResources(join(directory, "node_modules", cli.package), dest)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }

  console.log(`Copied ${cli.package}@${version} to ${dest}`)
}

export async function copyBuiltCliToResources(root: string, dest = windowsify("resources/openbots-cli")) {
  const pkg = await resolveBuiltCliPackage(root, getCurrentCli())
  await copyCliToResources(pkg, dest)
}

/**
 * The CLI package directory a local distribution contains for one target.
 *
 * The named package is the one this platform publishes, and on x64 it is the `-baseline` variant
 * (the build for CPUs without AVX2). A developer's single-target `bun run build --single` emits the
 * plain `cli-<os>-<cpu>` directory for the machine it runs on, so requiring the exact name made the
 * documented local packaging path fail on a distribution that did contain a usable CLI. The other
 * variant of the same os and cpu is accepted; a directory for another target never is.
 */
export async function resolveBuiltCliPackage(
  root: string,
  cli: { readonly os: string; readonly cpu: string; readonly package: string },
) {
  // The built directory is the package name without its scope, so strip any scope rather than one
  // literal prefix.
  const expected = cli.package.slice(cli.package.indexOf("/") + 1)
  const binary = join("bin", cli.os === "win32" ? "openbots.exe" : "openbots")
  const names = expected.endsWith("-baseline")
    ? [expected, expected.slice(0, "-baseline".length * -1)]
    : [expected]

  for (const name of names) {
    const candidate = join(root, name)
    if (existsSync(join(candidate, binary))) return candidate
  }

  const available = await readdir(root).catch(() => [] as string[])
  throw new Error(
    `No built CLI for ${cli.os}/${cli.cpu} in ${root}: expected ${join(root, names[0], binary)}. ` +
      (available.length === 0
        ? "The distribution is empty; build the CLI first."
        : `Found: ${available.join(", ")}.`),
  )
}

// A locally built CLI distribution: the explicit one CI passes, or the CLI package's own build output.
// Development builds bundle it when it exists; nothing here fabricates a binary when it does not.
export function localCliDist() {
  const root = process.env.openbots_CLI_DIST ?? join(import.meta.dir, "..", "..", "cli", "dist")

  return existsSync(root) ? root : undefined
}

// The package directory is an npm package: its package.json version is the string the executable
// prints for --version. Writing it next to the executable spares the desktop a ~400 ms spawn of the
// 200 MB binary on first launch.
async function copyCliToResources(pkg: string, dest: string) {
  const cli = getCurrentCli()
  await copyFile(join(pkg, "bin", cli.os === "win32" ? "openbots.exe" : "openbots"), dest)
  await prepareCli(dest)

  const manifest = Option.getOrUndefined(
    Schema.decodeUnknownOption(Manifest)(await Bun.file(join(pkg, "package.json")).text()),
  )

  if (!manifest) throw new Error(`Bundled CLI package has no version: ${pkg}`)
  await Bun.write(versionFile(dest), manifest.version)
}

// One sidecar per executable. A development checkout can hold both `openbots-cli.exe` and
// `openbots-cli-dev.exe`; a shared `openbots-cli.version` would describe whichever build wrote it
// last, and the desktop would stage the other binary under a version it does not print.
export function versionFile(cli: string) {
  return join(dirname(cli), `${basename(cli).replace(/\.exe$/, "")}.version`)
}

async function prepareCli(dest: string) {
  const { $ } = await import("bun")

  if (process.platform !== "win32") await chmod(dest, 0o755)

  if (process.platform === "win32" && process.env.GITHUB_ACTIONS === "true") {
    await $`pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File ../../script/sign-windows.ps1 ${dest}`
  }

  if (process.platform === "darwin") await $`codesign --force --sign - ${dest}`
}

export function windowsify(path: string) {
  if (path.endsWith(".exe")) return path

  return `${path}${process.platform === "win32" ? ".exe" : ""}`
}
