export * as ExecutionContext from "./execution-context.js"

/**
 * The authorization an extension invocation runs under.
 *
 * One context is created at a trusted invocation boundary from state the host owns: the installed
 * manifest, the grant journal, and a project the backend resolution confirmed. Extension code never
 * supplies any of those fields. Privileged services read the context for the invocation they are
 * serving, so two concurrent invocations of the same extension never share an authorization.
 *
 * The context is propagated with AsyncLocalStorage rather than a module-level "current project":
 * concurrent invocations have independent stores, and an access made outside any invocation sees no
 * project at all.
 */

import { AsyncLocalStorage } from "node:async_hooks"
import { Capabilities } from "./capabilities"
import { classify, type Scope } from "./policy"

export type Origin = "application" | "project"

export type Project = {
  /** The trusted project id, as the backend reports it. Never an extension-supplied value. */
  readonly id: string
  /** The project root the backend reported for that id. */
  readonly root: string
}

export type Context = {
  /** The installed extension this invocation belongs to. */
  readonly extension: {
    readonly id: string
    readonly version: string
    /** The installation identity project approvals are bound to. */
    readonly installation: string
  }
  /** The trusted project, when the invocation was authorized for one. */
  readonly project?: Project
  readonly sessionID?: string
  /** Unique per invocation, so an audit entry names exactly one execution. */
  readonly invocationID: string
  readonly declared: ReadonlyArray<string>
  /** The permissions admitted for this invocation's scope, snapshotted when it was created. */
  readonly granted: ReadonlyArray<string>
  readonly origin: Origin
  /** Aborts when the caller cancels or the providing instance goes away. */
  readonly signal: AbortSignal
  readonly issuedAt: number
  /** The invocation must not start a new sensitive operation after this time. */
  readonly expiresAt: number
  /** Reads the live journal, so a revocation after creation refuses the next sensitive access. */
  readonly verify: (permission: string) => boolean
}

export class Stale extends Error {
  readonly code = "staleContext"

  constructor(
    readonly invocation: string,
    readonly reason: "expired" | "cancelled",
  ) {
    super(`Invocation ${invocation} is ${reason}, so the capability is denied.`)
  }
}

const storage = new AsyncLocalStorage<Context>()

/** How long one invocation may make sensitive accesses before it must be re-authorized. */
export const lifetime = 60_000

/**
 * Builds a context from trusted inputs. The project, declaration and grant are computed by the
 * caller from the host's own state; nothing here reads extension code.
 */
export function create(input: {
  readonly extension: { readonly id: string; readonly version: string; readonly installation: string }
  readonly project?: Project
  readonly sessionID?: string
  readonly invocationID: string
  readonly declared: ReadonlyArray<string>
  readonly granted: ReadonlyArray<string>
  readonly signal: AbortSignal
  readonly verify: (permission: string) => boolean
  readonly at?: number
  readonly lifetimeMs?: number
}): Context {
  const at = input.at ?? Date.now()

  return Object.freeze({
    extension: Object.freeze({ ...input.extension }),
    ...(input.project === undefined ? {} : { project: Object.freeze({ ...input.project }) }),
    ...(input.sessionID === undefined ? {} : { sessionID: input.sessionID }),
    invocationID: input.invocationID,
    declared: Object.freeze([...input.declared]),
    granted: Object.freeze([...input.granted]),
    origin: input.project === undefined ? "application" : "project",
    signal: input.signal,
    issuedAt: at,
    expiresAt: at + (input.lifetimeMs ?? lifetime),
    verify: input.verify,
  })
}

/** Rejects a context that was cancelled or ran past its deadline. */
export function validate(context: Context, at = Date.now()) {
  if (context.signal.aborted) throw new Stale(context.invocationID, "cancelled")
  if (at > context.expiresAt) throw new Stale(context.invocationID, "expired")
}

/**
 * Refuses a sensitive access unless the invocation declared and still holds the permission in the
 * scope it needs. A project permission needs a project-authorized invocation; an application
 * permission may be used from either scope.
 */
export function requireCapability(context: Context, permission: string, scope: Scope) {
  validate(context)

  if (scope === "project" && context.project === undefined)
    throw new Capabilities.Denied(context.extension.id, permission, "missing_project")
  if (classify(permission) === undefined)
    throw new Capabilities.Denied(context.extension.id, permission, "unknown_permission", context.project?.id)
  if (!context.declared.includes(permission))
    throw new Capabilities.Denied(context.extension.id, permission, "undeclared", context.project?.id)
  if (!context.verify(permission))
    throw new Capabilities.Denied(context.extension.id, permission, "missing_grant", context.project?.id)
}

/**
 * Slides the current invocation's deadline forward after a permitted access.
 *
 * Long browser and workflow tasks make many sensitive accesses over more than one lifetime. Each
 * permitted access has just re-checked the live journal for that capability, so it is evidence the
 * invocation is still authorized; renewal never happens for an expired, cancelled or denied call.
 * Non-sensitive work between accesses does not extend the deadline by itself.
 */
export function renew(at = Date.now()) {
  const context = storage.getStore()

  if (!context || context.signal.aborted || at > context.expiresAt) return

  storage.enterWith(Object.freeze({ ...context, expiresAt: at + lifetime }))
}

/** Runs `run` as the invocation, so every privileged access inside it sees this context. */
export function run<Value>(context: Context, callback: () => Value): Value {
  return storage.run(context, callback)
}

/** The invocation being served on this async chain, if any. */
export function current() {
  return storage.getStore()
}
