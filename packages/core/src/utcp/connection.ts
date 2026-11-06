export * as UtcpConnection from "./connection.js"

import { ToolFailure } from "@openbots/ai"
import { Utcp } from "@openbots/schema/utcp"
import type { Info, ValueSchema } from "@openbots/schema/tool"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Cause, Context, Effect, Exit, Layer, Scope } from "effect"
import { Credential } from "../credential.js"
import { OpenApiSource } from "../openapi/source.js"
import { Permission } from "../permission.js"
import { SessionStore } from "../session/store.js"
import { Tool } from "../tool.js"
import { UtcpManual } from "./manual.js"
import { UtcpRuntime } from "./runtime.js"

export type Options = {
  readonly allowLoopback?: boolean
  readonly maxBytes?: number
  readonly timeoutMs?: number
}

/** One registered tool, with the identity the capability catalog attributes it to. */
export type Registered = {
  readonly connection: Utcp.ID
  readonly name: string
  readonly tool: Utcp.Tool
  readonly projectID?: string
}

export type ConnectionState = {
  readonly id: Utcp.ID
  readonly name: string
  readonly state: Utcp.State
  readonly revision?: string
  readonly projectID?: string
  readonly protocol?: string
}

export interface Interface {
  /** Registers or replaces a provider, registering the tools its manual declares. */
  readonly register: (config: Utcp.Config, options?: Options) => Effect.Effect<Utcp.Info, never, Scope.Scope>
  /** Reloads a provider's manual from its configured source. */
  readonly refresh: (id: Utcp.ID) => Effect.Effect<Utcp.Info | undefined, never, Scope.Scope>
  /** Enables or disables a provider; a disabled provider keeps its tools out of the registry. */
  readonly enable: (id: Utcp.ID, enabled: boolean) => Effect.Effect<Utcp.Info | undefined, never, Scope.Scope>
  /** Removes a provider and every tool it registered. */
  readonly remove: (id: Utcp.ID) => Effect.Effect<void, never, Scope.Scope>
  readonly get: (id: Utcp.ID) => Effect.Effect<Utcp.Info | undefined>
  readonly list: () => Effect.Effect<ReadonlyArray<Utcp.Info>>
  readonly tools: () => Effect.Effect<ReadonlyArray<Registered>>
  readonly connections: () => Effect.Effect<ReadonlyArray<ConnectionState>>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/UtcpConnection") {}

type Entry = {
  readonly config: Utcp.Config
  readonly info: Utcp.Info
  readonly registered: ReadonlyArray<Registered>
  readonly policy: Options
}

type Dependencies = {
  readonly credentials: Credential.Interface
  readonly permission: Permission.Interface
  readonly sessions: SessionStore.Interface
}

type Built = {
  readonly status: Utcp.Status
  readonly tools: ReadonlyArray<Utcp.Tool>
  readonly skipped: ReadonlyArray<Utcp.Skipped>
  readonly registered: ReadonlyArray<Registered>
  readonly infos: ReadonlyArray<Info>
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const tools = yield* Tool.Service
    const credentials = yield* Credential.Service
    const permission = yield* Permission.Service
    const sessions = yield* SessionStore.Service
    const entries = new Map<Utcp.ID, Entry>()

    const install = (remove: ReadonlyArray<string>, add: ReadonlyArray<Info>) =>
      remove.length === 0 && add.length === 0
        ? Effect.void
        : tools
            .transform((editor) => {
              for (const name of remove) editor.remove(name)
              for (const tool of add) editor.add(tool)
            })
            .pipe(Effect.orDie)

    const apply = Effect.fn("UtcpConnection.apply")(function* (config: Utcp.Config, policy: Options) {
      const previous = entries.get(config.id)
      const disabled: Utcp.Status = {
        state: "disabled",
        ...(previous?.info.status.revision === undefined ? {} : { revision: previous.info.status.revision }),
        ...(previous?.info.status.protocol === undefined ? {} : { protocol: previous.info.status.protocol }),
      }
      const built: Built = config.enabled
        ? yield* build(config, policy, { credentials, permission, sessions })
        : { status: disabled, tools: [], skipped: [], registered: [], infos: [] }
      // Replace exactly what the previous snapshot of this provider registered; nothing else moves.
      yield* install(
        (previous?.registered ?? []).map((registered) => registered.name),
        built.infos,
      )
      const info: Utcp.Info = { config, status: built.status, tools: built.tools, skipped: built.skipped }
      entries.set(config.id, { config, info, registered: built.registered, policy })
      return info
    })

    return Service.of({
      register: (config, options = {}) => apply(config, options),
      refresh: Effect.fn("UtcpConnection.refresh")(function* (id) {
        const entry = entries.get(id)
        if (entry === undefined) return undefined
        return yield* apply(entry.config, entry.policy)
      }),
      enable: Effect.fn("UtcpConnection.enable")(function* (id, enabled) {
        const entry = entries.get(id)
        if (entry === undefined) return undefined
        return yield* apply({ ...entry.config, enabled }, entry.policy)
      }),
      remove: Effect.fn("UtcpConnection.remove")(function* (id) {
        const entry = entries.get(id)
        if (entry === undefined) return
        entries.delete(id)
        yield* install(
          entry.registered.map((registered) => registered.name),
          [],
        )
      }),
      get: (id) => Effect.sync(() => entries.get(id)?.info),
      list: () => Effect.sync(() => Array.from(entries.values(), (entry) => entry.info)),
      tools: () =>
        Effect.sync(() => Array.from(entries.values()).flatMap((entry) => (entry.config.enabled ? entry.registered : []))),
      connections: () =>
        Effect.sync(() =>
          Array.from(entries.values(), (entry) => ({
            id: entry.config.id,
            name: entry.config.name,
            state: entry.info.status.state,
            ...(entry.info.status.revision === undefined ? {} : { revision: entry.info.status.revision }),
            ...(entry.info.status.protocol === undefined ? {} : { protocol: entry.info.status.protocol }),
            ...(entry.config.projectID === undefined ? {} : { projectID: entry.config.projectID }),
          })),
        ),
    })
  }),
)

