export * as AgentManagement from "./agent-management.js"

import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { Agent } from "@openbots/schema/agent"
import { ConfigAgent } from "@openbots/schema/config/agent"
import { ModelRouting } from "@openbots/schema/model-routing"
import { Permission } from "@openbots/schema/permission"
import { Service as AgentService, ID, node as agentNode } from "./agent.js"
import { Config, type AgentFileScope } from "./config.js"

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const maxID = 64
const maxDescription = 4_000
const maxSystem = 200_000

/** Built-in plugins own these definitions, so an edit or delete would silently change product behavior. */
const builtin = new Set(["build", "general", "explore", "compaction", "title", "summary"])

const decodeInfo = Schema.decodeUnknownOption(ConfigAgent.Info, {
  errors: "all",
  onExcessProperty: "ignore",
})

export class Failure extends Schema.TaggedError<Failure>()("AgentManagement.Failure", {
  code: Schema.Literals(["INVALID", "CONFLICT", "FORBIDDEN", "NOT_FOUND"]),
  message: Schema.String,
  field: Schema.String.pipe(Schema.optional),
}) {}

/** The fields the management form owns. Provider requests and unknown keys stay as they were. */
export type Draft = {
  readonly description?: string
  readonly mode: "subagent" | "primary" | "all"
  readonly system?: string
  readonly hidden?: boolean
  readonly color?: string
  readonly steps?: number
  readonly routing?: ModelRouting.Policy
  readonly permissions?: Permission.Ruleset
}

export interface Interface {
  readonly list: () => Effect.Effect<Agent.Managed[], Failure>
  readonly get: (id: string) => Effect.Effect<Agent.Managed, Failure>
  readonly create: (input: {
    readonly id: string
    readonly scope: AgentFileScope
    readonly draft: Draft
  }) => Effect.Effect<Agent.Managed, Failure>
  readonly update: (input: {
    readonly id: string
    readonly draft: Draft
    readonly revision: string
  }) => Effect.Effect<Agent.Managed, Failure>
  readonly duplicate: (input: {
    readonly id: string
    readonly newID: string
    readonly scope: AgentFileScope
  }) => Effect.Effect<Agent.Managed, Failure>
  readonly setEnabled: (input: {
    readonly id: string
    readonly enabled: boolean
    readonly revision: string
  }) => Effect.Effect<Agent.Managed, Failure>
  readonly remove: (input: { readonly id: string; readonly revision: string }) => Effect.Effect<void, Failure>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/AgentManagement") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agent = yield* AgentService
    const config = yield* Config.Service

    const readDocument = (scope: AgentFileScope) => {
      const read = config.agents
      if (!read) return Effect.succeed(undefined)
      return read(scope).pipe(Effect.orElseSucceed(() => undefined))
    }

    const persist = (scope: AgentFileScope, id: string, info: ConfigAgent.Info | null, revision?: string) =>
      Effect.gen(function* () {
        const write = config.updateAgent
        if (!write)
          return yield* new Failure({ code: "FORBIDDEN", message: "Agent management is unavailable in this configuration." })
        yield* write({ scope, id, agent: info, revision }).pipe(
          Effect.mapError((error) =>
            error._tag === "Config.AgentEditError"
              ? new Failure({ code: error.code, message: error.message })
              : new Failure({ code: "INVALID", message: error instanceof Error ? error.message : String(error) }),
          ),
        )
        // Configuration reloading is debounced and plugins activate asynchronously, so the
        // registry observes a write only after a later rebuild. Poll instead of assuming a delay.
        yield* settle(id, info)
      })

    const settle = (id: string, info: ConfigAgent.Info | null) =>
      Effect.gen(function* () {
        for (let attempt = 0; attempt < 60; attempt++) {
          const row = (yield* agent.list()).find((item) => String(item.id) === id)
          const settled =
            info === null || info.disabled === true
              ? row === undefined
              : row !== undefined &&
                row.mode === info.mode &&
                (info.description === undefined || row.description === info.description) &&
                (info.steps === undefined || row.steps === info.steps) &&
                (info.system === undefined || row.system === info.system)
          if (settled) return
          yield* Effect.sleep("100 millis")
        }
        return yield* new Failure({
          code: "CONFLICT",
          message: `The configuration for ${id} was saved, but the agent registry did not refresh.`,
        })
      })

