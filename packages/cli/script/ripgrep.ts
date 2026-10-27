import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import type { BunPlugin } from "bun"
import { extractArchive, extractedExecutable, sha256, sha256File } from "@openbots/core/ripgrep/archive"
import { archiveName, archiveURL, targetFor, VERSION } from "@openbots/core/ripgrep/release"

export type RipgrepAsset = {
  readonly source: string
  readonly version: string
  readonly sha256: string
}

const directory = path.join(import.meta.dirname, "..", ".cache", "ripgrep")

/**
 * Embeds the resolved executable as a file asset: the bytes enter the compiled binary once, and the
 * binding keeps the version and hash the runtime verifies before installing it into the cache.
 */
export function ripgrepPlugin(asset: RipgrepAsset | undefined): BunPlugin {
  return {
    name: "opencode-ripgrep-binary",
    setup(build) {
      build.onLoad({ filter: /ripgrep[/\\]binding\.ts$/ }, () => ({
        loader: "js",
        contents: asset
          ? `import file from ${JSON.stringify(asset.source)} with { type: "file" }\nexport default { path: file, version: ${JSON.stringify(asset.version)}, sha256: ${JSON.stringify(asset.sha256)} }`
          : "export default undefined",
      }))
    },
  }
}

/**
 * Resolves the executable to embed for a build target. The archive is verified against the pinned
 * release before it is unpacked, and the unpacked executable is verified before it is embedded, so a
 * compromised mirror or a stale cache entry fails the build instead of shipping.
 */
export async function resolveRipgrep(input: {
  readonly platform: string
  readonly arch: string
}): Promise<RipgrepAsset | undefined> {
  const target = targetFor(input.platform, input.arch)
  if (!target) return undefined

  const root = path.join(directory, VERSION, target.triple)
  const archive = path.join(root, archiveName(target))
  const extracted = path.join(root, "extracted")
  const executable = extractedExecutable(extracted, target)
  await mkdir(root, { recursive: true })

  if (!(await Bun.file(archive).exists())) {
    const url = archiveURL(target)
    console.log(`fetching ${url}`)
    const response = await fetch(url, { redirect: "follow" })
    if (!response.ok) throw new Error(`Failed to download ${url}: HTTP ${response.status}`)
    await writeFile(archive, new Uint8Array(await response.arrayBuffer()))
  }

  const archived = await sha256(new Uint8Array(await readFile(archive)))
  if (archived !== target.archived) {
    await rm(archive, { force: true })
    throw new Error(
      `ripgrep archive checksum mismatch for ${target.triple}: expected ${target.archived}, received ${archived}`,
    )
  }

  if (!(await Bun.file(executable).exists())) {
    await rm(extracted, { recursive: true, force: true })
    await mkdir(extracted, { recursive: true })
    await extractArchive({ archive, target, directory: extracted })
  }

  const resolved = await sha256File(executable).catch(() => undefined)
  if (resolved !== target.executable)
    throw new Error(
      `ripgrep executable checksum mismatch for ${target.triple}: expected ${target.executable}, received ${resolved}`,
    )

  return { source: executable, version: VERSION, sha256: target.executable }
}
