export * as SandboxService from "./service.js"

import { and, eq } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import type { Agent } from "@openbots/schema/agent"
import type { Project } from "@openbots/schema/project"
import { Sandbox } from "@openbots/schema/sandbox"
import type { SessionID } from "@openbots/schema/session-id"
import { Database } from "../database/database.js"
import { SandboxCapability } from "./capability.js"
import { SandboxDriver } from "./driver.js"
import { SandboxExecution } from "./execution.js"
import { SandboxPolicy } from "./policy.js"
import { SandboxPolicyTable } from "./sql.js"

export type Policy = Sandbox.Policy
export type Capability = Sandbox.Capability
export type Enforcement = Sandbox.Enforcement
export type Reason = Sandbox.Reason
export type Settings = Sandbox.PolicySettings

/** How long an approved elevation lasts. Consent is for the work in front of the user, not forever. */
export const grantLifetime = 30 * 60_000

export interface Request {
  readonly projectID: Project.ID
  readonly sessionID: SessionID
  readonly agent?: Agent.ID
  readonly action: string
  readonly resources: ReadonlyArray<string>
  readonly metadata?: Record<string, unknown>
  /**
   * Set only by an operation that genuinely names no resource. Without it, a protected operation
   * with an empty resource list is refused rather than treated as reaching everything.
   */
  readonly resourceFree?: boolean
}

/**
 * `allow` leaves the operation to the ordinary permission rules; `ask` asks for a prompt the
 * sandbox wants shown even when a rule or a project mode would have run it; `deny` refuses it.
 */
export type Decision =
  | {
      readonly effect: "allow"
      readonly capability?: Capability
      readonly enforcement: Enforcement
      readonly revision?: number
    }
  | {
      readonly effect: "ask"
      readonly capability: Capability
      readonly elevation: boolean
      readonly reason: Reason
      readonly message: string
      readonly enforcement: Enforcement
      readonly revision: number
    }
  | {
      readonly effect: "deny"
      readonly capability?: Capability
      readonly reason: Reason
      readonly message: string
      readonly enforcement: Enforcement
      readonly revision?: number
    }

/** The project changed its policy between the caller reading it and writing it. */
export class ConflictError extends Schema.TaggedError<ConflictError>()("Sandbox.ConflictError", {
  projectID: Schema.String,
  expected: Schema.Int,
  actual: Schema.Int,
}) {}

/** The policy cannot be stored as given, so it is refused rather than written and misread later. */
export class InvalidPolicyError extends Schema.TaggedError<InvalidPolicyError>()("Sandbox.InvalidPolicyError", {
  reason: Sandbox.Reason,
  message: Schema.String,
}) {}

export interface Interface {
  readonly get: (projectID: Project.ID) => Effect.Effect<Policy>
  readonly set: (input: {
    readonly projectID: Project.ID
    readonly settings: Settings
    /** The revision the caller based its edit on; omitted writes unconditionally. */
    readonly expectedRevision?: number
  }) => Effect.Effect<Policy, ConflictError | InvalidPolicyError>
  readonly evaluate: (request: Request) => Effect.Effect<Decision>
  /** Grants one capability to one session until it expires. Only a user's answer may call this. */
  readonly grant: (input: {
    readonly projectID: Project.ID
    readonly sessionID: SessionID
    readonly capability: Capability
    readonly ttlMs?: number
  }) => Effect.Effect<void>
  readonly revoke: (input: {
    readonly projectID: Project.ID
    readonly sessionID: SessionID
    readonly capability?: Capability
  }) => Effect.Effect<void>
  readonly elevations: (input: {
    readonly projectID: Project.ID
    readonly sessionID: SessionID
  }) => Effect.Effect<ReadonlyArray<Capability>>
  readonly probe: () => Effect.Effect<SandboxDriver.Probe>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Sandbox") {}

// The stored JSON is a trust boundary: an older build, a hand-edited database, or a partial write
// can contain values this build does not understand, and any of them must fall back to the
// restrictive mode rather than to ordinary behavior.
const decodeMode = Schema.decodeUnknownOption(Sandbox.Mode)
const decodeAnswers = Schema.decodeUnknownOption(Sandbox.CapabilityAnswers)
const registry = new Set<string>(Sandbox.Capabilities)

interface Stored {
  readonly policy: Policy
  /** The row exists but this build cannot read it, so its answers are the restrictive fallback. */
  readonly invalid: boolean
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const driver = yield* SandboxDriver.Service
    // Policies are read on every evaluation, so a project is cached until a write through this
    // service invalidates it. Nothing else writes this table, which is the same limit the stored
    // approval policy documents.
    const cache = new Map<Project.ID, Stored>()
    // Elevations live in this process only. A restart drops them, which is the safe direction.
    const grants = new Map<string, Map<Capability, number>>()

