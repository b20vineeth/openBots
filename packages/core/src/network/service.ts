export * as Network from "./service.js"

import { Context, Effect, Layer } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Agent } from "@openbots/schema/agent"
import { Project } from "@openbots/schema/project"
import { Session } from "@openbots/schema/session"
import { Sandbox } from "../sandbox.js"
import { NetworkPolicy } from "./policy.js"
import { NetworkTransport } from "./transport.js"

export { Blocked } from "./transport.js"
export type { Response } from "./transport.js"

export interface RequestInput {
  readonly projectID: Project.ID
  readonly sessionID: Session.ID
  readonly agent?: Agent.ID
  readonly url: string
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: Uint8Array
  readonly maxBytes?: number
  readonly timeoutMs?: number
  readonly maxRedirects?: number
  readonly settings?: NetworkPolicy.Settings
}

export interface Interface {
  /** Fetches a destination through the validated transport, after sandbox and network policy. */
  readonly request: (input: RequestInput) => Effect.Effect<NetworkTransport.Response, NetworkTransport.Blocked>
  /** The project's stored network policy, or the default public-internet policy. */
  readonly policy: (projectID: Project.ID) => Effect.Effect<NetworkPolicy.Settings>
  readonly setPolicy: (projectID: Project.ID, settings: Omit<NetworkPolicy.Settings, "revision">) => Effect.Effect<NetworkPolicy.Settings>
  readonly resetPolicy: (projectID: Project.ID) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Network") {}

export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024
export const DEFAULT_TIMEOUT_MS = 30_000

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const sandbox = yield* Sandbox.Service
    // Project policy lives in this process only for now; it is not yet backed by a row, so a
    // restart returns a project to the default public policy rather than to a stale grant.
    const policies = new Map<Project.ID, NetworkPolicy.Settings>()
    const settingsFor = (projectID: Project.ID) => policies.get(projectID) ?? NetworkPolicy.DEFAULT

    const request = Effect.fn("Network.request")(function* (input: RequestInput) {
      const url = yield* Effect.try({
        try: () => new URL(input.url),
        catch: () => new NetworkTransport.Blocked("invalid_url", input.url, "destination is not a valid URL"),
      })
      const settings = input.settings ?? settingsFor(input.projectID)
      // The sandbox decides whether this class of destination is reachable at all; the network
      // policy decides which concrete host and address. Neither can widen the other.
      const capability = yield* Effect.sync(() => NetworkPolicy.checkDestination({ url, settings }))
      if (capability?.effect === "deny")
        return yield* Effect.fail(new NetworkTransport.Blocked(capability.reason, url.hostname, capability.message))
      const privateDestination = capability?.private === true
      const sandboxDecision = yield* sandbox.evaluate({
        projectID: input.projectID,
        sessionID: input.sessionID,
        agent: input.agent,
        action: privateDestination ? "network_private" : "webfetch",
        resources: [url.href],
      })
      if (sandboxDecision.effect !== "allow") {
        yield* audit(input, url, "deny", "sandbox_denied", settings)
        return yield* Effect.fail(
          new NetworkTransport.Blocked("sandbox_denied", url.hostname, sandboxDecision.message ?? "sandbox policy denied the destination"),
        )
      }
      const response = yield* Effect.tryPromise({
        try: () =>
          NetworkTransport.request({
            url,
            method: input.method,
            headers: input.headers,
            body: input.body,
            settings,
            maxBytes: input.maxBytes ?? DEFAULT_MAX_BYTES,
            timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            maxRedirects: input.maxRedirects,
          }),
        catch: (cause) =>
          cause instanceof NetworkTransport.Blocked
            ? cause
            : new NetworkTransport.Blocked("unresolvable", url.hostname, cause instanceof Error ? cause.message : "request failed"),
      })
      yield* audit(input, url, "allow", privateDestination ? "private_destination_approved" : "public_destination", settings)
      return response
    })

    return Service.of({
      request,
      policy: (projectID) => Effect.sync(() => settingsFor(projectID)),
      setPolicy: (projectID, settings) =>
        Effect.sync(() => {
          const next = { ...settings, revision: settingsFor(projectID).revision + 1 }
          policies.set(projectID, next)
          return next
        }),
      resetPolicy: (projectID) => Effect.sync(() => void policies.delete(projectID)),
    })
  }),
)

/**
 * Records one decision. Only the destination authority and the decision are kept: headers, query
 * values, and bodies can carry credentials, so they never reach the log.
 */
const audit = (
  input: RequestInput,
  url: URL,
  decision: "allow" | "deny",
  reason: NetworkPolicy.ReasonCode,
  settings: NetworkPolicy.Settings,
) =>
  Effect.logInfo("network.request", {
    projectID: input.projectID,
    sessionID: input.sessionID,
    agent: input.agent,
    host: url.hostname,
    port: url.port || (url.protocol === "https:" ? "443" : "80"),
    decision,
    reason,
    policyRevision: settings.revision,
  })

export const node = makeGlobalNode({ service: Service, layer, deps: [Sandbox.node] })
