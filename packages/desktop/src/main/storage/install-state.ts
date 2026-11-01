// What a profile is made of: the main-process settings, drafts, persisted window state, and the
// legacy `.dat` stores. A user-data directory holding none of these is not a profile the user has
// used, which is what first-launch detection and profile migration both key off.
export function isAppStateEntry(entry: { name: string; directory: boolean }) {
  if (entry.name === "opencode.settings") return true

  if (entry.name.endsWith(".dat")) return true

  if (entry.name === "drafts.sqlite") return true

  if (/^window-state-.+\.json$/.test(entry.name)) return true

  return entry.directory && entry.name === "opencode"
}

export function hasExistingAppState(entries: Array<{ name: string; directory: boolean }>) {
  return entries.some(isAppStateEntry)
}
