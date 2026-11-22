import { spawnSync } from "node:child_process"

/**
 * Electron's Windows launcher refuses to start its sandboxed processes when its install directory
 * carries an AppContainer package ACE but no ALL APPLICATION PACKAGES grant: Windows then denies the
 * sandbox token access. A workspace that an app package can write inherits such an ACE into a fresh
 * `node_modules/electron/dist`, which makes an otherwise correct install unlaunchable.
 *
 * The correction is scoped to the resolved Electron directory the test is about to run, needs no
 * elevation, and is exactly the grant Electron's own diagnostic asks for. No other path changes.
 */
export function allowElectronSandbox(directory: string) {
  if (process.platform !== "win32") return

  const listing = spawnSync("icacls", [directory], { encoding: "utf8" })
  if (listing.status !== 0) return

  const acl = listing.stdout
  // Only an inherited package entry triggers the launcher's check, and an existing grant is left as is.
  if (!/S-1-15-2-\d/.test(acl) || /S-1-15-2-1:/.test(acl)) return

  const grant = spawnSync("icacls", [directory, "/grant", "*S-1-15-2-1:(OI)(CI)(RX)"], { encoding: "utf8" })
  if (grant.status !== 0) throw new Error(`Could not let Electron's sandbox read ${directory}: ${grant.stderr.trim()}`)
  console.log(`[electron] granted ALL APPLICATION PACKAGES read/execute on ${directory}`)
}
