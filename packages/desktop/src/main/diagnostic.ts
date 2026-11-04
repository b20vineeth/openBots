import { app } from "electron"
import { CHANNEL, VERSION } from "./constants"

/**
 * The identity of the running build.
 *
 * It reaches the support bundle's manifest and, when a developer asks for it with
 * `openbots_DESKTOP_DIAGNOSTIC=1`, one log line at startup. It stays out of every normal screen: a
 * bundle or executable left over from an earlier build is otherwise impossible to see.
 */
export function buildIdentity() {
  return {
    version: VERSION,
    channel: CHANNEL,
    commit: import.meta.env.openbots_GIT_COMMIT,
    builtAt: import.meta.env.openbots_BUILD_TIME,
    executablePath: process.execPath,
    appPath: app.getAppPath(),
    packaged: app.isPackaged,
    userData: app.getPath("userData"),
  }
}

export const diagnosticRequested = process.env.openbots_DESKTOP_DIAGNOSTIC === "1"
