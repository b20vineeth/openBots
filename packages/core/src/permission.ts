export * as Permission from "./permission.js"

import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Global } from "@openbots/util/global"
import { Context, Deferred, Effect, Fiber, Layer, Schema, Scope } from "effect"
import { Permission } from "@openbots/schema/permission"
import { Bus } from "./bus.js"
import { Location } from "./location.js"
import { Project } from "./project.js"
import { ProjectV2 } from "./project-v2.js"
import { Agent } from "./agent.js"
import { SessionErrors } from "./session/error.js"
import { SessionSchema } from "./session/schema.js"
import { SessionStore } from "./session/store.js"
import { Wildcard } from "./util/wildcard.js"
import { containsDirectory, sameDirectory } from "@openbots/util/path"
import { PermissionSaved } from "./permission/saved.js"
import { ProjectApproval } from "./permission/approval.js"
import { CriticalAction } from "./permission/critical.js"
import { fingerprint } from "./permission/fingerprint.js"
import { PermissionAudit } from "./permission/audit.js"
import { RiskAssessment } from "./permission/risk.js"
import { PluginHooks } from "./plugin/hooks.js"
import { Sandbox } from "./sandbox.js"

const PermissionEffect = Permission.Effect
export { PermissionEffect as Effect }
export { Rule, Ruleset } from "@openbots/schema/permission"
const missingAgentPermissions: Permission.Ruleset = [{ action: "*", resource: "*", effect: "deny" }]

/**
 * Earlier approvals persisted the VCS root discovered above the requested directory instead of the
 * directory itself, which on a typical machine is the home directory or a drive root. Those rows
 * authorize far more than the prompt showed, and since a stored rule keeps no record of what was
 * asked, they cannot be told apart from a deliberate whole-home answer. They are ignored here so a
 * stale row cannot widen access; approving the same directory again records its own scope.
 */
const spansGrantRoot = (item: PermissionSaved.Info, workspace: string) => {
  if (item.action !== "external_directory" || !item.resource.endsWith("/*")) return false
  const root = item.resource.slice(0, -2).replaceAll("\\", "/")
  const home = String(Global.Path.home).replaceAll("\\", "/")
  if (root.toLowerCase() === home.toLowerCase()) return true

  // A grant that covers the workspace from above is wider than anything the workspace needs, since
  // its own tree is already internal.
  if (containsDirectory(root, workspace) && !sameDirectory(root, workspace)) return true

  // POSIX root, a drive root (C:/*), or a UNC share root.
  return root === "/" || /^[a-z]:\/$/i.test(root) || /^\/\/[^/]+\/[^/]+$/.test(root)
}

export const ID = Permission.ID
export type ID = typeof ID.Type

export const Source = Permission.Source
export type Source = typeof Source.Type

export const Request = Permission.Request
export type Request = typeof Request.Type

export const Reply = Permission.Reply
export type Reply = typeof Reply.Type

export interface AssertInput extends Omit<Request, "id" | "message"> {
  readonly id?: ID
  readonly agent?: Agent.ID
  /**
   * Set only by an operation that genuinely names no resource. A protected operation that omits it
   * has to name one, so an empty resource list cannot quietly widen what it may reach.
   */
  readonly scope?: "resource-free"
}

export interface ReplyInput {
  readonly requestID: ID
  readonly reply: Reply
  readonly message?: string
  /** The session answering, when the caller knows it. A reply cannot cross sessions. */
  readonly sessionID?: SessionSchema.ID
}

/**
 * Where one approval stands. Only `pending` can still be answered: every other state is final, and
 * the request leaves the pending list at the same moment, so an approval is answered at most once.
 */
export type ApprovalState = "pending" | "approved" | "denied" | "cancelled" | "expired" | "consumed"

export interface AskResult {
  readonly id: ID
  readonly effect: Permission.Effect
}

export { Event } from "@openbots/schema/permission"

export class DeclinedError extends Schema.TaggedError<DeclinedError>()("Permission.DeclinedError", {}) {}

export class CorrectedError extends Schema.TaggedError<CorrectedError>()("Permission.CorrectedError", {
  feedback: Schema.String,
}) {}

