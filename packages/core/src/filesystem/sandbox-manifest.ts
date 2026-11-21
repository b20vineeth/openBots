export * as SandboxManifest from "./sandbox-manifest.js"

import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"

/**
 * The manifest the Windows driver trusts beside `openbots-sandbox.exe`.
 *
 * Signing rewrites the executable, so the recorded hash must describe the bytes that ship. Both the
 * development build and the packaged build provision the manifest after the last write to the
 * binary, never before it: a hash taken before signing makes the driver refuse the artifact with
 * `hash_mismatch`.
 */

/** Protocol 2 is the minimum this build drives: a session-owned output sink and a cancel file. */
export const PROTOCOL_VERSION = 2

export type Manifest = {
  readonly version: string
  readonly protocolVersion: number
  readonly sha256: string
  /**
   * SHA-256 of the launcher source this artifact was compiled from, when the build could record it.
   * The binary hash alone proves the artifact is intact, not that it matches the code beside it: a
   * worktree that never rebuilt keeps an old binary whose own old manifest still matches.
   */
  readonly sourceDigest?: string
}

export function path(launcher: string) {
  return launcher + ".manifest.json"
}

export function sha256(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex")
}

export function of(bytes: Uint8Array, version: string, sourceDigest?: string): Manifest {
  return {
    version,
    protocolVersion: PROTOCOL_VERSION,
    sha256: sha256(bytes),
    ...(sourceDigest === undefined ? {} : { sourceDigest }),
  }
}

/**
 * Writes the manifest for the artifact as it exists on disk now, and returns its SHA-256. The source
 * digest is recorded from the same source the build compiled, so a later source change invalidates
 * the artifact's verification instead of leaving a stale launcher looking current.
 */
export async function provision(launcher: string, version: string, source?: string) {
  const sourceDigest = source === undefined || !existsSync(source) ? undefined : sha256(await readFile(source))
  const manifest = of(await readFile(launcher), version, sourceDigest)

  await writeFile(path(launcher), JSON.stringify(manifest, null, 2) + "\n")

  return manifest.sha256
}
