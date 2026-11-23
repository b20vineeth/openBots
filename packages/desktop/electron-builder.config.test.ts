import { expect, test } from "bun:test"
import { statSync } from "node:fs"
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Configuration } from "electron-builder"
import { SandboxManifest } from "../core/src/filesystem/sandbox-manifest"
import { getConfig } from "./electron-builder.config"
import { CLI_BINARIES, nodePtyPackage } from "./scripts/utils"

// Use electron-builder's matcher so the tests also cover its glob and directory traversal semantics.
const { FileMatcher } = createRequire(import.meta.resolve("electron-builder"))("app-builder-lib/out/fileMatcher")

const channels = [
  { channel: "dev", appId: "ai.openbot.desktop.dev" },
  { channel: "beta", appId: "ai.openbot.desktop.beta" },
  { channel: "prod", appId: "com.openbots.editor" },
] as const

function load(channel: string, target?: string): Configuration {
  const previous = process.env.openbots_CHANNEL
  const previousTarget = process.env.openbots_CLI_TARGET
  process.env.openbots_CHANNEL = channel

  if (target !== undefined) process.env.openbots_CLI_TARGET = target
  else delete process.env.openbots_CLI_TARGET

  try {
    return getConfig()
  } finally {
    delete process.env.openbots_CHANNEL
    delete process.env.openbots_CLI_TARGET

    if (previous !== undefined) process.env.openbots_CHANNEL = previous

    if (previousTarget !== undefined) process.env.openbots_CLI_TARGET = previousTarget
  }
}

function trimFilter(dir: string, config: Configuration) {
  const patterns = Array.isArray(config.files) ? config.files.flatMap((value) => (value ? [String(value)] : [])) : []

  return new FileMatcher(dir, "", (value: string) => value, [
    "**/*",
    ...patterns.filter((value) => value.startsWith("!")),
  ]).createFilter()
}

test.each(channels)("channel identity for $channel", ({ channel, appId }) => {
  const config = load(channel)
  expect(config.appId).toBe(appId)
  expect(config.extraMetadata?.desktopName).toBe(`${appId}.desktop`)
  // The executable must never end in `.desktop`: libappimage resolves the
  // AppImage's desktop entry by globbing `*.desktop`, and an ELF matching
  // that glob breaks integration (anomalyco/openbots#51867).
  expect(config.linux?.executableName).toBe(appId.replace(/\.desktop$/, ""))
  expect(config.linux?.executableName).not.toMatch(/\.desktop$/)
  // The installed `.desktop` filename still derives from `desktopName` so
  // window association (StartupWMClass/desktop file basename) is unchanged.
  expect(config.linux?.syncDesktopName).toBe(true)
  expect(config.linux?.desktop?.entry?.StartupWMClass).toBe(appId)

  for (const fpm of [config.deb?.fpm, config.rpm?.fpm]) {
    expect(fpm).toContainEqual(expect.stringContaining(`/usr/share/metainfo/${appId}.metainfo.xml`))
    expect(
      fpm?.some((entry) => entry.endsWith("openbots-desktop.desktop=/usr/share/applications/openbots-desktop.desktop")),
    ).toBe(channel === "prod")
  }

  // Shared Electron binaries must not ship /usr/lib/.build-id links that collide with other Electron RPMs.
  // fpm rejects flags after the first src=dest mapping, so the flag must come first.
  expect(config.rpm?.fpm?.[0]).toBe("--rpm-rpmbuild-define=_build_id_links none")
  expect(config.deb?.fpm).not.toContain("--rpm-rpmbuild-define=_build_id_links none")

  // A published build installs an update only when it carries the publisher's signature; a
  // development build is unsigned, so it could never satisfy that check.
  expect(config.win?.verifyUpdateCodeSignature).toBe(channel !== "dev")

  // A scheme is registered once; a repeated entry is an invalid protocol declaration.
  const declared = config.protocols
  const protocols = Array.isArray(declared) ? declared : declared ? [declared] : []
  expect(protocols.flatMap((protocol) => protocol.schemes ?? [])).toEqual(["openbots"])
})

test("legacy Linux launcher stays hidden", async () => {
  const desktop = await Bun.file(path.join(import.meta.dirname, "resources/linux/openbots-desktop.desktop")).text()
  expect(desktop).toContain("Exec=/opt/openbots/ai.openbots %U")
  expect(desktop).toContain("Icon=ai.openbots")
  expect(desktop).toContain("StartupWMClass=ai.openbots.desktop")
  expect(desktop).toContain("NoDisplay=true")
})

