#!/usr/bin/env bun

// Reproducible acquisition for the offline grammar assets in src/parser/grammars.
// `bun run fetch-grammars` restores missing or stale files from the pinned npm
// tarballs recorded in manifest.json; `bun run fetch-grammars --check` only
// verifies checksums and never touches the network.

import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

type Grammar = {
  language: string
  file: string
  package: string
  license: string
  repository: string
  tarball: string
  member: string
  bytes: number
  sha256: string
  note?: string
}

type Manifest = { description: string; grammars: Grammar[] }

const directory = fileURLToPath(new URL("../src/parser/grammars/", import.meta.url))
const manifest = (await Bun.file(path.join(directory, "manifest.json")).json()) as Manifest
const check = process.argv.includes("--check")

const temporary = await mkdtemp(path.join(tmpdir(), "openbots-grammars-"))
const stale: Grammar[] = []

for (const grammar of manifest.grammars) {
  const target = path.join(directory, grammar.file)
  if (existsSync(target) && (await readFile(target)).length === grammar.bytes) {
    if (digest(await readFile(target)) === grammar.sha256) continue
  }
  stale.push(grammar)
}

if (stale.length === 0) {
  console.log(`Verified ${manifest.grammars.length} grammar assets`)
  process.exit(0)
}

if (check) {
  await rm(temporary, { recursive: true, force: true })
  throw new Error(`Grammar assets are missing or corrupt: ${stale.map((grammar) => grammar.file).join(", ")}`)
}

for (const grammar of stale) {
  const response = await fetch(grammar.tarball)
  if (!response.ok) throw new Error(`Failed to download ${grammar.package}: HTTP ${response.status}`)
  const tarball = path.join(temporary, `${grammar.language}.tgz`)
  await writeFile(tarball, new Uint8Array(await response.arrayBuffer()))
  const extracted = path.join(temporary, grammar.language)
  await mkdir(extracted, { recursive: true })
  const result = Bun.spawnSync(["tar", "-xzf", tarball, "-C", extracted, grammar.member])
  if (result.exitCode !== 0) throw new Error(`Failed to extract ${grammar.file}: ${result.stderr.toString()}`)
  const bytes = await readFile(path.join(extracted, grammar.member))
  // Never install a binary that does not match the reviewed checksum.
  if (digest(bytes) !== grammar.sha256) throw new Error(`Checksum mismatch for ${grammar.file}`)
  await writeFile(path.join(directory, grammar.file), bytes)
  console.log(`Restored ${grammar.file} from ${grammar.package}`)
}

await rm(temporary, { recursive: true, force: true })
console.log(`Restored ${stale.length} grammar assets`)

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}
