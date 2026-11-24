import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import type { CustomMacSignOptions } from "app-builder-lib"
import { Arch, type Configuration } from "electron-builder"
import { NativeArch } from "../../script/native-arch"
import { SandboxManifest } from "../core/src/filesystem/sandbox-manifest"
import { CLI_BINARIES, getCurrentCli, nodePtyPackage, type Channel } from "./scripts/utils"

const execFileAsync = promisify(execFile)

const packageDir = path.dirname(fileURLToPath(import.meta.url))

const rootDir = path.resolve(packageDir, "../..")

const signScript = path.join(rootDir, "script", "sign-windows.ps1")

const sandboxLauncher = "openbots-sandbox.exe"

// The launcher ships with its manifest, both beside the application executable, which is the first
// path `WindowsSandboxDriver.launcherCandidates()` checks.
const sandboxLauncherFiles = [sandboxLauncher, sandboxLauncher + ".manifest.json"]

// The manifest records the `@openbots/core` version, which is what a verified driver reports.
const coreVersion: string = JSON.parse(readFileSync(path.join(rootDir, "packages/core/package.json"), "utf8")).version

// The Electron 42 packaging update briefly installed Linux launchers/icons under
// "openbots-desktop". Keep that hidden desktop entry around so existing GNOME/KDE
// pins still resolve after the canonical app id changes back to ai.openbots.desktop.
const legacyDesktopEntry = path.join(packageDir, "resources", "linux", "openbots-desktop.desktop")

const legacyDesktopEntryFpm = `${legacyDesktopEntry}=/usr/share/applications/openbots-desktop.desktop`

// rpmbuild adds /usr/lib/.build-id links for every ELF file. The bundled Electron
// binaries are byte-identical across apps on the same Electron version, so those
// links collide with other Electron RPMs (Slack, Unity Hub, ...) and rpm/zypper
// refuse to install or update. They only serve debuginfo lookup, so skip them.
// fpm only accepts flags before the first src=dest mapping, so keep this first.
const rpmNoBuildIdLinksFpm = "--rpm-rpmbuild-define=_build_id_links none"

const metainfoFpm = (appId: string) =>
  `${path.join(packageDir, "resources", `${appId}.metainfo.xml`)}=/usr/share/metainfo/${appId}.metainfo.xml`

async function signWindows(configuration: { path: string }) {
  if (process.platform !== "win32") return

  if (process.env.GITHUB_ACTIONS !== "true") return

  await execFileAsync(
    "pwsh",
    ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", signScript, configuration.path],
    { cwd: rootDir, windowsHide: true },
  )
}

/**
 * The AppContainer launcher is compiled from `packages/core`, so a packaged Windows app ships the
 * same artifact the driver verifies. It is not part of the JavaScript bundles and no other build
 * step produces it.
 */
async function buildSandboxLauncher(context: { readonly electronPlatformName: string }) {
  if (context.electronPlatformName !== "win32") return

  await execFileAsync("bun", ["run", "--cwd", "packages/core", "build:sandbox-launcher"], {
    cwd: rootDir,
    windowsHide: true,
  })
}

/**
 * electron-builder signs every executable in `appOutDir` after `afterPack`, so the manifest is
 * provisioned here: the recorded SHA-256 must describe the signed bytes, or the driver refuses the
 * launcher with `hash_mismatch`. A missing launcher fails the build rather than shipping an app
 * whose shell is always refused.
 */
async function provisionSandboxManifest(context: {
  readonly electronPlatformName: string
  readonly appOutDir: string
}) {
  if (context.electronPlatformName !== "win32") return

  const launcher = path.join(context.appOutDir, sandboxLauncher)

  for (const file of [launcher, SandboxManifest.path(launcher)]) {
    if (!existsSync(file)) throw new Error(`Packaged Windows app is missing the sandbox launcher file: ${file}`)
  }

  await SandboxManifest.provision(launcher, coreVersion)
}

function macSignOptions(options: CustomMacSignOptions): CustomMacSignOptions {
  return {
    ...options,
    optionsForFile: (file) => {
      const defaults = options.optionsForFile?.(file)

      if (file !== path.join(options.app, "Contents/Resources/openbots-cli")) return defaults ?? {}

      // The Bun CLI loads bun-pty's native library; Electron and its helpers do not need this exception.
      return { ...defaults, entitlements: path.join(packageDir, "resources/entitlements.cli.plist") }
    },
  }
}

function resolveChannel() {
  const raw = process.env.openbots_CHANNEL

  if (raw === "dev" || raw === "beta" || raw === "prod") return raw

  if (raw === "latest") return "prod"

  return "dev"
}

const APP_IDS = {
  dev: "ai.openbot.desktop.dev",
  beta: "ai.openbot.desktop.beta",
  prod: "com.openbots.editor",
} as const

