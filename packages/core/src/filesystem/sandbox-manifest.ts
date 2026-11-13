export * as SandboxManifest from "./sandbox-manifest.js"

import { createHash } from "node:crypto"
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
}

export function path(launcher: string) {
  return launcher + ".manifest.json"
}

export function sha256(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex")
}

export function of(bytes: Uint8Array, version: string): Manifest {
  return { version, protocolVersion: PROTOCOL_VERSION, sha256: sha256(bytes) }
}

/** Writes the manifest for the artifact as it exists on disk now, and returns its SHA-256. */
export async function provision(launcher: string, version: string) {
  const manifest = of(await readFile(launcher), version)

  await writeFile(path(launcher), JSON.stringify(manifest, null, 2) + "\n")

  return manifest.sha256
}
