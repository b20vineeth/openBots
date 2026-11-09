export * as EnvironmentVariables from "./environment-variables.js"

import { and, eq } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { Environment } from "@openbots/schema/environment"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "./database/database.js"
import { CredentialEnvelope } from "./credential/envelope.js"
import { CredentialKeyStore } from "./credential/keystore.js"
import { EnvironmentAccessAuditTable, EnvironmentVariableTable } from "./environment/sql.js"

export const ID = Environment.ID
export type ID = Environment.ID
export const Key = Environment.Key
export type Key = Environment.Key
export const VariableType = Environment.VariableType
export type VariableType = Environment.VariableType
export const Scope = Environment.Scope
export type Scope = Environment.Scope
export const VariableFilter = Environment.VariableFilter
export type VariableFilter = Environment.VariableFilter
export const Entry = Environment.Entry
export type Entry = Environment.Entry
export const Page = Environment.Page
export type Page = Environment.Page
export const ListInput = Environment.ListInput
export type ListInput = Environment.ListInput
export const CreateInput = Environment.CreateInput
export type CreateInput = Environment.CreateInput
export const UpdateInput = Environment.UpdateInput
export type UpdateInput = Environment.UpdateInput
export const ResolveInput = Environment.ResolveInput
export type ResolveInput = Environment.ResolveInput
export const ResolveOutput = Environment.ResolveOutput
export type ResolveOutput = Environment.ResolveOutput
export const RequirementsInput = Environment.RequirementsInput
export type RequirementsInput = Environment.RequirementsInput
export const RequirementsOutput = Environment.RequirementsOutput
export type RequirementsOutput = Environment.RequirementsOutput
export const ExportInput = Environment.ExportInput
export type ExportInput = Environment.ExportInput
export const ExportOutput = Environment.ExportOutput
export type ExportOutput = Environment.ExportOutput
export const ImportInput = Environment.ImportInput
export type ImportInput = Environment.ImportInput
export const ImportOutput = Environment.ImportOutput
export type ImportOutput = Environment.ImportOutput

export const FailureCode = Schema.Literals([
  "invalid_key",
  "invalid_value",
  "invalid_scope",
  "duplicate",
  "not_found",
  "vault_unavailable",
  "concurrent_update",
])
export type FailureCode = typeof FailureCode.Type

