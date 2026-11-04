import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const CHECKOUT_FILE = "checkout.json"

const INSTANCE_FILE = "instance.json"

/** What one launch records about itself, so a blocked launch can name the instance holding the lock. */
export type Instance = {
  pid: number
  appPath: string
  commit: string
  version: string
  channel: string
  userData: string
  startedAt: string
}

/**
 * The userData directory a launch works in.
 *
 * Every unpackaged checkout shares one application identity, and Electron scopes its single-instance
 * lock to userData, so two checkouts take turns refusing to start and would also share one profile's
 * tabs and drafts. The first checkout to launch claims the shared profile, which leaves an existing
 * development profile and its sign-ins where they are; any later checkout works beside it in a directory
 * of its own. `openbots_DESKTOP_SHARED_PROFILE=1` opts back into the shared profile on purpose.
 */
export function resolveProfile(input: {
  appData: string
  appId: string
  appPath: string
  packaged: boolean
  shared: boolean
}) {
  const shared = path.join(input.appData, input.appId)

  if (input.packaged || input.shared) return { userData: shared, isolated: false }

  const owner = readCheckout(shared)

  if (owner !== undefined && owner !== input.appPath)
    return { userData: `${shared}-${checkoutHash(input.appPath)}`, isolated: true }

  writeCheckout(shared, input.appPath)

  return { userData: shared, isolated: false }
}

/** One launch's record, written once it holds the lock so a blocked launch can read its identity. */
export function writeInstance(userData: string, instance: Instance) {
  writeJson(path.join(userData, INSTANCE_FILE), instance)
}

export function readInstance(userData: string): Instance | undefined {
  const value = readJson(path.join(userData, INSTANCE_FILE))

  if (!isObject(value)) return undefined
  if (typeof value.pid !== "number" || typeof value.appPath !== "string") return undefined

  return {
    pid: value.pid,
    appPath: value.appPath,
    commit: typeof value.commit === "string" ? value.commit : "unknown",
    version: typeof value.version === "string" ? value.version : "unknown",
    channel: typeof value.channel === "string" ? value.channel : "unknown",
    userData,
    startedAt: typeof value.startedAt === "string" ? value.startedAt : "unknown",
  }
}

/** What to tell a person whose launch did not get the lock, naming the instance that holds it. */
export function describeConflict(instance: Instance | undefined, userData: string) {
  if (!instance)
    return [
      `Another OpenBots Editor is already running with the profile at ${userData}.`,
      "Quit it and start again.",
    ].join("\n")

  return [
    "Another OpenBots Editor is already running with this profile:",
    "",
    `  started:  ${instance.startedAt}`,
    `  pid:      ${instance.pid}`,
    `  checkout: ${instance.appPath}`,
    `  commit:   ${instance.commit}`,
    `  version:  ${instance.version}`,
    `  channel:  ${instance.channel}`,
    `  profile:  ${userData}`,
    "",
    "Quit that instance and start again. A second checkout keeps a profile of its own automatically;",
    "openbots_DESKTOP_SHARED_PROFILE=1 forces the shared one instead.",
  ].join("\n")
}

function checkoutHash(appPath: string) {
  return createHash("sha256").update(appPath).digest("hex").slice(0, 8)
}

function readCheckout(shared: string): string | undefined {
  const value = readJson(path.join(shared, CHECKOUT_FILE))

  return isObject(value) && typeof value.path === "string" ? value.path : undefined
}

function writeCheckout(shared: string, appPath: string) {
  writeJson(path.join(shared, CHECKOUT_FILE), { path: appPath })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// A truncated or hand-edited marker must not stop the application from starting.
function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined

  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 2))
}