    const list = Effect.fn("AgentManagement.list")(function* () {
      const [agents, global, project] = yield* Effect.all([
        agent.list(),
        readDocument("global"),
        readDocument("project"),
      ])
      const documents = { global, project }
      const registered = new Set(agents.map((item) => String(item.id)))
      const rows = yield* Effect.forEach(
        agents.filter((item) => !item.hidden),
        (item) =>
          Effect.gen(function* () {
            const origin = (yield* agent.origin(item.id)) ?? { kind: "external" as const }
            const scope = origin.scope
            const entry = scope ? documents[scope]?.agents[String(item.id)] : undefined
            return managed(item, origin, entry, scope ? documents[scope]?.revision : undefined)
          }),
      )
      // A disabled agent is removed from the registry, so its saved definition is the only way to list it.
      const disabled = (["global", "project"] as const).flatMap((scope) => {
        const document = documents[scope]
        if (!document) return []
        return Object.entries(document.agents).flatMap(([id, entry]): Agent.Managed[] => {
          if (registered.has(id) || entry.disabled !== true) return []
          const archived = builtin.has(id)
          return [
            {
              id: ID.make(id),
              name: Agent.Name.make(id),
              ...(entry.description ? { description: entry.description } : {}),
              mode: entry.mode ?? "primary",
              hidden: entry.hidden ?? false,
              enabled: false,
              origin: { kind: archived ? "builtin" : "config", scope },
              editable: !archived,
              deletable: !archived,
              duplicateable: true,
              revision: document.revision,
              ...(entry.routing ? { routing: entry.routing } : {}),
              ...(entry.system ? { system: entry.system } : {}),
              ...(entry.steps ? { steps: entry.steps } : {}),
              ...(entry.color ? { color: entry.color } : {}),
              permissions: entry.permissions ?? [],
            },
          ]
        })
      })
      return [...rows, ...disabled].toSorted((a, b) => a.name.localeCompare(b.name))
    })

    const getOptional = (id: string) =>
      list().pipe(Effect.map((rows) => rows.find((row) => String(row.id) === id)))

    const get = (id: string) =>
      Effect.gen(function* () {
        const row = yield* getOptional(id)
        if (!row) return yield* new Failure({ code: "NOT_FOUND", message: `Agent not found: ${id}` })
        return row
      })

    const entryOf = (row: Agent.Managed) =>
      Effect.gen(function* () {
        const scope = row.origin.scope
        if (!scope) return undefined
        const document = yield* readDocument(scope)
        return document?.agents[String(row.id)]
      })

    const create = Effect.fn("AgentManagement.create")(function* (input: {
      readonly id: string
      readonly scope: AgentFileScope
      readonly draft: Draft
    }) {
      const id = yield* attemptSync(() => validateID(input.id))
      if (yield* getOptional(id))
        return yield* new Failure({
          code: "CONFLICT",
          message: `An agent named ${id} already exists.`,
          field: "id",
        })
      yield* persist(input.scope, id, yield* attemptSync(() => infoOf(input.draft)))
      return yield* get(id)
    })

    const update = Effect.fn("AgentManagement.update")(function* (input: {
      readonly id: string
      readonly draft: Draft
      readonly revision: string
    }) {
      const row = yield* get(input.id)
      if (!row.editable || !row.origin.scope)
        return yield* new Failure({
          code: "FORBIDDEN",
          message: `${row.name} is a built-in or external agent and cannot be edited.`,
        })
      const existing = yield* entryOf(row)
      yield* persist(
        row.origin.scope,
        input.id,
        yield* attemptSync(() => infoOf(input.draft, existing?.request)),
        input.revision,
      )
      return yield* get(input.id)
    })

    const duplicate = Effect.fn("AgentManagement.duplicate")(function* (input: {
      readonly id: string
      readonly newID: string
      readonly scope: AgentFileScope
    }) {
      const source = yield* get(input.id)
      if (!source.duplicateable)
        return yield* new Failure({ code: "FORBIDDEN", message: `${source.name} cannot be duplicated.` })
      const id = yield* attemptSync(() => validateID(input.newID))
      if (yield* getOptional(id))
        return yield* new Failure({
          code: "CONFLICT",
          message: `An agent named ${id} already exists.`,
          field: "id",
        })
      yield* persist(input.scope, id, yield* attemptSync(() => infoOf(draftOf(source))))
      return yield* get(id)
    })

    const setEnabled = Effect.fn("AgentManagement.setEnabled")(function* (input: {
      readonly id: string
      readonly enabled: boolean
      readonly revision: string
    }) {
      const row = yield* get(input.id)
      const scope = row.origin.scope
      if (!scope)
        return yield* new Failure({
          code: "FORBIDDEN",
          message: `${row.name} is not managed by a configuration document.`,
        })
      const existing = yield* entryOf(row)
      if (input.enabled) {
        if (!existing) return row
        const remaining = plain(existing)
        delete remaining.disabled
        yield* persist(scope, input.id, Object.keys(remaining).length === 0 ? null : remaining, input.revision)
        return yield* get(input.id)
      }
      yield* persist(scope, input.id, { ...(existing ? plain(existing) : {}), disabled: true }, input.revision)
      return yield* get(input.id)
    })

