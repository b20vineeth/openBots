export * as OpenApiConnection from "./connection.js"

import { ToolFailure } from "@openbots/ai"
import { OpenAPI } from "@openbots/codemode"
import { OpenApi } from "@openbots/schema/openapi"
import type { Info, ValueSchema } from "@openbots/schema/tool"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Cause, Context, Effect, Exit, Layer, Scope } from "effect"
import { FetchHttpClient } from "effect/http"
import { Credential } from "../credential.js"
import { Permission } from "../permission.js"
import { SessionStore } from "../session/store.js"
import { Tool } from "../tool.js"
import { OpenApiSource } from "./source.js"

export type Options = {
  readonly allowLoopback?: boolean
  readonly maxBytes?: number
  readonly timeoutMs?: number
}

/** One operation as the runtime registered it, with the identity the capability catalog attributes it to. */
export type Registered = {
  readonly connection: OpenApi.ID
  readonly name: string
  readonly operation: OpenApi.Operation
  readonly projectID?: string
}

export type ConnectionState = {
  readonly id: OpenApi.ID
  readonly name: string
  readonly state: OpenApi.State
  readonly revision?: string
  readonly projectID?: string
}

export interface Interface {
  /** Registers or replaces a connection, registering its representable operations as tools. */
  readonly register: (config: OpenApi.Config, options?: Options) => Effect.Effect<OpenApi.Info, never, Scope.Scope>
  /** Reloads a connection's specification from its configured source. */
  readonly refresh: (id: OpenApi.ID) => Effect.Effect<OpenApi.Info | undefined, never, Scope.Scope>
  /** Enables or disables a connection; a disabled connection keeps its tools out of the registry. */
  readonly enable: (id: OpenApi.ID, enabled: boolean) => Effect.Effect<OpenApi.Info | undefined, never, Scope.Scope>
  /** Removes a connection and every tool it registered. */
  readonly remove: (id: OpenApi.ID) => Effect.Effect<void, never, Scope.Scope>
  readonly get: (id: OpenApi.ID) => Effect.Effect<OpenApi.Info | undefined>
  readonly list: () => Effect.Effect<ReadonlyArray<OpenApi.Info>>
  readonly tools: () => Effect.Effect<ReadonlyArray<Registered>>
  readonly connections: () => Effect.Effect<ReadonlyArray<ConnectionState>>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/OpenApiConnection") {}

type Entry = {
  readonly config: OpenApi.Config
  readonly info: OpenApi.Info
  readonly registered: ReadonlyArray<Registered>
  readonly policy: Options
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const tools = yield* Tool.Service
    const credentials = yield* Credential.Service
    const permission = yield* Permission.Service
    const sessions = yield* SessionStore.Service
    const entries = new Map<OpenApi.ID, Entry>()

    const install = (remove: ReadonlyArray<string>, add: ReadonlyArray<Info>) =>
      remove.length === 0 && add.length === 0
        ? Effect.void
        : tools
            .transform((editor) => {
              for (const name of remove) editor.remove(name)
              for (const tool of add) editor.add(tool)
            })
            .pipe(Effect.orDie)

    const apply = Effect.fn("OpenApiConnection.apply")(function* (config: OpenApi.Config, policy: Options) {
      const previous = entries.get(config.id)
      const disabled: OpenApi.Status = {
        state: "disabled",
        ...(previous?.info.status.revision === undefined ? {} : { revision: previous.info.status.revision }),
      }
      const built: Built = config.enabled
        ? yield* build(config, policy, { credentials, permission, sessions })
        : { status: disabled, operations: [], skipped: [], registered: [], tools: [] }
      // Replace exactly what the previous snapshot of this connection registered; nothing else moves.
      yield* install(
        (previous?.registered ?? []).map((registered) => registered.name),
        built.tools,
      )
      const info: OpenApi.Info = { config, status: built.status, operations: built.operations, skipped: built.skipped }
      entries.set(config.id, { config, info, registered: built.registered, policy })
      return info
    })

    return Service.of({
      register: (config, options = {}) => apply(config, options),
      refresh: Effect.fn("OpenApiConnection.refresh")(function* (id) {
        const entry = entries.get(id)
        if (entry === undefined) return undefined
        return yield* apply(entry.config, entry.policy)
      }),
      enable: Effect.fn("OpenApiConnection.enable")(function* (id, enabled) {
        const entry = entries.get(id)
        if (entry === undefined) return undefined
        return yield* apply({ ...entry.config, enabled }, entry.policy)
      }),
      remove: Effect.fn("OpenApiConnection.remove")(function* (id) {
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
        Effect.sync(() =>
          Array.from(entries.values()).flatMap((entry) => (entry.config.enabled ? entry.registered : [])),
        ),
      connections: () =>
        Effect.sync(() =>
          Array.from(entries.values(), (entry) => ({
            id: entry.config.id,
            name: entry.config.name,
            state: entry.info.status.state,
            ...(entry.info.status.revision === undefined ? {} : { revision: entry.info.status.revision }),
            ...(entry.config.projectID === undefined ? {} : { projectID: entry.config.projectID }),
          })),
        ),
    })
  }),
)

type Dependencies = {
  readonly credentials: Credential.Interface
  readonly permission: Permission.Interface
  readonly sessions: SessionStore.Interface
}

type Built = {
  readonly status: OpenApi.Status
  readonly operations: ReadonlyArray<OpenApi.Operation>
  readonly skipped: ReadonlyArray<OpenApi.Skipped>
  readonly registered: ReadonlyArray<Registered>
  readonly tools: ReadonlyArray<Info>
}

const build = Effect.fn("OpenApiConnection.build")(function* (config: OpenApi.Config, policy: Options, dependencies: Dependencies) {
  const loaded = yield* OpenApiSource.load(config.spec, policy).pipe(Effect.exit)
  if (Exit.isFailure(loaded)) return unavailable(loaded)
  const converted = yield* Effect.sync(() =>
    OpenAPI.fromSpec({
      spec: loaded.value.document,
      ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
      auth: { resolve: resolveAuth(config, dependencies.credentials) },
    }),
  ).pipe(Effect.exit)
  if (Exit.isFailure(converted)) return unavailable(converted, loaded.value.revision)

  const namespace = namespaceOf(config)
  const operations: Array<OpenApi.Operation> = []
  const registered: Array<Registered> = []
  const infos: Array<Info> = []
  for (const descriptor of converted.value.operations) {
    const operation = describeOperation(namespace, descriptor)
    const name = `${namespace}_${operation.name}`
    operations.push(operation)
    registered.push({
      connection: config.id,
      name,
      operation,
      ...(config.projectID === undefined ? {} : { projectID: config.projectID }),
    })
    infos.push({
      name: operation.name,
      options: { namespace, codemode: true },
      description: operation.description,
      input: descriptor.tool.input as ValueSchema,
      output: descriptor.tool.output as ValueSchema | undefined,
      execute: (input, context) => invoke({ config, descriptor, operation, name }, input, context, dependencies),
    })
  }
  const result: Built = {
    status: {
      state: operations.length === 0 ? "unavailable" : "ready",
      ...(operations.length === 0 ? { message: "The specification has no representable operations." } : {}),
      revision: loaded.value.revision,
    },
    operations,
    skipped: converted.value.skipped,
    registered,
    tools: infos,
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
        : "The specification could not be converted into tools."
  return {
    status: {
      state: "unavailable",
      message: sanitizeText(reason, 300),
      ...(revision === undefined ? {} : { revision }),
    },
    operations: [],
    skipped: [],
    registered: [],
    tools: [],
  }
}

const invoke = (
  plan: {
    readonly config: OpenApi.Config
    readonly descriptor: OpenAPI.OperationDescriptor
    readonly operation: OpenApi.Operation
    readonly name: string
  },
  input: unknown,
  context: Parameters<NonNullable<Info["execute"]>>[1],
  dependencies: Dependencies,
) =>
  Effect.gen(function* () {
    const session = yield* dependencies.sessions.get(context.sessionID).pipe(Effect.orElseSucceed(() => undefined))
    // A project-scoped connection is invisible and unexecutable outside its project, whoever asks.
    if (plan.config.projectID !== undefined && session?.projectV2ID !== plan.config.projectID)
      return yield* new ToolFailure({ message: `\`${plan.config.name}\` is not available in this project.` })
    yield* dependencies.permission.assert({
      action: plan.name,
      resources: ["*"],
      save: ["*"],
      // The approval surface keys on these fields, so a person can tell a read from a destructive call.
      metadata: {
        source: "openapi",
        connection: plan.config.id,
        operation: plan.operation.id,
        method: plan.operation.method,
        path: plan.operation.path,
        risk: plan.operation.risk,
      },
      sessionID: context.sessionID,
      agent: context.agent,
      source: { type: "tool", messageID: context.messageID, id: context.id },
    })
    const value = yield* plan.descriptor.tool.execute(input).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.mapError((error) => new ToolFailure({ message: failureMessage(error) })),
    )
    return { output: value === undefined ? null : value }
  }).pipe(Effect.mapError((error) => (error instanceof Error && error._tag === "Tool.Error" ? error : new ToolFailure({ message: failureMessage(error) }))))

function failureMessage(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : ""
  return sanitizeText(message === "" ? "The API request failed." : message, 400)
}

function resolveAuth(config: OpenApi.Config, credentials: Credential.Interface): OpenAPI.AuthResolver {
  return ({ name, definition }) =>
    Effect.gen(function* () {
      const reference = config.auth
      if (reference === undefined) return undefined
      if (reference.scheme !== undefined && reference.scheme !== name) return undefined
      const stored = yield* credentials.get(reference.credentialID)
      if (stored === undefined) return undefined
      return toCredential(stored.value, definition)
    }).pipe(Effect.orElseSucceed(() => undefined))
}

// Credential material stays in the credential store; this only maps it onto the adapter's carriers.
function toCredential(
  value: Credential.Info["value"],
  definition: OpenAPI.SecurityScheme,
): OpenAPI.Credential | undefined {
  if (value.type === "oauth") return { type: "bearer", token: value.access }
  if (value.type === "external") return undefined
  if (definition.type === "apiKey") return { type: "apiKey", value: value.key }
  if (definition.type === "http" && definition.scheme.toLowerCase() === "basic") {
    const separator = value.key.indexOf(":")
    if (separator <= 0) return undefined
    return { type: "basic", username: value.key.slice(0, separator), password: value.key.slice(separator + 1) }
  }
  // Bearer, oauth2 and openIdConnect all carry a token; anything else is unsupported and reported as missing.
  if (definition.type === "http" || definition.type === "oauth2" || definition.type === "openIdConnect")
    return { type: "bearer", token: value.key }
  return undefined
}

function describeOperation(namespace: string, descriptor: OpenAPI.OperationDescriptor): OpenApi.Operation {
  const operation = descriptor.operation
  const fallback = `${operation.method} ${operation.path}`
  return {
    id: operation.operationId ?? fallback,
    name: sanitizeToken(descriptor.name.split(".").at(-1) ?? fallback),
    namespace,
    method: operation.method,
    path: operation.path,
    description: describe(operation),
    risk: risk(operation),
    security: descriptor.security,
  }
}

function describe(operation: OpenAPI.Operation) {
  const text = [operation.summary, operation.description]
    .filter((part) => part !== undefined && part !== "")
    .join(" — ")
  const headline = `${operation.method} ${operation.path}`
  // Specification text is untrusted model input: control characters go, whitespace collapses, length is bounded.
  return sanitizeText(text === "" ? headline : `${headline} — ${text}`, 300)
}

function risk(operation: OpenAPI.Operation): OpenApi.Risk {
  if (operation.method === "DELETE") return "destructive"
  // The method alone is not the whole story: a POST named `deleteAccount` still destroys state.
  if (
    /(^|[^a-z])(delete|remove|destroy|purge|drop|revoke)([^a-z]|$)/i.test(
      `${operation.operationId ?? ""} ${operation.path}`,
    )
  )
    return "destructive"
  if (operation.method === "POST" || operation.method === "PUT" || operation.method === "PATCH") return "write"
  return "read"
}

const namespaceOf = (config: OpenApi.Config) => sanitizeToken(config.namespace ?? config.id)

// Registry names only carry identifier characters; the operation stays addressable through the catalog.
const sanitizeToken = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "operation"

function sanitizeText(value: string, limit: number) {
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return clean.length > limit ? `${clean.slice(0, limit - 3)}...` : clean
}

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Credential.node, Permission.node, SessionStore.node, Tool.node],
})