// libappimage (used by AppImageLauncher) resolves the .desktop entry inside an
// AppImage by globbing `*.desktop` at the squashfs root. If the main
// executable itself ends in `.desktop` (prod appId `ai.openbots.desktop`), the
// ELF binary matches the glob and is parsed as a desktop entry, so
// integration fails with `Malformed desktop entry: Unexpected char '\x7f' at 0`
// (0x7F is the first byte of the ELF magic).
// https://github.com/anomalyco/openbots/issues/51867
// Strip a trailing `.desktop` so the executable can never collide with the
// desktop-entry glob. Beta/dev appIds end in `.beta`/`.dev` and are unaffected.
function linuxExecutableName(appId: string): string {
  return appId.replace(/\.desktop$/, "")
}

const getBase = (appId: string, channel: Channel): Configuration => {
  const target = getCurrentCli()

  // Tracked channel icons are the single source of truth for build-time and packaged artwork;
  // resources/icons is only the staging copy that unpackaged runs read.
  const icons = `icons/${channel}`

  return {
    artifactName: "OpenBots-${version}-${os}-${arch}.${ext}",
    directories: {
      output: "dist",
      buildResources: "resources",
    },
    // Linux launchers are .desktop files, so this is the desktop file name,
    // not just the app id. For prod, app id "ai.openbots.desktop" becomes
    // "ai.openbots.desktop.desktop".
    // https://developer.gnome.org/documentation/guidelines/maintainer/integrating.html
    // https://www.electron.build/docs/linux/
    extraMetadata: {
      desktopName: `${appId}.desktop`,
    },
    files: [
      "out/**/*",
      "resources/**/*",
      // Runtime windows read their icon from process.resourcesPath, so the icons ship as extra
      // resources instead of inside the asar (build-time icons still resolve from the project).
      "!resources/icons{,/**/*}",
      "!resources/openbots-cli*",
      // Keep only the target platform's node-pty prebuild when cross-packaging with --cpu=*.
      ...CLI_BINARIES.filter((item) => item.os !== target.os || item.cpu !== target.cpu).map(
        (item) => `!**/node_modules/@lydell/node-pty-${item.os}-${item.cpu}{,/**/*}`,
      ),
      // Log export imports Zip.js as ESM. Keep index.js and lib, including its inline worker.
      "!**/node_modules/@zip.js/zip.js/dist{,/**/*}",
      "!**/node_modules/@zip.js/zip.js/{index.cjs,index.min.js,index-fflate.js,deno.json,eslint.config.mjs}",
      // Nothing executes type declarations or source maps, and every entry costs startup time: the
      // main process parses the whole asar header before it runs any JavaScript.
      "!**/node_modules/**/*.d.{ts,cts,mts}",
      "!**/node_modules/**/*.d.{ts,cts,mts}.map",
      "!**/node_modules/**/*.{js,cjs,mjs}.map",
      // These packages execute compiled JavaScript, not their sources.
      "!**/node_modules/ajv/lib{,/**/*}",
      "!**/node_modules/ajv-formats/src{,/**/*}",
      // Keep js-yaml's CommonJS sources and dist/js-yaml.mjs ESM entry, not browser bundles or its CLI.
      "!**/node_modules/js-yaml/dist/{js-yaml.js,js-yaml.min.js,*.map}",
      "!**/node_modules/js-yaml/bin{,/**/*}",
    ],
    extraResources: [
      {
        from: "resources/",
        to: "",
        filter: ["openbots-cli", "openbots-cli.exe", "openbots-cli.version"],
      },
      {
        from: icons,
        to: "icons",
        filter: ["icon.ico", "icon.png", "dock.png"],
      },
      // ripgrep ships inside the CLI executable; its licences must travel with the packaged app.
      {
        from: "../core/src/ripgrep/licenses",
        to: "third-party/ripgrep",
      },
    ],
    beforePack: buildSandboxLauncher,
    afterSign: provisionSandboxManifest,
    afterPack: async (context) => {
      const arch = Arch[context.arch]

      // The --arm64 flag picks Electron while openbots_CLI_TARGET picks the CLI and node-pty, so they can disagree.
      if (arch !== "x64" && arch !== "arm64") throw new Error(`Unsupported desktop architecture: ${arch}`)

      if (arch !== target.cpu) throw new Error(`Packaging ${arch} Electron with the ${target.target} CLI`)
      const resources = context.packager.getResourcesDir(context.appOutDir)
      const cli = path.join(resources, context.electronPlatformName === "win32" ? "openbots-cli.exe" : "openbots-cli")

      const file = await stat(cli)

      if (!file.isFile() || file.size === 0) throw new Error(`Bundled CLI must be a non-empty file: ${cli}`)
      await NativeArch.verify(cli, arch)
      const version = path.join(path.dirname(cli), "openbots-cli.version")

      if ((await stat(version)).size === 0) throw new Error(`Bundled CLI version must be a non-empty file: ${version}`)

      if (context.electronPlatformName !== "win32") return

      // Electron 44's renderer is an AppContainer and refuses to start when the application
      // directory lacks ALL APPLICATION PACKAGES. The installer grants it after copying; the
      // unpacked build needs it too, so a packaged launch and the packaging acceptance test
      // exercise the same ACL an installed user receives.
      await execFileAsync("icacls", [
        context.appOutDir,
        "/grant",
        "*S-1-15-2-1:(OI)(CI)(RX)",
        "/T",
        "/C",
        "/Q",
      ])

      const prebuilds = path.join(
        resources,
        "app.asar.unpacked/node_modules",
        nodePtyPackage(target.target),
        "prebuilds",
        `${target.os}-${target.cpu}`,
      )

      const addon = path.join(prebuilds, "conpty.node")

      if ((await stat(addon)).size === 0) throw new Error(`Bundled node-pty must be a non-empty file: ${addon}`)
      const entries = await readdir(prebuilds, { recursive: true, withFileTypes: true })

      await Promise.all(
        entries
          .filter((entry) => entry.isFile())
          .map(async (entry) => {
            const file = path.join(entry.parentPath, entry.name)

            if (await NativeArch.isNative(file)) await NativeArch.verify(file, arch)
          }),
      )
    },
    mac: {
      category: "public.app-category.developer-tools",
      icon: `${icons}/icon.icns`,
      extendInfo: {
        NSAutoFillRequiresTextContentTypeForOneTimeCodeOnMac: true,
      },
      hardenedRuntime: true,
      gatekeeperAssess: false,
      entitlements: "resources/entitlements.plist",
      entitlementsInherit: "resources/entitlements.plist",
      sign: async (options) => {
        const { sign } = await import("app-builder-lib/out/codeSign/macCodeSign")
        await sign(macSignOptions(options))
      },
      notarize: true,
      target: ["dmg", "zip"],
    },
    protocols: {
      name: "OpenBots Editor",
      schemes: ["openbots"],
    },
    win: {
      icon: `${icons}/icon.ico`,
      // `extraFiles` copies beside the application executable, where the driver looks first. The
      // launcher cannot live inside the asar, and its manifest must travel with it.
      extraFiles: sandboxLauncherFiles.map((file) => ({
        from: path.join("..", "core", "native", "windows-sandbox", "bin", file),
        to: file,
      })),
      signtoolOptions: {
        sign: signWindows,
      },
      target: ["nsis"],
      // A published build must only install an update carrying the publisher's signature;
      // a development build is unsigned, so it could never satisfy that check.
      verifyUpdateCodeSignature: channel !== "dev",
    },
    nsis: {
      include: path.join(packageDir, "resources", "windows", "installer.nsh"),
      oneClick: true,
      perMachine: false,
      installerIcon: `${icons}/icon.ico`,
      installerHeaderIcon: `${icons}/icon.ico`,
    },
    linux: {
      icon: icons,
      category: "Development",
      executableName: linuxExecutableName(appId),
      // Derive the installed `.desktop` filename from `desktopName`
      // (`ai.openbots.desktop.desktop` for prod) instead of `executableName`,
      // so window association is unaffected by the executable rename above.
      syncDesktopName: true,
      desktop: {
        entry: {
          // Match the installed .desktop file and hicolor icon basename so
          // Linux shells can associate the running Electron window with its launcher.
          StartupWMClass: appId,
        },
      },
      target: ["AppImage", "deb", "rpm"],
    },
  }
}