export class BlockedError extends Schema.TaggedError<BlockedError>()("Permission.BlockedError", {
  rules: Permission.Ruleset,
  permission: Schema.String,
  resources: Schema.Array(Schema.String),
  reason: Schema.String.pipe(Schema.optional),
}) {
  override get message() {
    return this.reason ?? `Permission denied: ${this.permission}`
  }
}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Permission.NotFoundError", {
  requestID: ID,
}) {}

export type Error = BlockedError | CorrectedError

export function evaluate(action: string, resource: string, ...rulesets: Permission.Ruleset[]): Permission.Rule {
  return (
    rulesets
      .flat()
      .findLast((rule) => Wildcard.match(action, rule.action) && Wildcard.match(resource, rule.resource)) ?? {
      action,
      resource: "*",
      effect: "ask",
    }
  )
}

export function merge(...rulesets: Permission.Ruleset[]): Permission.Ruleset {
  return rulesets.flat()
}

export interface Interface {
  readonly close: Effect.Effect<void>
  readonly ask: (input: AssertInput) => Effect.Effect<AskResult, SessionErrors.NotFoundError>
  readonly assert: (input: AssertInput) => Effect.Effect<void, Error | SessionErrors.NotFoundError>
  readonly reply: (input: ReplyInput) => Effect.Effect<void, NotFoundError>
  readonly get: (id: ID) => Effect.Effect<Request | undefined>
  readonly forSession: (sessionID: SessionSchema.ID) => Effect.Effect<ReadonlyArray<Request>>
  readonly list: () => Effect.Effect<ReadonlyArray<Request>>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Permission") {}

interface Pending {
  readonly request: Request
  readonly agent?: Agent.ID
  readonly deferred: Deferred.Deferred<void, DeclinedError | CorrectedError>
  /** The policy scope that asked, so an approval cannot answer another project's request. */
  readonly projectID: Project.ID
  /** The location's directory project, which decides whether this location may answer at all. */
  readonly locationProjectID: Project.ID
  /** The operation the user is answering; the execution has to still match it. */
  readonly fingerprint: string
  /** The critical categories this prompt protects, empty for an ordinary prompt. */
  readonly categories: ReadonlyArray<Permission.CriticalCategory>
  /** The capability this prompt can grant to the session, when it is a sandbox elevation. */
  readonly elevation?: Sandbox.Capability
  /** The project policy revision the prompt was shown under. */
  readonly revision?: number
  /** A critical action is answered on its own, never folded into another answer. */
  readonly critical: boolean
  readonly createdAt: number
  /** Holds the request open until it expires, and is interrupted as soon as it settles. */
  timer?: Fiber.Fiber<void>
  state: ApprovalState
}

/** What one evaluation answered, and why, so the enforcement path can record it without re-deciding. */
interface Evaluation {
  readonly effect: Permission.Effect
  readonly message?: string
  readonly rules: Permission.Ruleset
  readonly critical?: CriticalAction.Classification
  /** The project policy that answered, when a critical action reached it. */
  readonly mode?: Permission.ApprovalMode
  /** The revision of that policy, so a later answer can be checked against the same settings. */
  readonly revision?: number
  readonly reason?: PermissionAudit.ReasonCode
  /** The sandbox decision that constrained this operation, when the sandbox judged it. */
  readonly sandbox?: Sandbox.Decision
  readonly capability?: Sandbox.Capability
  readonly enforcement?: Sandbox.Enforcement
  /** The capability this prompt may grant to the session, when the sandbox asked for elevation. */
  readonly elevation?: Sandbox.Capability
}

/** A pending approval is answered, or fails closed, within this window. */
const approvalTimeout = "15 minutes"

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const location = yield* Location.Service
    const agents = yield* Agent.Service
    const sessions = yield* SessionStore.Service
    const saved = yield* PermissionSaved.Service
    const approvals = yield* ProjectApproval.Service
    const projectsV2 = yield* ProjectV2.Service
    const hooks = yield* PluginHooks.Service
    const audit = yield* PermissionAudit.Service
    const sandbox = yield* Sandbox.Service
    const scope = yield* Scope.Scope
    const pending = new Map<ID, Pending>()
    let closed = false