    const key = (projectID: Project.ID, sessionID: SessionID) => `${projectID}\u0000${sessionID}`

    const read = (row: typeof SandboxPolicyTable.$inferSelect): Stored => {
      const mode = decodeMode(row.mode)
      // Schema decoding drops keys it does not know, so an unrecognized capability would otherwise
      // read as an empty answer instead of as a policy this build cannot honor. A policy that names
      // one is unreadable, which is the fail-closed direction.
      const unknown = Object.keys(row.capabilities ?? {}).filter((capability) => !registry.has(capability))
      const answers = decodeAnswers(row.capabilities ?? {})
      if (Option.isNone(mode) || Option.isNone(answers) || unknown.length > 0)
        return { policy: SandboxPolicy.fallback(row.revision), invalid: true }
      return { policy: { mode: mode.value, capabilities: answers.value, revision: row.revision }, invalid: false }
    }

    const load = Effect.fnUntraced(function* (projectID: Project.ID) {
      const cached = cache.get(projectID)
      if (cached) return cached
      const row = yield* db
        .select()
        .from(SandboxPolicyTable)
        .where(eq(SandboxPolicyTable.project_id, projectID))
        .get()
        .pipe(Effect.orDie)
      // A project that has never stored a policy keeps the behavior it had before sandbox policies
      // existed; only a stored policy this build cannot read becomes the restrictive fallback.
      const stored: Stored = row
        ? read(row)
        : { policy: { ...Sandbox.PolicyDefault, revision: Sandbox.PolicyDefaultRevision }, invalid: false }
      if (cache.size >= 256) cache.delete(cache.keys().next().value!)
      cache.set(projectID, stored)
      return stored
    })

    const get = Effect.fn("Sandbox.get")(function* (projectID: Project.ID) {
      return (yield* load(projectID)).policy
    })

    /**
     * Clears every elevation a project holds, so a policy change cannot leave a stale grant alive.
     * A stored policy change is a revocation: a running job may not keep permissions the project no
     * longer grants, so its execution is terminated here rather than allowed to finish.
     */
    const revokeProject = (projectID: Project.ID) => {
      for (const scope of grants.keys())
        if (scope.startsWith(`${projectID}\u0000`)) grants.delete(scope)
      SandboxExecution.revoke({ projectID })
    }

    const set = Effect.fn("Sandbox.set")(function* (input: {
      readonly projectID: Project.ID
      readonly settings: Settings
      readonly expectedRevision?: number
    }) {
      const unknown = Object.keys(input.settings.capabilities).filter((capability) => !registry.has(capability))
      if (unknown.length > 0)
        return yield* new InvalidPolicyError({
          reason: "unknown_capability",
          message: `Unknown sandbox capability: ${unknown.join(", ")}.`,
        })
      const current = (yield* load(input.projectID)).policy
      const expected = input.expectedRevision ?? current.revision
      if (expected !== current.revision)
        return yield* new ConflictError({
          projectID: input.projectID,
          expected,
          actual: current.revision,
        })
      // An unchanged policy keeps its revision, so a no-op save cannot invalidate decisions made
      // under it.
      if (SandboxPolicy.equal(current, input.settings)) return current

      const next = current.revision + 1
      const updated = yield* db
        .update(SandboxPolicyTable)
        .set({
          mode: input.settings.mode,
          capabilities: input.settings.capabilities,
          revision: next,
          time_updated: Date.now(),
        })
        .where(
          and(
            eq(SandboxPolicyTable.project_id, input.projectID),
            eq(SandboxPolicyTable.revision, current.revision),
          ),
        )
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (updated) {
        const stored = read(updated)
        cache.set(input.projectID, stored)
        revokeProject(input.projectID)
        return stored.policy
      }

      // A first policy for this project has no row to compare against; the insert is still guarded so
      // a concurrent first write cannot be overwritten.
      const inserted = yield* db
        .insert(SandboxPolicyTable)
        .values({
          project_id: input.projectID,
          mode: input.settings.mode,
          capabilities: input.settings.capabilities,
          revision: next,
        })
        .onConflictDoNothing()
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (inserted) {
        const stored = read(inserted)
        cache.set(input.projectID, stored)
        revokeProject(input.projectID)
        return stored.policy
      }

      cache.delete(input.projectID)
      const latest = (yield* load(input.projectID)).policy
      return yield* new ConflictError({ projectID: input.projectID, expected, actual: latest.revision })
    })