export class Failure extends Schema.TaggedError<Failure>()("Environment.Failure", {
  code: FailureCode,
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {
  constructor(code: FailureCode, message: string, field?: string) {
    super({ code, message, field })
  }
}

const secretTypes = new Set<Environment.VariableType>(["password", "api_key", "token", "secret"])
const allTypes = new Set<Environment.VariableType>(["text", "password", "api_key", "token", "secret", "json", "boolean", "number"])
const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/
const profilePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const json = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

export function isSecretType(type: Environment.VariableType) {
  return secretTypes.has(type)
}

export function validateKey(key: string): Failure | undefined {
  if (!keyPattern.test(key)) return new Failure("invalid_key", "Use letters, numbers, and underscores; start with a letter or underscore", "key")
  if (key.length > 128) return new Failure("invalid_key", "Variable keys cannot exceed 128 characters", "key")
  return
}

export function validateValue(type: Environment.VariableType, value: string): Failure | undefined {
  if (!allTypes.has(type)) return new Failure("invalid_value", "Choose a valid variable type", "type")
  if (value.length === 0) return new Failure("invalid_value", "A value is required", "value")
  if (type === "json" && Option.isNone(json(value))) return new Failure("invalid_value", "Enter valid JSON", "value")
  if (type === "boolean" && value !== "true" && value !== "false")
    return new Failure("invalid_value", "Boolean values must be true or false", "value")
  if (type === "number" && (!Number.isFinite(Number(value)) || value.trim() === ""))
    return new Failure("invalid_value", "Enter a finite number", "value")
  return
}

function validateScope(scope: Environment.Scope, projectID: string | undefined): Failure | undefined {
  if (scope === "project" && !projectID) return new Failure("invalid_scope", "Choose a project for this variable", "projectID")
  if (scope === "global" && projectID) return new Failure("invalid_scope", "Global variables cannot belong to a project", "projectID")
  return
}

function profileOf(input: string | undefined) {
  return input ?? "default"
}

function validProfile(profile: string): Failure | undefined {
  if (!profilePattern.test(profile) || profile.length > 64)
    return new Failure("invalid_scope", "Profile names use letters, numbers, underscores, and hyphens", "profile")
  return
}

function trimDescription(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function fromRow(row: typeof EnvironmentVariableTable.$inferSelect): Environment.Entry {
  return {
    id: row.id,
    key: row.key,
    type: row.type,
    description: row.description ?? undefined,
    isSecret: row.is_secret,
    scope: row.scope,
    projectID: row.scope === "project" && row.project_id ? ProjectV2ID.ascending(row.project_id) : undefined,
    profile: row.profile,
    value: row.is_secret ? null : row.value_text,
    hasValue: row.is_secret ? row.value_secret !== null : row.value_text !== null,
    time: { created: row.time_created, updated: row.time_updated },
  }
}

export interface Interface {
  readonly list: (input?: Environment.ListInput) => Effect.Effect<Environment.Page>
  readonly get: (id: Environment.ID) => Effect.Effect<Environment.Entry, Failure>
  readonly create: (input: Environment.CreateInput) => Effect.Effect<Environment.Entry, Failure>
  readonly update: (input: Environment.UpdateInput) => Effect.Effect<Environment.Entry, Failure>
  readonly remove: (id: Environment.ID) => Effect.Effect<void, Failure>
  readonly reveal: (id: Environment.ID) => Effect.Effect<string, Failure>
  readonly resolve: (input: Environment.ResolveInput) => Effect.Effect<Environment.ResolveOutput, Failure>
  readonly requirements: (input: Environment.RequirementsInput) => Effect.Effect<Environment.RequirementsOutput>
  readonly exportVariables: (input?: Environment.ExportInput) => Effect.Effect<Environment.ExportOutput>
  readonly importVariables: (input: Environment.ImportInput) => Effect.Effect<Environment.ImportOutput, Failure>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/EnvironmentVariables") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const keys = yield* CredentialKeyStore.Service

    const seal = (input: { id: string; scope: Environment.Scope; projectID: string; profile: string; value: string }) =>
      Effect.gen(function* () {
        const { key, keyId } = yield* keys.key().pipe(
          Effect.mapError(() => new Failure("vault_unavailable", "Secure credential storage is unavailable", "vault")),
        )
        return CredentialEnvelope.seal({
          key,
          keyId,
          plaintext: input.value,
          aad: CredentialEnvelope.aad({
            id: input.id,
            integrationID: `${input.scope}:${input.projectID}:${input.profile}`,
          }),
        })
      })

    const open = (row: typeof EnvironmentVariableTable.$inferSelect) =>
      Effect.gen(function* () {
        if (!row.is_secret) return row.value_text ?? ""
        if (!row.value_secret)
          return yield* new Failure("vault_unavailable", "The stored secret is unavailable", "value")
        const { key, keyId } = yield* keys.key().pipe(
          Effect.mapError(() => new Failure("vault_unavailable", "Secure credential storage is unavailable", "vault")),
        )
        return yield* Effect.try({
          try: () =>
            CredentialEnvelope.open({
              key,
              keyId,
              envelope: row.value_secret!,
              aad: CredentialEnvelope.aad({
                id: row.id,
                integrationID: `${row.scope}:${row.project_id}:${row.profile}`,
              }),
            }),
          catch: () => new Failure("vault_unavailable", "The stored secret could not be opened", "value"),
        })
      })

    const audit = (input: {
      variableID: string
      projectID: string
      operation: "reveal" | "use" | "delete"
      decision?: "allowed" | "denied"
      integrationID?: string
    }) =>
      db
        .insert(EnvironmentAccessAuditTable)
        .values({
          id: `enva_${crypto.randomUUID()}`,
          variable_id: input.variableID,
          project_id: input.projectID,
          integration_id: input.integrationID ?? null,
          operation: input.operation,
          decision: input.decision ?? "allowed",
          time_created: Date.now(),
          time_updated: Date.now(),
        })
        .run()
        .pipe(Effect.orDie)

    const rows = () => db.select().from(EnvironmentVariableTable).all().pipe(Effect.orDie)

    const findDuplicate = (input: {
      key: string
      scope: Environment.Scope
      projectID: string
      profile: string
      except?: string
    }) =>
      db
        .select({ id: EnvironmentVariableTable.id })
        .from(EnvironmentVariableTable)
        .where(
          and(
            eq(EnvironmentVariableTable.key, input.key),
            eq(EnvironmentVariableTable.scope, input.scope),
            eq(EnvironmentVariableTable.project_id, input.projectID),
            eq(EnvironmentVariableTable.profile, input.profile),
          ),
        )
        .all()
        .pipe(Effect.orDie, Effect.map((matches) => matches.find((row) => row.id !== input.except)))

    const list = (input?: Environment.ListInput): Effect.Effect<Environment.Page> =>
      rows().pipe(
        Effect.map((all) => {
          const search = input?.search?.trim().toLowerCase()
          const pageSize = [10, 25, 50, 100].includes(input?.pageSize ?? 10) ? (input?.pageSize ?? 10) : 10
          const page = Math.max(1, input?.page ?? 1)
          const filtered = all.filter((row) => {
            if (input?.type && row.type !== input.type) return false
            if (input?.filter === "secret" && !row.is_secret) return false
            if (input?.filter === "nonsecret" && row.is_secret) return false
            if (input?.filter === "global" && row.scope !== "global") return false
            if (input?.filter === "project" && row.scope !== "project") return false
            if (input?.projectID && row.scope === "project" && row.project_id !== input.projectID) return false
            if (input?.profile && row.profile !== input.profile) return false
            if (!search) return true
            return [row.key, row.description ?? "", row.type, row.scope, row.project_id, row.profile]
              .join(" ")
              .toLowerCase()
              .includes(search)
          })
          const sorted = filtered.toSorted((left, right) =>
            left.key.localeCompare(right.key) || left.id.localeCompare(right.id),
          )
          const start = (page - 1) * pageSize
          return {
            items: sorted.slice(start, start + pageSize).map(fromRow),
            total: sorted.length,
            page,
            pageSize,
          }
        }),
      )

    const get = (id: Environment.ID): Effect.Effect<Environment.Entry, Failure> =>
      db
        .select()
        .from(EnvironmentVariableTable)
        .where(eq(EnvironmentVariableTable.id, id))
        .get()
        .pipe(
          Effect.orDie,
          Effect.flatMap((row) =>
            row ? Effect.succeed(fromRow(row)) : Effect.fail(new Failure("not_found", "Variable not found", "variableID")),
          ),
        )

    const create = (input: Environment.CreateInput): Effect.Effect<Environment.Entry, Failure> =>
      Effect.gen(function* () {
        const keyFailure = validateKey(input.key)
        if (keyFailure) return yield* keyFailure
        const valueFailure = validateValue(input.type, input.value)
        if (valueFailure) return yield* valueFailure
        const scope = input.scope ?? "global"
        const projectID = input.projectID ?? ""
        const profile = profileOf(input.profile)
        const profileFailure = validProfile(profile)
        if (profileFailure) return yield* profileFailure
        const scopeFailure = validateScope(scope, projectID || undefined)
        if (scopeFailure) return yield* scopeFailure
        if (yield* findDuplicate({ key: input.key, scope, projectID, profile }))
          return yield* new Failure("duplicate", `${input.key} already exists in this scope`, "key")

        const id = input.id ?? Environment.ID.create()
        const isSecret = isSecretType(input.type)
        const secret = isSecret ? yield* seal({ id, scope, projectID, profile, value: input.value }) : null
        const now = Date.now()
        const row = yield* db
          .insert(EnvironmentVariableTable)
          .values({
            id,
            key: input.key,
            type: input.type,
            description: trimDescription(input.description) ?? null,
            is_secret: isSecret,
            scope,
            project_id: projectID,
            profile,
            value_text: isSecret ? null : input.value,
            value_secret: secret,
            time_created: now,
            time_updated: now,
          })
          .returning()
          .get()
          .pipe(Effect.orDie)
        return fromRow(row)
      })

    const update = (input: Environment.UpdateInput): Effect.Effect<Environment.Entry, Failure> =>
      Effect.gen(function* () {
        const current = yield* db
          .select()
          .from(EnvironmentVariableTable)
          .where(eq(EnvironmentVariableTable.id, input.variableID))
          .get()
          .pipe(Effect.orDie)
        if (!current) return yield* new Failure("not_found", "Variable not found", "variableID")

        const type = input.type ?? current.type
        const scope = input.scope ?? current.scope
        const projectID = input.projectID === null ? "" : (input.projectID ?? current.project_id)
        const profile = input.profile ?? current.profile
        const profileFailure = validProfile(profile)
        if (profileFailure) return yield* profileFailure
        const scopeFailure = validateScope(scope, projectID || undefined)
        if (scopeFailure) return yield* scopeFailure

        // A secret becoming ordinary text is a conversion, not an accidental downgrade: it requires a value.
        const converting = isSecretType(current.type) !== isSecretType(type)
        if (converting && input.value === undefined)
          return yield* new Failure("invalid_value", "Provide a new value when changing whether this variable is secret", "value")
        if (input.value !== undefined) {
          const valueFailure = validateValue(type, input.value)
          if (valueFailure) return yield* valueFailure
        }

        if (yield* findDuplicate({ key: current.key, scope, projectID, profile, except: current.id }))
          return yield* new Failure("duplicate", `${current.key} already exists in this scope`, "key")

        const isSecret = isSecretType(type)
        // The envelope binds scope, project and profile through its AAD, so a move must reseal the
        // secret under the new identity or the stored value becomes unreadable.
        const identityChanged =
          scope !== current.scope || projectID !== current.project_id || profile !== current.profile
        const secret = !isSecret
          ? null
          : input.value !== undefined
            ? yield* seal({ id: current.id, scope, projectID, profile, value: input.value })
            : identityChanged && current.value_secret
              ? yield* seal({ id: current.id, scope, projectID, profile, value: yield* open(current) })
              : current.value_secret
        const now = Date.now()
        const row = yield* db
          .update(EnvironmentVariableTable)
          .set({
            type,
            description: input.description === undefined ? current.description : (trimDescription(input.description) ?? null),
            is_secret: isSecret,
            scope,
            project_id: projectID,
            profile,
            value_text: isSecret ? null : (input.value ?? current.value_text),
            value_secret: secret,
            time_updated: now,
          })
          .where(eq(EnvironmentVariableTable.id, current.id))
          .returning()
          .get()
          .pipe(Effect.orDie)
        return fromRow(row)
      })

    const remove = (id: Environment.ID): Effect.Effect<void, Failure> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(EnvironmentVariableTable)
          .where(eq(EnvironmentVariableTable.id, id))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* new Failure("not_found", "Variable not found", "variableID")
        yield* db.delete(EnvironmentVariableTable).where(eq(EnvironmentVariableTable.id, id)).run().pipe(Effect.orDie)
        yield* audit({ variableID: id, projectID: row.project_id, operation: "delete" })
      })

    const reveal = (id: Environment.ID): Effect.Effect<string, Failure> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(EnvironmentVariableTable)
          .where(eq(EnvironmentVariableTable.id, id))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* new Failure("not_found", "Variable not found", "variableID")
        if (!row.is_secret) return row.value_text ?? ""
        const value = yield* open(row)
        yield* audit({ variableID: row.id, projectID: row.project_id, operation: "reveal" })
        return value
      })

    const resolve = (input: Environment.ResolveInput): Effect.Effect<Environment.ResolveOutput, Failure> =>
      Effect.gen(function* () {
        const profile = profileOf(input.profile)
        const profileFailure = validProfile(profile)
        if (profileFailure) return yield* profileFailure
        const all = yield* rows()
        const keys = input.keys.length > 0 ? new Set(input.keys) : new Set(all.map((row) => row.key))
        const project = input.projectID
          ? all.filter((row) => row.scope === "project" && row.project_id === input.projectID && row.profile === profile)
          : []
        const global = all.filter((row) => row.scope === "global" && row.profile === profile)
        const values: Record<string, string> = {}
        const missing: Environment.Key[] = []
        for (const key of keys) {
          const row = project.find((item) => item.key === key) ?? global.find((item) => item.key === key)
          if (!row) {
            missing.push(key)
            continue
          }
          // A project match that cannot be opened fails instead of falling through to a global value.
          values[key] = yield* open(row)
          if (row.is_secret)
            yield* audit({ variableID: row.id, projectID: row.project_id, operation: "use" })
        }
        return { values, missing }
      })

    const requirements = (input: Environment.RequirementsInput): Effect.Effect<Environment.RequirementsOutput> =>
      rows().pipe(
        Effect.map((all) => {
          const profile = profileOf(input.profile)
          const keys = new Set([...input.required, ...input.optional])
          const project = input.projectID
            ? all.filter((row) => row.scope === "project" && row.project_id === input.projectID && row.profile === profile)
            : []
          const global = all.filter((row) => row.scope === "global" && row.profile === profile)
          const found = [...keys].filter((key) =>
            [...project, ...global].some((row) => row.key === key && (row.is_secret ? row.value_secret !== null : row.value_text !== null)),
          )
          return {
            ok: input.required.every((key) => found.includes(key)),
            found,
            missing: input.required.filter((key) => !found.includes(key)),
          }
        }),
      )

    const exportVariables = (input?: Environment.ExportInput): Effect.Effect<Environment.ExportOutput> =>
      rows().pipe(
        Effect.map((all) => ({
          version: 1 as const,
          variables: all
            .filter((row) => (input?.profile ? row.profile === input.profile : true))
            .filter((row) => (input?.projectID ? row.scope === "global" || row.project_id === input.projectID : true))
            .toSorted((left, right) => left.key.localeCompare(right.key) || left.id.localeCompare(right.id))
            .map((row) => ({
              key: row.key,
              type: row.type,
              description: row.description ?? undefined,
              isSecret: row.is_secret,
              scope: row.scope,
              projectID: row.scope === "project" && row.project_id ? ProjectV2ID.ascending(row.project_id) : undefined,
              profile: row.profile,
              // A secret is never exported in plaintext; the portable copy keeps only its name.
              value: row.is_secret ? null : row.value_text,
            })),
        })),
      )

    const importVariables = (input: Environment.ImportInput): Effect.Effect<Environment.ImportOutput, Failure> =>
      Effect.gen(function* () {
        const parsed = input.format === "json" ? parseJsonImport(input.content) : parseDotenvImport(input.content)
        if ("error" in parsed) return yield* parsed.error
        const scope = input.scope ?? "global"
        const projectID = input.projectID ?? ""
        const profile = profileOf(input.profile)
        const scopeFailure = validateScope(scope, projectID || undefined)
        if (scopeFailure) return yield* scopeFailure
        const profileFailure = validProfile(profile)
        if (profileFailure) return yield* profileFailure

        const results: Array<Environment.ImportOutput["results"][number]> = []
        for (const entry of parsed.entries) {
          const keyFailure = validateKey(entry.key)
          if (keyFailure) {
            results.push({ key: entry.key, action: "failed", message: keyFailure.message })
            continue
          }
          const type = entry.type ?? inferType(entry.key, entry.value)
          const valueFailure = validateValue(type, entry.value)
          if (valueFailure) {
            results.push({ key: entry.key, action: "failed", message: valueFailure.message })
            continue
          }
          const existing = yield* findDuplicate({ key: entry.key, scope, projectID, profile })
          if (existing) {
            if (!input.overwrite) {
              results.push({ key: entry.key, action: "skipped", message: "Already exists in this scope" })
              continue
            }
            yield* update({
              variableID: existing.id,
              type,
              value: entry.value,
              description: entry.description ?? null,
              scope,
              projectID: projectID || null,
              profile,
            })
            results.push({ key: entry.key, action: "updated" })
            continue
          }
          yield* create({ key: entry.key, type, value: entry.value, description: entry.description, scope, projectID: projectID || undefined, profile })
          results.push({ key: entry.key, action: "created" })
        }
        const count = (action: Environment.ImportOutput["results"][number]["action"]) =>
          results.filter((result) => result.action === action).length
        return {
          results,
          created: count("created"),
          updated: count("updated"),
          skipped: count("skipped"),
          failed: count("failed"),
        }
      })

    return Service.of({ list, get, create, update, remove, reveal, resolve, requirements, exportVariables, importVariables })
  }),
)