    // One line per lifecycle step, carrying identity and categories only: commands, paths and
    // arguments stay out of the log, so the audit trail cannot leak what the user approved.
    const record = (event: string, item: Pending, extra: Record<string, unknown> = {}) =>
      Effect.logInfo(event, {
        requestID: item.request.id,
        sessionID: item.request.sessionID,
        projectID: item.projectID,
        action: item.request.action,
        categories: item.categories,
        ...extra,
      })

    // A prompt that has been answered, denied, or cancelled has nothing left to expire, so its timer
    // stops instead of keeping a fiber for the rest of the timeout window. Expiry itself runs inside
    // that fiber and simply ends when it does.
    const settle = (item: Pending) =>
      item.timer === undefined ? Effect.void : Fiber.interrupt(item.timer).pipe(Effect.asVoid)

    const close = Effect.gen(function* () {
      closed = true
      yield* Effect.forEach(Array.from(pending.values()), (item) =>
        Effect.gen(function* () {
          pending.delete(item.request.id)
          item.state = "cancelled"
          yield* settle(item)
          yield* record("permission approval cancelled by shutdown", item)
      yield* audit.resolve({
        projectID: item.projectID,
        requestID: item.request.id,
        decision: "cancelled",
        reason: "approval_cancelled",
        ...(item.revision === undefined ? {} : { policyRevision: item.revision }),
      })
          yield* bus.publish(Permission.Event.Replied, {
            sessionID: item.request.sessionID,
            requestID: item.request.id,
            reply: "reject",
          })
          yield* Deferred.fail(item.deferred, new DeclinedError())
        }),
      )
      pending.clear()
    }).pipe(Effect.uninterruptible)
    yield* Effect.addFinalizer(() => close)

    // `PermissionSaved` hands back the same snapshot until something is stored or removed, so the
    // projection into rules is memoized by that snapshot's identity instead of being rebuilt on
    // every evaluation. A write produces a new snapshot, which is what invalidates this.
    const projections = new WeakMap<ReadonlyArray<PermissionSaved.Info>, Permission.Ruleset>()

    const savedRules = Effect.fnUntraced(function* () {
      const stored = yield* saved.list({ projectID: location.project.id })
      const projected = projections.get(stored)
      if (projected) return projected
      const rules = stored.filter((item) => !spansGrantRoot(item, String(location.project.directory))).map(
        (item): Permission.Rule => ({
          action: item.action,
          resource: item.resource,
          effect: "allow",
        }),
      )
      projections.set(stored, rules)
      return rules
    })