    const evaluate = Effect.fn("Sandbox.evaluate")(function* (request: Request) {
      const requested = SandboxCapability.classify({
        action: request.action,
        resources: request.resources,
        metadata: request.metadata,
      })
      // Nothing the sandbox knows how to judge: the ordinary permission rules own this operation,
      // exactly as they did before this layer existed.
      if (requested.length === 0) return { effect: "allow" as const, enforcement: "policy" as const }
      const stored = yield* load(request.projectID)
      const revision = stored.policy.revision
      const first = requested[0]!
      // A protected operation with no resource scope would otherwise be authorized for everything.
      if (!request.resourceFree && request.resources.length === 0)
        return {
          effect: "deny" as const,
          capability: first,
          reason: "missing_scope" as const,
          message: `This operation named no resource, so the sandbox cannot authorize ${first}.`,
          enforcement: "policy" as const,
          revision,
        }
      const probe = yield* driver.probe()
      const held = grants.get(key(request.projectID, request.sessionID))
      const pending: Array<Extract<Decision, { effect: "ask" }>> = []
      for (const capability of requested) {
        const granted = (held?.get(capability) ?? 0) > Date.now()
        const resolution = SandboxPolicy.resolve({ policy: stored.policy, capability, granted, probe })
        if (resolution.effect === "deny")
          return {
            effect: "deny" as const,
            capability,
            reason: stored.invalid ? ("invalid_policy" as const) : resolution.reason,
            message: explain(stored, resolution.reason, capability),
            enforcement: resolution.reason === "isolation_unsupported" ? ("unavailable" as const) : ("policy" as const),
            revision,
          }
        if (resolution.effect === "ask")
          pending.push({
            effect: "ask" as const,
            capability,
            elevation: resolution.elevation,
            reason: resolution.reason,
            message: explain(stored, resolution.reason, capability),
            enforcement: "policy" as const,
            revision,
          })
      }
      const ask = pending[0]
      if (ask) return ask
      return { effect: "allow" as const, capability: first, enforcement: "policy" as const, revision }
    })

    const grant = Effect.fn("Sandbox.grant")(function* (input: {
      readonly projectID: Project.ID
      readonly sessionID: SessionID
      readonly capability: Capability
      readonly ttlMs?: number
    }) {
      const scope = grants.get(key(input.projectID, input.sessionID)) ?? new Map<Capability, number>()
      scope.set(input.capability, Date.now() + (input.ttlMs ?? grantLifetime))
      grants.set(key(input.projectID, input.sessionID), scope)
    })

    const revoke = Effect.fn("Sandbox.revoke")(function* (input: {
      readonly projectID: Project.ID
      readonly sessionID: SessionID
      readonly capability?: Capability
    }) {
      const scope = key(input.projectID, input.sessionID)
      if (input.capability === undefined) grants.delete(scope)
      else grants.get(scope)?.delete(input.capability)
      // Revocation terminates the live job that was started under the revoked capability. Lifting
      // the grant alone would let an already-approved process keep using it.
      SandboxExecution.revoke({
        projectID: input.projectID,
        sessionID: input.sessionID,
        ...(input.capability === undefined ? {} : { capabilities: [input.capability] }),
      })
    })

    const elevations = Effect.fn("Sandbox.elevations")(function* (input: {
      readonly projectID: Project.ID
      readonly sessionID: SessionID
    }) {
      const scope = grants.get(key(input.projectID, input.sessionID))
      if (!scope) return []
      const now = Date.now()
      return Array.from(scope.entries()).flatMap(([capability, expiresAt]) => (expiresAt > now ? [capability] : []))
    })

    return Service.of({ get, set, evaluate, grant, revoke, elevations, probe: () => driver.probe() })
  }),
)

/** Human-facing text for a refusal. It names the capability and the rule, never a command or path. */
function explain(stored: Stored, reason: Sandbox.Reason, capability: Capability) {
  if (stored.invalid)
    return `This project's sandbox policy could not be read, so the project runs in ${stored.policy.mode} mode until the policy is saved again. ${capability} is refused.`
  switch (reason) {
    case "mode_denied":
      return `This project's sandbox mode (${stored.policy.mode}) refuses ${capability}.`
    case "policy_denied":
      return `This project's sandbox policy denies ${capability}.`
    case "approval_required":
      return `This project's sandbox policy asks before ${capability}.`
    case "elevation_required":
      return `This project denies ${capability}. Approving it here grants it to this session until the grant expires.`
    case "isolation_unsupported":
      return `This platform cannot confine ${capability} to the project, so OpenBots refuses it rather than run it unconfined.`
    case "missing_scope":
      return `This operation named no resource, so the sandbox cannot authorize ${capability}.`
    case "unknown_capability":
      return `This build does not recognize ${capability}, so it refuses it.`
    case "invalid_policy":
      return `This project's sandbox policy could not be read, so ${capability} is refused.`
  }
}

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, SandboxDriver.node] })
