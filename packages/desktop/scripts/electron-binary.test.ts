import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { electronBinaryStatus, electronInstallArgs, prepareElectronBinary } from "./electron-binary"

const dirs: string[] = []

const executable =
  process.platform === "darwin"
    ? "Electron.app/Contents/MacOS/Electron"
    : process.platform === "win32"
      ? "electron.exe"
      : "electron"

function fixture(version = "44.9.1") {
  const dir = mkdtempSync(join(tmpdir(), "openbots-electron-binary-"))
  dirs.push(dir)
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version }))
  return dir
}

function installPackage(dir: string, version: string, path = executable) {
  const binary = join(dir, "dist", path)
  mkdirSync(dirname(binary), { recursive: true })
  writeFileSync(join(dir, "dist", "version"), version)
  writeFileSync(join(dir, "path.txt"), path)
  writeFileSync(binary, "")
  return binary
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

test("a matching binary is ready and the installer does not run", async () => {
  const dir = fixture()
  const binary = installPackage(dir, "44.9.1")

  expect(electronBinaryStatus(dir)).toEqual({ ready: true, executable: binary })
  await prepareElectronBinary({
    packageDir: dir,
    install: async () => {
      throw new Error("the installer must not run when the binary is ready")
    },
  })
})

test("a missing binary runs the installer and accepts the repaired package", async () => {
  const dir = fixture()
  let runs = 0

  expect(electronBinaryStatus(dir)).toMatchObject({ ready: false })

  await prepareElectronBinary({
    packageDir: dir,
    install: async () => {
      runs += 1
      installPackage(dir, "44.9.1")
      return 0
    },
  })

  expect(runs).toBe(1)
  expect(electronBinaryStatus(dir)).toMatchObject({ ready: true })
})

test("a binary from another Electron version is replaced", async () => {
  const dir = fixture("44.10.0")
  installPackage(dir, "44.9.1")
  let runs = 0

  expect(electronBinaryStatus(dir)).toMatchObject({ ready: false, reason: expect.stringContaining("44.9.1") })

  await prepareElectronBinary({
    packageDir: dir,
    install: async () => {
      runs += 1
      installPackage(dir, "44.10.0")
      return 0
    },
  })

  expect(runs).toBe(1)
  expect(electronBinaryStatus(dir)).toMatchObject({ ready: true })
})

test("a failed installer reports its exit code and how to see the error", async () => {
  const dir = fixture()

  await expect(prepareElectronBinary({ packageDir: dir, install: async () => 1 })).rejects.toThrow(
    "exit code 1",
  )
})

test("an installer that leaves the package unusable is reported instead of skipped", async () => {
  const dir = fixture()

  await expect(prepareElectronBinary({ packageDir: dir, install: async () => 0 })).rejects.toThrow(
    "still unusable",
  )
})

test("the nested macOS application executable is accepted", () => {
  const previous = process.env.ELECTRON_INSTALL_PLATFORM
  process.env.ELECTRON_INSTALL_PLATFORM = "darwin"

  try {
    const dir = fixture()
    const binary = installPackage(dir, "44.9.1", "Electron.app/Contents/MacOS/Electron")

    expect(electronBinaryStatus(dir)).toEqual({ ready: true, executable: binary })
  } finally {
    if (previous === undefined) delete process.env.ELECTRON_INSTALL_PLATFORM
    else process.env.ELECTRON_INSTALL_PLATFORM = previous
  }
})

test("the installer runs under Bun because Electron 44 resolves the ESM-only @electron/get", () => {
  expect(process.versions.bun).toBeDefined()

  const [runtime, script] = electronInstallArgs("/tmp/electron")

  expect(runtime).toBe(process.execPath)
  expect(script).toBe(join("/tmp/electron", "install.js"))

  const electron = dirname(fileURLToPath(import.meta.resolve("electron/package.json")))
  const pkg = JSON.parse(readFileSync(join(electron, "package.json"), "utf8")) as {
    dependencies: Record<string, string>
  }
  expect(pkg.dependencies["@electron/get"]).toBe("^5.0.0")

  // Resolve exactly as Electron's CommonJS install.js does, from its own package directory.
  const entry = createRequire(join(electron, "install.js")).resolve("@electron/get")
  const resolved = JSON.parse(readFileSync(join(dirname(entry), "..", "package.json"), "utf8")) as {
    type?: string
  }
  expect(resolved.type).toBe("module")
})
