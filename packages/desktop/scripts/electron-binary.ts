import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

export type ElectronBinaryStatus =
  | { ready: true; executable: string }
  | { ready: false; reason: string }

/**
 * Mirrors the checks Electron's own install.js applies before it skips a download, so a ready result
 * means running the installer would exit immediately.
 */
export function electronBinaryStatus(packageDir: string): ElectronBinaryStatus {
  const version = (
    JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { version: string }
  ).version
  const executable = platformExecutable()
  const recorded = read(join(packageDir, "path.txt"))

  if (recorded !== executable)
    return { ready: false, reason: `path.txt records ${recorded ?? "nothing"} instead of ${executable}` }

  const installed = read(join(packageDir, "dist", "version"))?.replace(/^v/, "")

  if (installed !== version)
    return { ready: false, reason: `dist/version is ${installed ?? "missing"} but the package is ${version}` }

  const binary = join(process.env.ELECTRON_OVERRIDE_DIST_PATH || join(packageDir, "dist"), executable)

  if (!existsSync(binary)) return { ready: false, reason: `the binary is missing at ${binary}` }

  return { ready: true, executable: binary }
}

/**
 * Electron 44's installer is CommonJS and requires the ESM-only @electron/get, which Node before
 * 22.12 refuses to load (ERR_REQUIRE_ESM). Running it with the process that started this script,
 * the project's pinned Bun, keeps older Node installations working.
 */
export function electronInstallArgs(packageDir: string) {
  return [process.execPath, join(packageDir, "install.js")] as const
}

/** Installs Electron only when its binary is missing or does not match the installed package. */
export async function prepareElectronBinary(options: {
  packageDir: string
  install: () => Promise<number>
}): Promise<void> {
  const status = electronBinaryStatus(options.packageDir)

  if (status.ready) return

  console.log(`Preparing Electron: ${status.reason}`)
  const exitCode = await options.install()

  if (exitCode !== 0)
    throw new Error(
      `Electron installation failed with exit code ${exitCode}. Run 'bun node_modules/electron/install.js' in packages/desktop to see the full error.`,
    )

  const repaired = electronBinaryStatus(options.packageDir)

  if (!repaired.ready)
    throw new Error(
      `Electron installation finished but the binary is still unusable: ${repaired.reason}. Remove node_modules/electron/dist and run bun install.`,
    )
}

function platformExecutable() {
  const platform = process.env.ELECTRON_INSTALL_PLATFORM || process.env.npm_config_platform || process.platform

  if (platform === "darwin" || platform === "mas") return "Electron.app/Contents/MacOS/Electron"
  if (platform === "win32") return "electron.exe"
  if (platform === "linux" || platform === "freebsd" || platform === "openbsd") return "electron"

  throw new Error(`Electron binaries are not available on ${platform}`)
}

function read(path: string) {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined
}
