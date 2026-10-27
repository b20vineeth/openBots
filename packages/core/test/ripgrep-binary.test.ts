import { afterAll, describe, expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { extractArchive, extractedExecutable, sha256 } from "@openbots/core/ripgrep/archive"
import { RipgrepBinary } from "@openbots/core/ripgrep/binary"
import { cacheKey, executableName, targetFor, VERSION, type Release } from "@openbots/core/ripgrep/release"
import { testEffect } from "./lib/effect"

const root = mkdtempSync(path.join(os.tmpdir(), "opencode-ripgrep-binary-"))
const cache = path.join(root, "cache")
const workspace = path.join(root, "workspace")
const it = testEffect(RipgrepBinary.configured({ bin: cache, workspace }))

afterAll(() => rmSync(root, { recursive: true, force: true }))

const ENVIRONMENT = ["OPENCODE_RIPGREP_PATH", "OPENCODE_RIPGREP_DOWNLOAD", "OPENCODE_CLIENT", "PATH"] as const

/** Resolution reads the environment, so every test states the environment it depends on and restores it. */
function environment(input: Partial<Record<(typeof ENVIRONMENT)[number], string | undefined>>) {
  const previous = Object.fromEntries(ENVIRONMENT.map((key) => [key, process.env[key]]))
  for (const key of ENVIRONMENT) {
    if (key in input) {
      const value = input[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  return () =>
    Effect.sync(() => {
      for (const key of ENVIRONMENT) {
        const value = previous[key]
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
}

function executable(directory: string, contents: string) {
  const file = path.join(directory, executableName(process.platform))
  mkdirSync(directory, { recursive: true })
  writeFileSync(file, contents)
  if (process.platform !== "win32") chmodSync(file, 0o755)
  return file
}

describe("RipgrepBinary", () => {
  it.effect("uses an explicit packaged path", () => {
    const file = executable(path.join(root, "packaged"), "explicit")
    const restore = environment({ OPENCODE_RIPGREP_PATH: file, PATH: "" })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      expect(yield* binary.filepath).toBe(file)
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("refuses an executable inside the workspace it would search", () => {
    const file = executable(path.join(workspace, "tools"), "planted")
    const restore = environment({ OPENCODE_RIPGREP_PATH: file, PATH: "" })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.searched).toContain(`OPENCODE_RIPGREP_PATH: ${file}`)
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("rejects a cache entry whose bytes are not the pinned release", () => {
    const target = targetFor(process.platform, process.arch)!
    executable(path.join(cache, "ripgrep", cacheKey(target)), "corrupt")
    const restore = environment({ PATH: "", OPENCODE_RIPGREP_PATH: undefined, OPENCODE_RIPGREP_DOWNLOAD: undefined })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.message).toContain("verified cache")
      expect(error.hint).toContain("OPENCODE_RIPGREP_PATH")
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("never downloads without an explicit opt-in", () => {
    const restore = environment({
      PATH: "",
      OPENCODE_RIPGREP_PATH: undefined,
      OPENCODE_RIPGREP_DOWNLOAD: undefined,
      OPENCODE_CLIENT: undefined,
    })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.searched).not.toContain("download: OPENCODE_RIPGREP_DOWNLOAD=1")
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("refuses the development download inside the desktop application", () => {
    const restore = environment({
      PATH: "",
      OPENCODE_RIPGREP_PATH: undefined,
      OPENCODE_RIPGREP_DOWNLOAD: "1",
      OPENCODE_CLIENT: "desktop",
    })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("download_disabled")
      expect(error.hint).toContain("never download")
    }).pipe(Effect.ensuring(restore()))
  })
})

const RELEASE_TARGETS = [
  ["win32", "x64"],
  ["win32", "arm64"],
  ["darwin", "x64"],
  ["darwin", "arm64"],
  ["linux", "x64"],
  ["linux", "arm64"],
] as const

describe("pinned ripgrep release", () => {
  test("covers every platform this repository builds", () => {
    for (const [platform, arch] of RELEASE_TARGETS) expect(targetFor(platform, arch)).toBeDefined()
  })

  test("pins a full-length sha256 for every archive and executable", () => {
    for (const [platform, arch] of RELEASE_TARGETS) {
      const target = targetFor(platform, arch)!
      expect(target.archived).toMatch(/^[0-9a-f]{64}$/)
      expect(target.executable).toMatch(/^[0-9a-f]{64}$/)
      expect(target.triple).toContain(platform === "win32" ? "windows" : platform)
      expect(target.extension).toMatch(/^(tar\.gz|zip)$/)
    }
  })

  test("does not claim a release for unknown architectures", () => {
    expect(targetFor("win32", "riscv64")).toBeUndefined()
    expect(targetFor("freebsd", "x64")).toBeUndefined()
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(sha256(new TextEncoder().encode(""))).toHaveLength(64)
  })
})

// A release archive is the fixture shape: one nested directory holding the executable, so extraction
// also exercises `extractedExecutable`.
const PAYLOAD = "ripgrep executable fixture\n"
const target: Release = targetFor(process.platform, process.arch) ?? targetFor("win32", "x64")!
const entry = `ripgrep-${VERSION}-${target.triple}/${executableName(process.platform)}`

/** The release zips are stored (uncompressed) here so the fixture needs no zip library or extra tool. */
function storedZip(entries: Record<string, string>) {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, contents] of Object.entries(entries)) {
    const data = Buffer.from(contents)
    const nameBytes = Buffer.from(name)
    const crc = crc32(data)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0, 8)
    header.writeUInt16LE(0x21, 12)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(nameBytes.length, 26)
    const body = Buffer.concat([header, nameBytes, data])
    local.push(body)

    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x21, 14)
    directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(data.length, 20)
    directory.writeUInt32LE(data.length, 24)
    directory.writeUInt16LE(nameBytes.length, 28)
    directory.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([directory, nameBytes]))
    offset += body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(Buffer.concat(central).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

function crc32(bytes: Buffer) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** Writes a real archive for the target format into `directory` and returns its path. */
async function makeArchive(directory: string) {
  mkdirSync(directory, { recursive: true })
  if (target.extension === "zip") {
    const archive = path.join(directory, "payload.zip")
    writeFileSync(archive, storedZip({ [entry]: PAYLOAD }))
    return archive
  }
  const staging = path.join(directory, "staging")
  mkdirSync(path.dirname(path.join(staging, entry)), { recursive: true })
  writeFileSync(path.join(staging, entry), PAYLOAD)
  const archive = path.join(directory, "payload.tar.gz")
  const child = Bun.spawn(["tar", "-czf", archive, "-C", staging, entry], { stdout: "ignore", stderr: "pipe" })
  if ((await child.exited) !== 0) throw new Error(await new Response(child.stderr).text())
  return archive
}

async function extractInto(label: string, directoryName: string) {
  const base = path.join(root, "extract", label)
  const archive = await makeArchive(path.join(base, "source"))
  const directory = path.join(base, directoryName)
  mkdirSync(directory, { recursive: true })
  await extractArchive({ archive, target, directory })
  return { directory, archive, file: extractedExecutable(directory, target) }
}

/** Any archive left in the extraction directory means a staged copy survived. */
function leftoverArchives(directory: string) {
  return readdirSync(directory).filter((name) => name.endsWith(".zip") || name.endsWith(".tar.gz"))
}

describe("extractArchive", () => {
  test("extracts into an ASCII directory", async () => {
    const { file } = await extractInto("ascii", "out")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a directory containing spaces", async () => {
    const { file } = await extractInto("spaces", "out with spaces and more")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a directory containing Chinese characters", async () => {
    const { file } = await extractInto("chinese", "提取目录-用户")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a mixed Unicode directory", async () => {
    const { file } = await extractInto("mixed", "Ünïcode-用户-Ω dir")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("stages an archive that lives outside the extraction directory", async () => {
    const { directory, file, archive } = await extractInto("outside", "out")
    expect(path.dirname(archive)).not.toBe(directory)
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
    expect(leftoverArchives(directory)).toEqual([])
  })

  test("leaves an archive that already sits in the extraction directory", async () => {
    const base = path.join(root, "extract", "same")
    const archive = await makeArchive(base)
    await extractArchive({ archive, target, directory: base })
    expect(readFileSync(extractedExecutable(base, target), "utf8")).toBe(PAYLOAD)
    expect(existsSync(archive)).toBe(true)
  })

  test("rejects a corrupt archive and cleans up the staged copy", async () => {
    const base = path.join(root, "extract", "corrupt")
    const source = path.join(base, "source")
    mkdirSync(source, { recursive: true })
    const archive = path.join(source, `payload.${target.extension}`)
    writeFileSync(archive, "not a release archive")
    const directory = path.join(base, "out")
    mkdirSync(directory, { recursive: true })

    await expect(extractArchive({ archive, target, directory })).rejects.toThrow()
    expect(leftoverArchives(directory)).toEqual([])
  })
})
