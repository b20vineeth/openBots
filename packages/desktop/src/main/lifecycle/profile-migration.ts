export * as ProfileMigration from "./profile-migration"

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { isAppStateEntry } from "../storage/install-state"

// The application identity moved from `ai.opencode.desktop*` to `ai.openbot.desktop*`, and the
// Electron user-data directory is named after it. An existing profile is therefore carried to the
// new directory once, so that upgrading does not look like a fresh installation. Production keeps
// `com.openbots.editor` and has no predecessor. The legacy directory is never modified or removed,
// so an older build still finds its own data.
const LEGACY_IDS: Record<string, string> = {
  "ai.openbot.desktop.dev": "ai.opencode.desktop.dev",
  "ai.openbot.desktop.beta": "ai.opencode.desktop.beta",
}

// Written before copying and completed afterwards, so an interrupted migration resumes on the next
// launch instead of looking like a destination the user has already been using.
const MARKER = "profile-migration.json"

type Marker = { readonly from: string; readonly complete: boolean }

export type Result =
  | { readonly status: "no-predecessor" | "no-legacy-profile" | "already-migrated" | "destination-in-use" }
  | { readonly status: "migrated"; readonly entries: readonly string[] }

/** Carry a profile written under the previous application identity to its new directory. */
export function migrate(appData: string, appID: string): Result {
  const legacyID = LEGACY_IDS[appID]

  if (!legacyID) return { status: "no-predecessor" }
  const legacy = path.join(appData, legacyID)
  const destination = path.join(appData, appID)

  if (!existsSync(legacy)) return { status: "no-legacy-profile" }
  const marker = readMarker(destination)

  if (marker?.complete) return { status: "already-migrated" }
  // The new identity is already in use. Copying older state underneath it would mix two profiles,
  // so the user keeps what the new identity wrote and nothing is overwritten.
  if (!marker && entries(destination).some(isAppStateEntry)) return { status: "destination-in-use" }

  writeMarker(destination, { from: legacyID, complete: false })
  const copied = entries(legacy)
    .filter(isAppStateEntry)
    .flatMap((entry) => (copyEntry(path.join(legacy, entry.name), path.join(destination, entry.name)) ? [entry.name] : []))
  writeMarker(destination, { from: legacyID, complete: true })

  return { status: "migrated", entries: copied }
}

/** Whether the profile exists without any application state, which is what an interrupted copy leaves. */
function entries(directory: string) {
  if (!existsSync(directory)) return []

  return readdirSync(directory, { withFileTypes: true }).map((entry) => ({
    name: entry.name,
    directory: entry.isDirectory(),
  }))
}

// Staged beside the destination, so an interrupted copy never leaves a half-written entry that a
// later run would treat as data the new identity already owns.
function copyEntry(source: string, destination: string) {
  if (existsSync(destination)) return false
  const staging = `${destination}.migrating-${process.pid}`

  rmSync(staging, { recursive: true, force: true })
  cpSync(source, staging, { recursive: true })
  renameSync(staging, destination)

  return true
}

function readMarker(directory: string): Marker | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(directory, MARKER), "utf8"))

    if (typeof parsed !== "object" || parsed === null) return undefined
    if (!("from" in parsed) || typeof parsed.from !== "string") return undefined
    if (!("complete" in parsed) || typeof parsed.complete !== "boolean") return undefined

    return { from: parsed.from, complete: parsed.complete }
  } catch {
    return undefined
  }
}

function writeMarker(directory: string, marker: Marker) {
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, MARKER), JSON.stringify({ ...marker, version: 1 }), "utf8")
}
