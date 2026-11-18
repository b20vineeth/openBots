import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// Where the CLI registers its service. The CLI resolves its state directory once at startup
// (@openbots/util/global): `<root>/openbots`, except on an installation that still has the legacy
// `<root>/opencode` directory, which it keeps using. A launcher that names a registration file
// itself has to apply the same rule, or it polls a path nobody writes.
// Keep this module free of Effect so the Promise client never loads the Effect runtime.

/** Root of the XDG state directories the CLI resolves its own directories in. */
export function stateRoot(stateHome = process.env["XDG_STATE_HOME"]) {
  return stateHome ?? join(homedir(), ".local", "state")
}

/** The application state directory the CLI registers in: `openbots`, or a legacy `opencode`. */
export function stateDirectory(root = stateRoot()) {
  const current = join(root, "openbots")
  const legacy = join(root, "opencode")
  return existsSync(current) || !existsSync(legacy) ? current : legacy
}

/** Absolute path of a service registration file (`service.json`, `service-local.json`, ...). */
export function registrationFile(name: string, root?: string) {
  return join(stateDirectory(root), name)
}