const build = Effect.fn("UtcpConnection.build")(function* (config: Utcp.Config, policy: Options, dependencies: Dependencies) {
  const loaded = yield* OpenApiSource.fetchDocument(config.spec, policy).pipe(Effect.exit)
  if (Exit.isFailure(loaded)) return unavailable(loaded)
  const parsed = yield* Effect.sync(() =>
    UtcpManual.parse(loaded.value.document, { allowLoopback: policy.allowLoopback === true }),
  ).pipe(Effect.exit)
  if (Exit.isFailure(parsed)) return unavailable(parsed, loaded.value.revision)

  const namespace = namespaceOf(config)
  const used = new Set<string>()
  const tools: Array<Utcp.Tool> = []
  const registered: Array<Registered> = []
  const infos: Array<Info> = []
  for (const entry of parsed.value.tools) {
    const base = unique(entry.tool.name, used)
    const name = `${namespace}_${base}`
    const tool: Utcp.Tool = { ...entry.tool, namespace, name: base }
    tools.push(tool)
    registered.push({
      connection: config.id,
      name,
      tool,
      ...(config.projectID === undefined ? {} : { projectID: config.projectID }),
    })
    infos.push({
      name: base,
      options: { namespace, codemode: true },
      description: tool.description,
      input: entry.input as ValueSchema,
      // The registry rejects a declared result without a schema, so an undeclared output becomes the open schema.
      output: (entry.output ?? {}) as ValueSchema,
      execute: (input, context) =>
        invoke({ config, template: entry.template, tool, name, policy }, input, context, dependencies),
    })
  }
  const result: Built = {
    status: {
      state: tools.length === 0 ? "unavailable" : "ready",
      ...(tools.length === 0 ? { message: "The UTCP manual declares no tools this runtime can execute." } : {}),
      revision: loaded.value.revision,
      protocol: parsed.value.protocol,
      ...(parsed.value.manualVersion === undefined ? {} : { manualVersion: parsed.value.manualVersion }),
    },
    tools,
    skipped: parsed.value.skipped,
    registered,
    infos,
  }
  return result
})

