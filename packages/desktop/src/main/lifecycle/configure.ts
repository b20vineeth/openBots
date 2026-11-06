import { randomUUID } from "node:crypto"
import { mkdirSync, rmSync } from "node:fs"
import { enableCompileCache } from "node:module"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { app, dialog } from "electron"
import { APP_ID, APP_NAME, CHANNEL, VERSION } from "../constants"
import { ProfileMigration } from "./profile-migration"
import { describeConflict, readInstance, resolveProfile, writeInstance } from "./profile"

const testOnboarding = process.env.openbots_TEST_ONBOARDING === "1"

/** The profile migration's outcome, logged once the application's own logging is available. */
export let profileMigration: ProfileMigration.Result | undefined

/** Whether this launch works in a development profile of its own, logged with the profile. */
export let isolatedProfile: boolean | undefined

const jsCallStackFeature = "DocumentPolicyIncludeJSCallStacksInCrashReports"

// Runs synchronously from the entry module, before Chromium is ready: command-line switches only
// take effect before ready, the single-instance lock is scoped to userData, and the early window
// needs userData to find the persisted window list and state.
export function configureApplication() {
  try {
    process.chdir(homedir())
  } catch {}

  process.env.openbots_DISABLE_EMBEDDED_WEB_UI = "true"

  app.setName(APP_NAME)
  app.setAppUserModelId(APP_ID)
  app.commandLine.appendSwitch("proxy-bypass-list", "<-loopback>")
  const features = app.commandLine.getSwitchValue("enable-features")
  app.commandLine.appendSwitch("enable-features", features ? `${jsCallStackFeature},${features}` : jsCallStackFeature)

  if (!app.isPackaged)
    app.commandLine.appendSwitch("remote-debugging-port", process.env.openbots_DESKTOP_REMOTE_DEBUGGING_PORT ?? "9222")

  const testRoot = createTestRoot()
  // A test root is a throwaway profile and must never inherit the machine's development data, so
  // only the real one is carried across the identity change.
  if (!testRoot) profileMigration = ProfileMigration.migrate(app.getPath("appData"), APP_ID)

  const profile = testRoot
    ? { userData: path.join(testRoot, "desktop"), isolated: false }
    : resolveProfile({
        appData: app.getPath("appData"),
        appId: APP_ID,
        appPath: app.getAppPath(),
        packaged: app.isPackaged,
        shared: process.env.openbots_DESKTOP_SHARED_PROFILE === "1",
      })

  isolatedProfile = profile.isolated
  app.setPath("userData", profile.userData)

  if (testRoot) {
    app.setPath("sessionData", path.join(testRoot, "session"))
    // A throwaway profile must never create its default project in the person's real documents folder, so every
    // test root owns its documents directory, not only the onboarding fixture.
    app.setPath("documents", path.join(testRoot, "documents"))
  }

  // V8 bytecode for the main bundle survives between launches, like the renderer's code cache.
  enableCompileCache(path.join(app.getPath("userData"), "compile-cache"))
}

export function acquireApplicationLock() {
  const userData = app.getPath("userData")
  // Read before asking: the instance that holds the lock wrote its own record, and overwriting it here
  // would make a blocked launch report itself as the blocker.
  const running = readInstance(userData)

  if (app.requestSingleInstanceLock()) {
    writeInstance(userData, {
      pid: process.pid,
      appPath: app.getAppPath(),
      commit: import.meta.env.openbots_GIT_COMMIT,
      version: VERSION,
      channel: CHANNEL,
      userData,
      startedAt: new Date().toISOString(),
    })

    return true
  }

  // Losing the lock is otherwise silent: the launch ends with no window and no reason on screen, which
  // reads as a build that simply does not contain the change.
  const message = describeConflict(running, userData)
  console.error(message)
  if (!testOnboarding && !process.env.openbots_DESKTOP_TEST_ROOT && process.env.CI !== "true")
    dialog.showErrorBox("OpenBots is already running", message)
  app.quit()

  return false
}

function createTestRoot() {
  const root = testOnboarding
    ? path.join(tmpdir(), `openbots-onboarding-${randomUUID()}`)
    : process.env.openbots_DESKTOP_TEST_ROOT

  if (!root) return undefined

  if (testOnboarding) rmSync(root, { recursive: true, force: true })

  for (const dir of ["data", "config", "cache", "state", "desktop", "session", "documents"])
    mkdirSync(path.join(root, dir), { recursive: true })

  if (testOnboarding) process.env.openbots_DB = ":memory:"

  process.env.XDG_DATA_HOME = path.join(root, "data")
  process.env.XDG_CONFIG_HOME = path.join(root, "config")
  process.env.XDG_CACHE_HOME = path.join(root, "cache")
  process.env.XDG_STATE_HOME = path.join(root, "state")

  return root
}
