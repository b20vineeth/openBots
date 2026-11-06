export * as SandboxExecution from "./execution.js"

import type { Sandbox } from "@openbots/schema/sandbox"

/**
 * The process-local registry of running sandboxed executions. Revocation is a security action, so
 * an execution started under a capability keeps running only while that capability is still held:
 * revoking it terminates the live job instead of letting an already-approved process finish under
 * permissions the project no longer grants. Nothing here survives a restart, which is the safe
 * direction — a lost registration can only stop termination, never authorize a launch.
 */
export interface Handle {
  readonly projectID: string
  readonly sessionID: string
  readonly capabilities: ReadonlyArray<Sandbox.Capability>
  /** Terminates the whole job; the process tree dies through the launcher's job object. */
  readonly terminate: () => void
}

const active = new Map<number, Handle>()
let sequence = 0

/** Registers one running execution and returns the function that forgets it. */
export function register(handle: Handle) {
  const id = ++sequence
  active.set(id, handle)
  return () => {
    active.delete(id)
  }
}

export function running() {
  return active.size
}

/**
 * Terminates every execution whose project (and, when given, session and capability) matches.
 * A revocation without a capability ends every execution of the session or project, because
 * "this project no longer allows what it allowed" is not a narrower statement than the grant was.
 */
export function revoke(input: {
  readonly projectID: string
  readonly sessionID?: string
  readonly capabilities?: ReadonlyArray<Sandbox.Capability>
}) {
  const terminated: number[] = []
  for (const [id, handle] of active) {
    if (handle.projectID !== input.projectID) continue
    if (input.sessionID !== undefined && handle.sessionID !== input.sessionID) continue
    if (
      input.capabilities !== undefined &&
      !input.capabilities.some((capability) => handle.capabilities.includes(capability))
    )
      continue
    terminated.push(id)
  }
  for (const id of terminated) {
    const handle = active.get(id)
    active.delete(id)
    handle?.terminate()
  }
  return terminated.length
}