function unavailable(exit: Exit.Exit<unknown, unknown>, revision?: string): Built {
  const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
  const reason =
    error instanceof OpenApiSource.LoadError
      ? error.reason
      : error instanceof Error && error.message !== ""
        ? error.message
        : "The UTCP manual could not be read."
  return {
    status: {
      state: "unavailable",
      message: sanitizeText(reason, 300),
      ...(revision === undefined ? {} : { revision }),
    },
    tools: [],
    skipped: [],
    registered: [],
    infos: [],
  }
}

const invoke = (
  plan: {
    readonly config: Utcp.Config
    readonly template: UtcpManual.Template
    readonly tool: Utcp.Tool
    readonly name: string
    readonly policy: Options
  },
  input: unknown,
  context: Parameters<NonNullable<Info["execute"]>>[1],
  dependencies: Dependencies,
) =>
  Effect.gen(function* () {
    const session = yield* dependencies.sessions.get(context.sessionID).pipe(Effect.orElseSucceed(() => undefined))
    // A project-scoped provider is invisible and unexecutable outside its project, whoever asks.
    if (plan.config.projectID !== undefined && session?.projectV2ID !== plan.config.projectID)
      return yield* new ToolFailure({ message: `\`${plan.config.name}\` is not available in this project.` })
    yield* dependencies.permission.assert({
      action: plan.name,
      resources: ["*"],
      save: ["*"],
      // The approval surface keys on these fields, so a person can tell a read from a destructive call.
      metadata: {
        source: "utcp",
        provider: plan.config.id,
        tool: plan.tool.id,
        transport: "http",
        method: plan.tool.method,
        risk: plan.tool.risk,
      },
      sessionID: context.sessionID,
      agent: context.agent,
      source: { type: "tool", messageID: context.messageID, id: context.id },
    })
    const secret = yield* resolveSecret(plan.config, dependencies.credentials)
    const auth = yield* UtcpRuntime.resolveAuth(plan.template.auth, secret, plan.config.name)
    const output = yield* UtcpRuntime.invoke({
      template: plan.template,
      auth,
      args: isRecord(input) ? input : {},
      policy: plan.policy,
      label: plan.name,
    })
    return { output: output === undefined ? null : output }
  }).pipe(
    Effect.mapError((error) =>
      error instanceof ToolFailure ? error : new ToolFailure({ message: failureMessage(error) }),
    ),
  )

function resolveSecret(config: Utcp.Config, credentials: Credential.Interface): Effect.Effect<UtcpRuntime.Secret | undefined> {
  return Effect.gen(function* () {
    if (config.auth === undefined) return undefined
    const stored = yield* credentials.get(config.auth.credentialID)
    if (stored === undefined) return undefined
    if (stored.value.type === "oauth") return { type: "token" as const, token: stored.value.access }
    if (stored.value.type === "key") return { type: "key" as const, key: stored.value.key }
    return yield* Effect.fail(
      new ToolFailure({ message: `Provider "${config.name}" uses an external credential this runtime cannot resolve.` }),
    )
  }).pipe(Effect.orElseSucceed(() => undefined))
}

function failureMessage(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : ""
  return sanitizeText(message === "" ? "The UTCP tool call failed." : message, 400)
}

const namespaceOf = (config: Utcp.Config) => sanitizeToken(config.namespace ?? config.id)

const sanitizeToken = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "utcp"

// Two manuals may declare tool names that sanitize to one identifier; suffix instead of overwriting.
function unique(base: string, used: Set<string>) {
  let candidate = base
  let index = 2
  while (used.has(candidate)) candidate = `${base}_${index++}`
  used.add(candidate)
  return candidate
}

function sanitizeText(value: string, limit: number) {
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return clean.length > limit ? `${clean.slice(0, limit - 3)}...` : clean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Credential.node, Permission.node, SessionStore.node, Tool.node],
})