    const configured = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, agentID?: Agent.ID) {
      const session = yield* sessions.get(sessionID)
      if (!session) return yield* new SessionErrors.NotFoundError({ sessionID })
      const agent = yield* agents.resolve(agentID ?? session.agent)
      return merge(agent?.permissions ?? missingAgentPermissions, session.permissions ?? [])
    })

    function denied(input: Pick<Request, "action" | "resources">, rules: Permission.Ruleset) {
      return input.resources.some((resource) => evaluate(input.action, resource, rules).effect === "deny")
    }

    function relevant(input: AssertInput, rules: Permission.Ruleset) {
      return rules.filter((rule) => Wildcard.match(input.action, rule.action))
    }

    /**
     * A sandbox that wants a prompt can only tighten an answer. An approval, a saved rule, or a
     * project allow would otherwise run exactly the operation the sandbox is asking about, which is
     * how "always" and "allow critical actions" would quietly become a bypass.
     */
    const withSandbox = (value: Evaluation, decision: Sandbox.Decision): Evaluation => {
      if (decision.effect !== "ask") return value
      const tighten = value.effect === "allow"
      return {
        ...value,
        effect: tighten ? "ask" : value.effect,
        message: tighten ? decision.message : value.message,
        reason: tighten ? "approval_requested" : value.reason,
        capability: decision.capability,
        enforcement: decision.enforcement,
        elevation: decision.elevation ? decision.capability : value.elevation,
      }
    }

    const evaluateInput: (
      input: AssertInput,
    ) => Effect.Effect<Evaluation, SessionErrors.NotFoundError> = Effect.fnUntraced(function* (input: AssertInput) {
      const rules = yield* configured(input.sessionID, input.agent)
      // The sandbox floor is decided before any rule, saved answer, or project mode. A denial here is
      // not an approval question: the policy refuses the capability itself, so no earlier answer can
      // stand in for it.
      const floor = yield* sandbox.evaluate({
        projectID: yield* policyScope(input.sessionID),
        sessionID: input.sessionID,
        agent: input.agent,
        action: input.action,
        resources: input.resources,
        metadata: input.metadata,
        resourceFree: input.scope === "resource-free",
      })
      if (floor.effect === "deny")
        return {
          effect: "deny" as const,
          message: floor.message,
          rules,
          critical: undefined,
          reason: floor.reason,
          sandbox: floor,
          capability: floor.capability,
          enforcement: floor.enforcement,
        }
      if (denied(input, rules))
        return { effect: "deny" as const, rules, critical: undefined, reason: "explicit_deny" as const }
      const savedRuleset = yield* savedRules()
      const all = [...rules, ...savedRuleset]
      const effects = input.resources.map((resource) => evaluate(input.action, resource, all).effect)
      const base: Permission.Effect = effects.includes("ask") ? "ask" : "allow"
      // A previous "always" answer is a deliberate approval for these exact resources, so asking mode
      // still honors it; without this every later identical command would prompt again.
      const approved = input.resources.every(
        (resource) => evaluate(input.action, resource, savedRuleset).effect === "allow",
      )
      const event = yield* hooks.trigger("permission", "evaluate", {
        sessionID: input.sessionID,
        agent: input.agent,
        action: input.action,
        resources: input.resources,
        metadata: input.metadata,
        source: input.source,
        effect: base,
      })
      // A plugin may deny or require a prompt, but it can never widen what the project policy allows.
      if (event.effect === "deny")
        return {
          effect: "deny" as const,
          message: event.message,
          rules: all,
          critical: undefined,
          reason: "explicit_deny" as const,
        }
      const critical = CriticalAction.classify({ ...input, directory: location.directory })
      if (!critical)
        return withSandbox({ effect: event.effect, message: event.message, rules: all, critical }, floor)
      const settings = yield* approvals.get(yield* policyScope(input.sessionID))
      const policy = CriticalAction.resolve(critical, settings)
      if (policy === "allow" || policy === "deny")
        yield* bus.publish(Permission.Event.Decided, {
          sessionID: input.sessionID,
          action: input.action,
          categories: [...critical.categories],
          effect: policy,
          mode: settings.mode,
        })
      if (policy === "ask")
        return withSandbox(
          {
            effect: approved ? ("allow" as const) : ("ask" as const),
            message: event.message,
            rules: all,
            critical,
            mode: settings.mode,
            revision: settings.revision,
            reason: approved ? ("saved_approval" as const) : ("approval_requested" as const),
          },
          floor,
        )
      if (policy === "deny")
        return {
          effect: "deny" as const,
          message: `Denied by this project's permission settings (${critical.categories.join(", ")}).`,
          rules: all,
          critical,
          mode: settings.mode,
          revision: settings.revision,
          reason: "policy_denied" as const,
        }
      // A plugin that raised the base answer still gets its prompt: a project allow only skips the
      // confirmation the ordinary rules would have asked for.
      return withSandbox(
        {
          effect: event.effect === base ? ("allow" as const) : event.effect,
          message: event.message,
          rules: all,
          critical,
          mode: settings.mode,
          revision: settings.revision,
          reason: "policy_allowed" as const,
        },
        floor,
      )
    })

    function request(input: AssertInput, message?: string, critical?: CriticalAction.Classification): Request {
      // The categories let a client show what the prompt protects, and a client-side auto-approver
      // must refuse to answer them: only the user may approve a critical action. Risk travels beside
      // them because the backend derives it from the same inputs; a client never decides it.
      const metadata = {
        ...input.metadata,
        ...(critical ? { critical: [...critical.categories] } : {}),
        risk: RiskAssessment.assess({ ...input, directory: location.directory }).level,
      }
      return {
        id: input.id ?? ID.create(),
        sessionID: input.sessionID,
        action: input.action,
        resources: input.resources,
        save: input.save,
        // Tools copy optional inputs straight into metadata; undefined values are not JSON and would
        // fail the HttpApi response encoder when clients list pending requests.
        metadata:
          metadata && Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== undefined)),
        source: input.source,
        message,
      }
    }

    /**
     * The project a session's approval policy is stored under. A project with source folders keeps the
     * directory project identity sessions in it already resolve to, so existing policies and audit rows
     * stay where they are. A project without folders has no directory project of its own — two of them
     * can even run in the same directory — so its own ID is the only identity that keeps them apart.
     */
    const policyScope = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const session = yield* sessions.get(sessionID)
      if (session?.projectV2ID === undefined) return location.project.id
      const project = yield* projectsV2.get(session.projectV2ID).pipe(Effect.orElseSucceed(() => undefined))
      if (project === undefined || project.roots.length > 0) return location.project.id
      return Project.ID.make(session.projectV2ID)
    })

    const operationFingerprint = (input: AssertInput) =>
      fingerprint({
        action: input.action,
        resources: input.resources,
        metadata: input.metadata,
        sessionID: input.sessionID,
        projectID: location.project.id,
      })

    // A prompt that nobody answers would block its conversation forever, so it fails closed: the
    // user sees the request disappear and the tool reports a decline.
    const expire = Effect.fnUntraced(function* (id: ID) {
      const item = pending.get(id)
      if (!item) return
      pending.delete(id)
      item.state = "expired"
      yield* record("permission approval expired", item, { timeout: approvalTimeout })
      yield* audit.resolve({
        projectID: item.projectID,
        requestID: item.request.id,
        decision: "expired",
        reason: "approval_expired",
        ...(item.revision === undefined ? {} : { policyRevision: item.revision }),
      })
      yield* bus.publish(Permission.Event.Replied, {
        sessionID: item.request.sessionID,
        requestID: item.request.id,
        reply: "reject",
      })
      yield* Deferred.fail(item.deferred, new DeclinedError())
    })

    /**
     * Ends a prompt whose execution went away - a cancelled turn, an interrupted step, a tool call
     * that closed before it ran - the same way shutdown ends one. The request leaves the pending list
     * and the answering side is told it was rejected, so a client removes the card it is showing;
     * dropping it silently would leave that card visible and the conversation blocked, because a
     * pending prompt is what holds the conversation.
     *
     * Only a request nobody answered is ended: a reply claims the request before resolving it, so this
     * is a no-op whenever an answer already won the race.
     */
    const abandon = (item: Pending) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          if (!pending.delete(item.request.id)) return
          item.state = "cancelled"
          yield* settle(item)
          yield* record("permission approval cancelled", item)
          yield* audit.resolve({
            projectID: item.projectID,
            requestID: item.request.id,
            decision: "cancelled",
            reason: "approval_cancelled",
            ...(item.revision === undefined ? {} : { policyRevision: item.revision }),
          })
          yield* bus.publish(Permission.Event.Replied, {
            sessionID: item.request.sessionID,
            requestID: item.request.id,
            reply: "reject",
          })
          yield* Deferred.fail(item.deferred, new DeclinedError())
        }),
      )

    const create = (input: AssertInput, request: Request, evaluation: Evaluation) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const deferred = yield* Deferred.make<void, DeclinedError | CorrectedError>()
          const projectID = yield* policyScope(request.sessionID)
          // The approval is bound to this exact operation in this exact scope, not to the tool name
          // or the prompt that happens to render it.
          const item: Pending = {
            request,
            agent: input.agent,
            deferred,
            projectID,
            locationProjectID: location.project.id,
            fingerprint: operationFingerprint(input),
            categories: evaluation.critical ? [...evaluation.critical.categories] : [],
            revision: evaluation.revision,
            elevation: evaluation.elevation,
            critical: evaluation.critical !== undefined,
            createdAt: Date.now(),
            state: "pending",
          }
          if (closed) {
            yield* Deferred.fail(deferred, new DeclinedError())
            return item
          }
          if (pending.has(request.id))
            return yield* Effect.die(new Error(`Duplicate pending permission ID: ${request.id}`))
          pending.set(request.id, item)
          yield* record("permission approval requested", item, { timeout: approvalTimeout })
          yield* audit.record({
            projectID: item.projectID,
            sessionID: request.sessionID,
            requestID: request.id,
            ...(request.source === undefined ? {} : { toolCallID: request.source.id }),
            action: request.action,
            ...(evaluation.critical === undefined
              ? {}
              : { category: Permission.mostSevere(evaluation.critical.categories) }),
            ...(evaluation.mode === undefined ? {} : { mode: evaluation.mode }),
            ...(evaluation.revision === undefined ? {} : { policyRevision: evaluation.revision }),
            ...(evaluation.capability === undefined ? {} : { capability: evaluation.capability }),
            ...(evaluation.enforcement === undefined ? {} : { enforcement: evaluation.enforcement }),
            ...(evaluation.sandbox?.revision === undefined ? {} : { sandboxRevision: evaluation.sandbox.revision }),
            decision: "approval_required",
            execution: "not_started",
            reason: "approval_requested",
          })
          yield* bus
            .publish(Permission.Event.Asked, request)
            .pipe(Effect.onError(() => Effect.sync(() => pending.delete(request.id))))
          item.timer = yield* Effect.sleep(approvalTimeout).pipe(
            Effect.andThen(expire(request.id)),
            Effect.forkIn(scope),
          )
          return item
        }),
      )

    const ask = Effect.fn("Permission.ask")(function* (input: AssertInput) {
      if (closed) return { id: input.id ?? ID.create(), effect: "deny" as const }
      const result = yield* evaluateInput(input)
      const value = request(input, result.message, result.critical)
      if (result.effect === "ask") yield* create(input, value, result)
      return { id: value.id, effect: result.effect }
    })

    const assert = Effect.fn("Permission.assert")((input: AssertInput) =>
      Effect.gen(function* () {
        yield* Effect.annotateCurrentSpan({
          "session.id": input.sessionID,
          "permission.request.id": input.id,
          "permission.action": input.action,
        })
        if (closed) return yield* Effect.die(new DeclinedError())
        const result = yield* evaluateInput(input)
        const projectID = yield* policyScope(input.sessionID)
        const toolCallID = input.source?.id
        const recordDecision = (evaluation: Evaluation, decision: PermissionAudit.Decision, execution?: "running" | "unknown") =>
          audit.record({
            projectID,
            sessionID: input.sessionID,
            ...(toolCallID === undefined ? {} : { toolCallID }),
            action: input.action,
            ...(evaluation.critical === undefined
              ? {}
              : { category: Permission.mostSevere(evaluation.critical.categories) }),
            ...(evaluation.mode === undefined ? {} : { mode: evaluation.mode }),
            ...(evaluation.revision === undefined ? {} : { policyRevision: evaluation.revision }),
            ...(evaluation.capability === undefined ? {} : { capability: evaluation.capability }),
            ...(evaluation.enforcement === undefined ? {} : { enforcement: evaluation.enforcement }),
            ...(evaluation.sandbox?.revision === undefined ? {} : { sandboxRevision: evaluation.sandbox.revision }),
            decision,
            execution: execution ?? "not_started",
            // Every refusal names its rule; the fallback exists because an allow need not name one.
            reason: evaluation.reason ?? "explicit_deny",
          })
        return yield* Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            if (result.effect === "deny") {
              yield* recordDecision(result, "blocked")
              return yield* new BlockedError({
                rules: relevant(input, result.rules),
                permission: input.action,
                resources: input.resources,
                reason: result.message,
              })
            }
            if (result.effect === "allow") {
              // An ordinary tool call is not a permission decision; only a classified action that a
              // project answer let through is worth recording.
              if (result.critical) yield* recordDecision(result, "allowed", toolCallID ? "running" : "unknown")
              return
            }
            const item = yield* create(input, request(input, result.message, result.critical), result)
            yield* restore(Deferred.await(item.deferred)).pipe(
              // Deliberate defect tunnel: leaves wrap execution in blanket `mapError`, which
              // must not convert a user's decline into model-facing tool output. The decline
              // resurfaces as a typed failure at SessionModelRequest.executeTool. A decline
              // WITH feedback (CorrectedError) intentionally stays typed so the leaf can turn
              // it into ToolFailure and the model continues.
              Effect.catchTag("Permission.DeclinedError", (error) => Effect.die(error)),
              Effect.ensuring(abandon(item)),
            )
            // The answer covered one operation. Between the prompt and here the project policy may
            // have changed, so the effective answer is re-resolved and the operation re-fingerprinted
            // before the tool body runs.
            const revalidated = yield* evaluateInput(input)
            if (operationFingerprint(input) !== item.fingerprint) {
              yield* audit.resolve({
                projectID: item.projectID,
                requestID: item.request.id,
                decision: "blocked",
                reason: "changed_after_approval",
                ...(revalidated.revision === undefined ? {} : { policyRevision: revalidated.revision }),
              })
              return yield* new BlockedError({
                rules: relevant(input, revalidated.rules),
                permission: input.action,
                resources: input.resources,
                reason: "The approved operation changed before it ran, so it needs a new approval.",
              })
            }
            if (revalidated.effect === "deny") {
              yield* audit.resolve({
                projectID: item.projectID,
                requestID: item.request.id,
                decision: "blocked",
                reason: "policy_changed",
                ...(revalidated.revision === undefined ? {} : { policyRevision: revalidated.revision }),
              })
              return yield* new BlockedError({
                rules: relevant(input, revalidated.rules),
                permission: input.action,
                resources: input.resources,
                reason: revalidated.message ?? "This project's permission settings no longer allow it.",
              })
            }
            item.state = "consumed"
            yield* record("permission approval consumed", item)
            yield* audit.resolve({
              projectID: item.projectID,
              requestID: item.request.id,
              ...(toolCallID === undefined ? {} : { toolCallID }),
              decision: "allowed",
              execution: toolCallID ? "running" : "unknown",
              reason: "user_approved",
              ...(revalidated.revision === undefined ? {} : { policyRevision: revalidated.revision }),
            })
          }),
        )
      }),
    )

    const reply = Effect.fn("Permission.reply")((input: ReplyInput) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const existing = pending.get(input.requestID)
          if (!existing) {
            // A second answer finds nothing to answer, so a duplicate reply cannot execute twice.
            yield* Effect.logDebug("permission reply rejected", { requestID: input.requestID, reason: "not pending" })
            return yield* new NotFoundError({ requestID: input.requestID })
          }
          // An approval answers the session and project it was asked in, and only those.
          if (input.sessionID && input.sessionID !== existing.request.sessionID) {
            yield* Effect.logWarning("permission reply rejected", {
              requestID: input.requestID,
              reason: "another session",
            })
            return yield* new NotFoundError({ requestID: input.requestID })
          }
          if (existing.locationProjectID !== location.project.id) {
            yield* Effect.logWarning("permission reply rejected", {
              requestID: input.requestID,
              reason: "another project",
            })
            return yield* new NotFoundError({ requestID: input.requestID })
          }
          // Claim the request before publishing or awaiting anything: any later reply misses it.
          pending.delete(existing.request.id)

          if (input.reply === "reject") {
            existing.state = "denied"
            yield* settle(existing)
            yield* record("permission approval denied", existing, { feedback: input.message !== undefined })
            yield* audit.resolve({
              projectID: existing.projectID,
              requestID: existing.request.id,
              decision: "denied",
              reason: input.message ? "user_denied_with_feedback" : "user_denied",
              ...(existing.revision === undefined ? {} : { policyRevision: existing.revision }),
            })
            yield* bus.publish(Permission.Event.Replied, {
              sessionID: existing.request.sessionID,
              requestID: existing.request.id,
              reply: input.reply,
            })
            yield* Deferred.fail(
              existing.deferred,
              input.message ? new CorrectedError({ feedback: input.message }) : new DeclinedError(),
            )
            for (const [id, item] of pending) {
              if (item.request.sessionID !== existing.request.sessionID) continue
              pending.delete(id)
              item.state = "denied"
              yield* settle(item)
              yield* record("permission approval denied", item, { feedback: input.message !== undefined })
              yield* audit.resolve({
                projectID: item.projectID,
                requestID: item.request.id,
                decision: "denied",
                reason: input.message ? "user_denied_with_feedback" : "user_denied",
                ...(item.revision === undefined ? {} : { policyRevision: item.revision }),
              })
              yield* bus.publish(Permission.Event.Replied, {
                sessionID: item.request.sessionID,
                requestID: item.request.id,
                reply: "reject",
              })
              // Feedback applies to the whole batch, so parallel asks don't end the step.
              yield* Deferred.fail(
                item.deferred,
                input.message ? new CorrectedError({ feedback: input.message }) : new DeclinedError(),
              )
            }
            return
          }

          existing.state = "approved"
          yield* settle(existing)
          yield* record("permission approval granted", existing, { reply: input.reply })
          // The decision is recorded here; the execution stays not started until the tool call that
          // consumes this approval begins, so an approval is never reported as a success.
          yield* audit.resolve({
            projectID: existing.projectID,
            requestID: existing.request.id,
            decision: "allowed",
            reason: "user_approved",
            ...(existing.revision === undefined ? {} : { policyRevision: existing.revision }),
          })
          // A high or critical operation is answered for this request alone. Storing it would turn one
          // decision into a standing rule covering operations the user never saw, which is exactly the
          // escalation the risk level exists to prevent.
          const risk = RiskAssessment.ofRequest(existing.request)
          const permanent = RiskAssessment.permitsPermanent(risk)
          if (input.reply === "always" && existing.request.save?.length) {
            if (permanent)
              yield* saved.add({
                projectID: location.project.id,
                action: existing.request.action,
                resources: existing.request.save,
              })
            else
              yield* Effect.logWarning("permanent approval refused for a high-risk operation", {
                requestID: existing.request.id,
                projectID: existing.projectID,
                action: existing.request.action,
                risk,
              })
          }
          // An elevation is granted only by the user answering this prompt, only for the session that
          // asked, and only until it expires. A saved rule never stands in for it.
          if (input.reply === "always" && existing.elevation !== undefined)
            yield* sandbox.grant({
              projectID: existing.projectID,
              sessionID: existing.request.sessionID,
              capability: existing.elevation,
            })
          yield* bus.publish(Permission.Event.Replied, {
            sessionID: existing.request.sessionID,
            requestID: existing.request.id,
            reply: input.reply,
          })
          yield* Deferred.succeed(existing.deferred, undefined)
          // Without a stored rule there is nothing that also covers the other pending requests, and a
          // refused rule must not be replaced by approving the batch by hand.
          if (input.reply !== "always" || !existing.request.save?.length || !permanent) return

          for (const [id, item] of pending) {
            if (item.request.sessionID !== existing.request.sessionID) continue
            // A critical action is only ever answered by the user answering that action: a saved
            // rule may cover ordinary prompts, and a project policy may already allow one, but
            // neither may stand in for the confirmation this prompt is asking for.
            if (item.critical) continue
            const result = yield* evaluateInput({ ...item.request, agent: item.agent }).pipe(
              Effect.catchTag("Session.NotFoundError", () => Effect.undefined),
            )
            if (result?.effect !== "allow") continue
            pending.delete(id)
            item.state = "approved"
            yield* settle(item)
            yield* record("permission approval granted", item, { reply: "always", saved: true })
            yield* bus.publish(Permission.Event.Replied, {
              sessionID: item.request.sessionID,
              requestID: item.request.id,
              reply: "always",
            })
            yield* Deferred.succeed(item.deferred, undefined)
          }
        }),
      ),
    )

    const list = Effect.fn("Permission.list")(function* () {
      return Array.from(pending.values(), (item) => item.request)
    })

    const get = Effect.fn("Permission.get")(function* (id: ID) {
      return pending.get(id)?.request
    })

    const forSession = Effect.fn("Permission.forSession")(function* (sessionID: SessionSchema.ID) {
      return Array.from(pending.values(), (item) => item.request).filter((request) => request.sessionID === sessionID)
    })

    return Service.of({ ask, assert, reply, get, forSession, list, close })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    Bus.node,
    Location.node,
    Agent.node,
    SessionStore.node,
    ProjectV2.node,
    PermissionSaved.node,
    ProjectApproval.node,
    PluginHooks.node,
    PermissionAudit.node,
    Sandbox.node,
  ],
})
