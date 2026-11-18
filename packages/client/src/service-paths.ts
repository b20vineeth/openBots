import { homedir } from "node:os"
import { join } from "node:path"

// Where the CLI registers its service, and therefore where every launcher has to look for it.
// The directory is OpenBots-owned: a legacy `opencode` directory is never consulted, so an
// installation that still has one cannot redirect the registration away from the path the CLI
// writes. Keep this module free of Effect so the Promise client never loads the Effect runtime.

/** Root of the XDG state directories the CLI resolves its own directories in. */
export function stateRoot(stateHome = process.env["XDG_STATE_HOME"]) {
  return stateHome ?? join(homedir(), ".local", "state")
}

/** The application state directory the CLI registers in. */
export function stateDirectory(root = stateRoot()) {
  return join(root, "openbots")
}

/** Absolute path of a service registration file (`service.json`, `service-local.json`, ...). */
export function registrationFile(name: string, root?: string) {
  return join(stateDirectory(root), name)
}