    const remove = Effect.fn("AgentManagement.remove")(function* (input: {
      readonly id: string
      readonly revision: string
    }) {
      const row = yield* get(input.id)
      if (!row.deletable || !row.origin.scope)
        return yield* new Failure({
          code: "FORBIDDEN",
          message: `${row.name} is a built-in agent and cannot be deleted.`,
        })
      // Sessions keep the id of the agent they ran under, so deleting the definition preserves history.
      yield* persist(row.origin.scope, input.id, null, input.revision)
    })

    return Service.of({
      list,
      get,
      create,
      update,
      duplicate,
      setEnabled,
      remove,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [agentNode, Config.node],
})

const attemptSync = <A>(run: () => A) =>
  Effect.try({
    try: run,
    catch: (cause) =>
      cause instanceof Failure
        ? cause
        : new Failure({ code: "INVALID", message: cause instanceof Error ? cause.message : String(cause) }),
  })

function validateID(value: string) {
  const id = value.trim()
  if (!id) throw new Failure({ code: "INVALID", message: "Enter an agent name.", field: "id" })
  if (id.length > maxID)
    throw new Failure({ code: "INVALID", message: `Agent names are at most ${maxID} characters.`, field: "id" })
  if (!idPattern.test(id))
    throw new Failure({
      code: "INVALID",
      message: "Use lowercase letters, numbers, and single hyphens, for example release-reviewer.",
      field: "id",
    })
  if (builtin.has(id)) throw new Failure({ code: "FORBIDDEN", message: `${id} is a built-in agent.`, field: "id" })
  return id
}

function infoOf(draft: Draft, request?: ConfigAgent.Info["request"]): ConfigAgent.Info {
  const description = draft.description?.trim()
  const system = draft.system?.trim()
  if (description && description.length > maxDescription)
    throw new Failure({
      code: "INVALID",
      message: `Descriptions are at most ${maxDescription} characters.`,
      field: "description",
    })
  if (system && system.length > maxSystem)
    throw new Failure({ code: "INVALID", message: "The system instructions are too long.", field: "system" })
  if ((draft.routing?.mode === "preferred" || draft.routing?.mode === "fixed") && !draft.routing.preferred)
    throw new Failure({
      code: "INVALID",
      message: "A preferred or fixed routing policy needs a preferred model.",
      field: "routing",
    })
  const value: Record<string, unknown> = {
    mode: draft.mode,
    ...(description ? { description } : {}),
    ...(system ? { system } : {}),
    ...(draft.hidden === undefined ? {} : { hidden: draft.hidden }),
    ...(draft.color ? { color: draft.color } : {}),
    ...(draft.steps === undefined ? {} : { steps: draft.steps }),
    ...(draft.routing ? { routing: draft.routing } : {}),
    ...(draft.permissions ? { permissions: draft.permissions } : {}),
    ...(request ? { request } : {}),
  }
  const decoded = Option.getOrUndefined(decodeInfo(value))
  if (!decoded) throw new Failure({ code: "INVALID", message: "The agent configuration is invalid." })
  return decoded
}

function draftOf(source: Agent.Managed): Draft {
  return {
    mode: source.mode,
    ...(source.description ? { description: source.description } : {}),
    ...(source.system ? { system: source.system } : {}),
    ...(source.color ? { color: source.color } : {}),
    ...(source.steps ? { steps: source.steps } : {}),
    ...(source.routing ? { routing: source.routing } : {}),
    ...(source.permissions.length ? { permissions: source.permissions } : {}),
  }
}

function managed(
  item: Agent.Info,
  origin: Agent.Origin,
  entry: ConfigAgent.Info | undefined,
  revision: string | undefined,
): Agent.Managed {
  const id = String(item.id)
  const archived = builtin.has(id) || origin.kind === "builtin"
  const editable = origin.kind === "config" && !archived
  return {
    id: item.id,
    name: item.name,
    ...(item.description ? { description: item.description } : {}),
    mode: item.mode,
    hidden: item.hidden,
    enabled: entry?.disabled !== true,
    origin,
    editable,
    deletable: editable,
    duplicateable: true,
    ...(editable && revision ? { revision } : {}),
    ...(item.model ? { model: item.model } : {}),
    ...(item.routing ? { routing: item.routing } : {}),
    ...(item.system ? { system: item.system } : {}),
    ...(item.steps ? { steps: item.steps } : {}),
    ...(item.color ? { color: item.color } : {}),
    // An editable agent owns only the rules stored in its configuration entry. Writing the registry's
    // expanded permissions back would duplicate every inherited project and global rule on each edit.
    permissions: entry?.permissions ?? (origin.kind === "config" ? [] : item.permissions),
  }
}

/** Plain JSON for a configuration write; class instances do not serialize predictably in JSONC edits. */
function plain(entry: ConfigAgent.Info) {
  return Object.fromEntries(
    Object.entries(Schema.encodeSync(ConfigAgent.Info)(entry)).filter(([, value]) => value !== undefined),
  ) as Record<string, unknown>
}