export function getConfig() {
  const channel = resolveChannel()
  const appId = APP_IDS[channel]
  const base = getBase(appId, channel)

  switch (channel) {
    case "dev": {
      return {
        ...base,
        appId,
        productName: "OpenBots Editor Dev",
        deb: { fpm: [metainfoFpm(appId)] },
        rpm: { packageName: "openbots-dev", fpm: [rpmNoBuildIdLinksFpm, metainfoFpm(appId)] },
      }
    }

    case "beta": {
      return {
        ...base,
        appId,
        productName: "OpenBots Editor Beta",
        protocols: { name: "OpenBots Editor Beta", schemes: ["openbots"] },
        publish: {
          provider: "generic",
          url: "https://openbots.ai/update/api/beta/desktop/openbots/",
          channel: "latest",
        },
        deb: { fpm: [metainfoFpm(appId)] },
        rpm: { packageName: "openbots-beta", fpm: [rpmNoBuildIdLinksFpm, metainfoFpm(appId)] },
      }
    }

    case "prod": {
      return {
        ...base,
        appId,
        productName: "OpenBots Editor",
        protocols: { name: "OpenBots Editor", schemes: ["openbots"] },
        publish: {
          provider: "generic",
          url: "https://openbots.ai/update/api/latest/desktop/openbots/",
          channel: "latest",
        },
        deb: { fpm: [metainfoFpm(appId), legacyDesktopEntryFpm] },
        rpm: { packageName: "openbots", fpm: [rpmNoBuildIdLinksFpm, metainfoFpm(appId), legacyDesktopEntryFpm] },
      }
    }
  }
}

export default getConfig()