interface ParsedEntry {
  readonly key: string
  readonly value: string
  readonly type?: Environment.VariableType
  readonly description?: string
}

const secretKeyPattern = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|CREDENTIAL)/i

/** Import inference never invents a stronger claim than the value supports. */
export function inferType(key: string, value: string): Environment.VariableType {
  if (secretKeyPattern.test(key)) return "secret"
  if (/^\s*[{[]/.test(value) && Option.isSome(json(value))) return "json"
  if (value === "true" || value === "false") return "boolean"
  if (value.trim() !== "" && Number.isFinite(Number(value))) return "number"
  return "text"
}

function unquote(value: string) {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"'))
    return trimmed.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"')
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1)
  return trimmed
}

function parseDotenvImport(content: string):
  | { readonly entries: ReadonlyArray<ParsedEntry> }
  | { readonly error: Failure } {
  const entries: ParsedEntry[] = []
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#")) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed)
    if (!match) return { error: new Failure("invalid_key", `Unreadable import line: ${trimmed.slice(0, 40)}`, "content") }
    entries.push({ key: match[1]!, value: unquote(match[2]!) })
  }
  return { entries }
}

function parseJsonImport(content: string):
  | { readonly entries: ReadonlyArray<ParsedEntry> }
  | { readonly error: Failure } {
  const decoded = json(content)
  if (Option.isNone(decoded)) return { error: new Failure("invalid_value", "The import file is not valid JSON", "content") }
  const parsed = decoded.value
  if (Array.isArray(parsed)) {
    const entries: ParsedEntry[] = []
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue
      const record = item as Record<string, unknown>
      if (typeof record.key !== "string" || typeof record.value !== "string") continue
      entries.push({
        key: record.key,
        value: record.value,
        type: typeof record.type === "string" && allTypes.has(record.type as Environment.VariableType)
          ? (record.type as Environment.VariableType)
          : undefined,
        description: typeof record.description === "string" ? record.description : undefined,
      })
    }
    return { entries }
  }
  if (typeof parsed === "object" && parsed !== null)
    return {
      entries: Object.entries(parsed).flatMap(([key, value]) =>
        typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? [{ key, value: String(value) }]
          : [],
      ),
    }
  return { error: new Failure("invalid_value", "The import file must be a JSON object or a list of variables", "content") }
}

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, CredentialKeyStore.node] })