test("shared packaging defaults", async () => {
  const config = load("dev")
  expect(config.mac?.sign).toBeFunction()
  expect(config.dmg?.sign).not.toBe(true)
  expect(config.mac?.extendInfo?.NSAutoFillRequiresTextContentTypeForOneTimeCodeOnMac).toBe(true)
  const include = path.join(import.meta.dirname, "resources/windows/installer.nsh")
  expect(config.nsis?.include).toBe(include)
  expect(await Bun.file(include).exists()).toBe(true)
  expect(config.files).toContain("!resources/openbots-cli*")
  expect(config.extraResources).toEqual([
    { from: "resources/", to: "", filter: ["openbots-cli", "openbots-cli.exe", "openbots-cli.version"] },
    { from: "icons/dev", to: "icons", filter: ["icon.ico", "icon.png", "dock.png"] },
    // ripgrep ships inside the CLI executable, so its licences travel with the packaged app.
    { from: "../core/src/ripgrep/licenses", to: "third-party/ripgrep" },
  ])
})

test("ships the window and dock icons outside the asar", async () => {
  const config = load("prod")

  // Packaged windows resolve these through process.resourcesPath/icons. Build-time icons still
  // come from the project, but without extraResources the runtime path does not exist.
  expect(config.files).toContain("!resources/icons{,/**/*}")
  expect(config.extraResources).toContainEqual({
    from: "icons/prod",
    to: "icons",
    filter: ["icon.ico", "icon.png", "dock.png"],
  })
  expect(config.win?.icon).toBe("icons/prod/icon.ico")
  expect(config.mac?.icon).toBe("icons/prod/icon.icns")

  for (const file of ["icon.ico", "icon.png", "dock.png"]) {
    expect(statSync(path.join(import.meta.dirname, "icons/prod", file)).size).toBeGreaterThan(0)
  }
})

test.each(channels)("every channel packages its tracked icon set for $channel", ({ channel }) => {
  const config = load(channel)
  const icons = path.join(import.meta.dirname, "icons", channel)

  // Packaging must resolve build-time artwork from the tracked channel folder, not from the
  // gitignored resources/icons staging copy that only unpackaged runs need.
  expect(config.win?.icon).toBe(`icons/${channel}/icon.ico`)
  expect(config.mac?.icon).toBe(`icons/${channel}/icon.icns`)
  expect(config.nsis?.installerIcon).toBe(`icons/${channel}/icon.ico`)
  expect(config.nsis?.installerHeaderIcon).toBe(`icons/${channel}/icon.ico`)
  expect(config.linux?.icon).toBe(`icons/${channel}`)

  for (const file of ["icon.ico", "icon.icns", "icon.png", "dock.png"]) {
    expect(statSync(path.join(icons, file)).size).toBeGreaterThan(0)
  }
})

