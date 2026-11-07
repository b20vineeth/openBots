export * as BrowserRuntime from "./runtime.js"

import { playwrightDriver } from "./driver.js"
import { create, type Manager } from "./manager.js"

/**
 * The process-global browser registry. Browser processes outlive one tool call, so the manager is
 * shared like `SessionExecution` rather than created per Location; every session inside it is still
 * owned by exactly one project and conversation.
 */
let current: Manager | undefined

export function manager(): Manager {
  current ??= create({ driver: playwrightDriver })
  return current
}

export function shutdown() {
  const manager = current
  current = undefined
  return manager?.closeAll()
}