test("trims external dependencies without excluding runtime files", () => {
  const fileStats = statSync(import.meta.filename)
  const dirStats = statSync(import.meta.dirname)
  const filter = trimFilter(import.meta.dirname, load("dev"))

  for (const prefix of ["node_modules/", "node_modules/parent/node_modules/"]) {
    const included = (file: string, stats = fileStats) => filter(path.join(import.meta.dirname, prefix, file), stats)

    // One file for each excluded pattern, including each brace alternative.
    for (const file of [
      "@zip.js/zip.js/dist/zip.js",
      ...["index.cjs", "index.min.js", "index-fflate.js", "deno.json", "eslint.config.mjs"].map(
        (name) => `@zip.js/zip.js/${name}`,
      ),
      ...["d.ts", "d.cts", "d.mts", "d.ts.map", "d.cts.map", "d.mts.map", "js.map", "cjs.map", "mjs.map"].map(
        (extension) => `unrelated/dist/index.${extension}`,
      ),
      "ajv/lib/core.ts",
      "ajv-formats/src/formats.ts",
      "js-yaml/dist/js-yaml.js",
      "js-yaml/dist/js-yaml.min.js",
      "js-yaml/dist/js-yaml.mjs.map",
      "js-yaml/bin/js-yaml.js",
    ]) {
      expect(included(file)).toBe(false)
    }

    for (const file of [
      "@zip.js/zip.js/index.js",
      "@zip.js/zip.js/lib/z-worker-inline.js",
      "electron-updater/out/main.js",
      "electron-updater/out/MacUpdater.js",
      "electron-updater/out/NsisUpdater.js",
      "electron-updater/out/providers/GitHubProvider.js",
      "builder-util-runtime/out/httpExecutor.js",
      "ajv/dist/ajv.js",
      "ajv/dist/refs/json-schema-draft-07.json",
      "ajv-formats/dist/formats.js",
      "js-yaml/index.js",
      "js-yaml/dist/js-yaml.mjs",
      "unrelated/dist/index.js",
      "unrelated/dist/index.cjs",
      "unrelated/dist/data.json",
      "unrelated/src/index.ts",
      ...["@zip.js/zip.js", "electron-updater", "builder-util-runtime", "ajv", "ajv-formats", "js-yaml"].flatMap(
        (name) => [`${name}/package.json`, `${name}/LICENSE`],
      ),
    ]) {
      expect(included(file)).toBe(true)
    }

    expect(included("@zip.js/zip.js/dist", dirStats)).toBe(false)
    expect(included("@zip.js/zip.js/lib", dirStats)).toBe(true)
  }

  for (const item of CLI_BINARIES) {
    const targetFilter = trimFilter(import.meta.dirname, load("prod", item.target))
    const active = nodePtyPackage(item.target)

    for (const candidate of CLI_BINARIES) {
      const pkg = nodePtyPackage(candidate.target)
      const included = targetFilter(path.join(import.meta.dirname, "node_modules", pkg, "lib/index.js"), fileStats)
      expect(included).toBe(pkg === active)
    }
  }
})

test("ships the sandbox launcher and its manifest beside the Windows executable", () => {
  const config = load("prod")

  // `extraFiles` lands next to the app executable, which is the first path the driver checks;
  // `extraResources` would put it under resources/, where no candidate looks.
  expect(config.win?.extraFiles).toEqual(
    ["openbots-sandbox.exe", "openbots-sandbox.exe.manifest.json"].map((file) => ({
      from: path.join("..", "core", "native", "windows-sandbox", "bin", file),
      to: file,
    })),
  )
  expect(config.beforePack).toBeFunction()
  expect(config.afterSign).toBeFunction()
})

test("records the launcher hash after signing rewrites it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openbots-sandbox-manifest-"))
  const launcher = path.join(dir, "openbots-sandbox.exe")

  try {
    await writeFile(launcher, "unsigned launcher")
    const unsigned = await SandboxManifest.provision(launcher, "1.0.0")

    // A signature rewrites the executable. Packaging provisions the manifest again afterwards, so
    // the recorded hash always describes the bytes the driver will load.
    await writeFile(launcher, "unsigned launcher + Authenticode signature")
    const signed = await SandboxManifest.provision(launcher, "1.0.0")

    expect(signed).not.toBe(unsigned)
    expect(JSON.parse(await Bun.file(SandboxManifest.path(launcher)).text())).toEqual({
      version: "1.0.0",
      protocolVersion: 2,
      sha256: signed,
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the trimmed Zip.js package can still export compressed logs", async () => {
  const config = load("dev")
  const dir = await mkdtemp(path.join(os.tmpdir(), "openbots-zip-package-"))
  const source = path.dirname(fileURLToPath(import.meta.resolve("@zip.js/zip.js/package.json")))
  const filter = trimFilter(dir, config)

  try {
    await cp(source, dir, {
      recursive: true,
      filter: (file) =>
        filter(path.join(dir, "node_modules/@zip.js/zip.js", path.relative(source, file)), statSync(file)),
    })
    const zip = await import(pathToFileURL(path.join(dir, "index.js")).href)
    const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"))
    await writer.add("desktop.log", new zip.BlobReader(new Blob(["diagnostic log\n".repeat(100)])))
    const reader = new zip.ZipReader(new zip.BlobReader(await writer.close()))
    const entries = await reader.getEntries()
    expect(entries.map((entry: { filename: string }) => entry.filename)).toEqual(["desktop.log"])
    expect(entries[0].compressionMethod).toBe(8)
    expect(await entries[0].getData(new zip.TextWriter())).toBe("diagnostic log\n".repeat(100))
    await reader.close()
    await zip.terminateWorkers()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
