export * as EnvironmentVariables from "./environment-variables.js"

import { and, asc, count, eq, like, or, type SQL } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { Environment } from "@openbots/schema/environment"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "./database/database.js"
import { CredentialEnvelope } from "./credential/envelope.js"
import { CredentialKeyStore } from "./credential/keystore.js"
import {
  EnvironmentAccessAuditTable,
  EnvironmentAccessGrantTable,
  EnvironmentDefaultTable,
  EnvironmentVariableTable,
} from "./environment/sql.js"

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
export const Integration = Environment.Integration
export type Integration = Environment.Integration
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
export const OptionsInput = Environment.OptionsInput
export type OptionsInput = Environment.OptionsInput
export const OptionsOutput = Environment.OptionsOutput
export type OptionsOutput = Environment.OptionsOutput
export const DefaultsInput = Environment.DefaultsInput
export type DefaultsInput = Environment.DefaultsInput
export const DefaultsOutput = Environment.DefaultsOutput
export type DefaultsOutput = Environment.DefaultsOutput
export const ResolutionInput = Environment.ResolutionInput
export type ResolutionInput = Environment.ResolutionInput
export const ResolutionOutput = Environment.ResolutionOutput
export type ResolutionOutput = Environment.ResolutionOutput
export const GrantInput = Environment.GrantInput
export type GrantInput = Environment.GrantInput
export const GrantEntry = Environment.GrantEntry
export type GrantEntry = Environment.GrantEntry
export const GrantListInput = Environment.GrantListInput
export type GrantListInput = Environment.GrantListInput
export const GrantAuthorizationInput = Environment.GrantAuthorizationInput
export type GrantAuthorizationInput = Environment.GrantAuthorizationInput
export const GrantAuthorization = Environment.GrantAuthorization
export type GrantAuthorization = Environment.GrantAuthorization
export const IntegrationResolveInput = Environment.IntegrationResolveInput
export type IntegrationResolveInput = Environment.IntegrationResolveInput
export const IntegrationResolveOutput = Environment.IntegrationResolveOutput
export type IntegrationResolveOutput = Environment.IntegrationResolveOutput
export const IntegrationRequirementsInput = Environment.IntegrationRequirementsInput
export type IntegrationRequirementsInput = Environment.IntegrationRequirementsInput
export const IntegrationRequirementsOutput = Environment.IntegrationRequirementsOutput
export type IntegrationRequirementsOutput = Environment.IntegrationRequirementsOutput

export const FailureCode = Schema.Literals([
  "invalid_key",
  "invalid_value",
  "invalid_scope",
  "invalid_reference",
  "duplicate",
  "not_found",
  "vault_unavailable",
  "concurrent_update",
  "ambiguous_environment",
  "missing_environment",
  "unauthorized",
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
const namePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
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

function validEnvironment(environment: string): Failure | undefined {
  if (!namePattern.test(environment) || environment.length > 64)
    return new Failure("invalid_scope", "Environment names use letters, numbers, underscores, and hyphens", "environment")
  return
}

function validIntegration(integration: string): Failure | undefined {
  if (integration.length === 0) return
  if (!namePattern.test(integration) || integration.length > 64)
    return new Failure("invalid_value", "Integration names use letters, numbers, underscores, and hyphens", "integration")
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
    integration: row.integration || undefined,
    value: row.is_secret ? null : row.value_text,
    hasValue: row.is_secret ? row.value_secret !== null : row.value_text !== null,
    time: { created: row.time_created, updated: row.time_updated },
  }
}

/** `environment.integration.key` is an alternate spelling of the structured identity, never a secret name. */
export function parseReference(
  reference: string,
  environment: string,
  integration: string,
): { readonly environment: string; readonly integration: string; readonly key: string } | { readonly failure: Failure } {
  if (!reference.includes(".")) return { environment, integration, key: reference }
  if (integration) return { failure: new Failure("invalid_reference", "Use a plain key when an integration is selected", "key") }
  const parts = reference.split(".")
  if (parts.length !== 3)
    return { failure: new Failure("invalid_reference", "Environment references use environment.integration.key", "key") }
  const [referenceEnvironment, referenceIntegration, referenceKey] = parts as [string, string, string]
  const environmentFailure = validEnvironment(referenceEnvironment)
  if (environmentFailure) return { failure: environmentFailure }
  const integrationFailure = validIntegration(referenceIntegration)
  if (integrationFailure || referenceIntegration === "")
    return { failure: new Failure("invalid_reference", "The integration segment must be a name", "key") }
  const keyFailure = validateKey(referenceKey)
  if (keyFailure) return { failure: keyFailure }
  return { environment: referenceEnvironment, integration: referenceIntegration, key: referenceKey }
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
  readonly options: (input?: Environment.OptionsInput) => Effect.Effect<Environment.OptionsOutput>
  readonly defaults: (input?: Environment.OptionsInput) => Effect.Effect<Environment.DefaultsOutput>
  readonly setDefaults: (input: Environment.DefaultsInput) => Effect.Effect<Environment.DefaultsOutput, Failure>
  readonly resolveEnvironment: (input: Environment.ResolutionInput) => Effect.Effect<Environment.ResolutionOutput>
  readonly resolveIntegration: (input: Environment.IntegrationResolveInput) => Effect.Effect<Environment.IntegrationResolveOutput, Failure>
  readonly validateIntegrationRequirements: (
    input: Environment.IntegrationRequirementsInput,
  ) => Effect.Effect<Environment.IntegrationRequirementsOutput>
  readonly grant: (input: Environment.GrantInput) => Effect.Effect<Environment.GrantEntry, Failure>
  readonly grants: (input?: Environment.GrantListInput) => Effect.Effect<ReadonlyArray<Environment.GrantEntry>>
  readonly revokeGrant: (id: string) => Effect.Effect<void, Failure>
  readonly authorize: (input: Environment.GrantAuthorizationInput) => Effect.Effect<Environment.GrantAuthorization>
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
      integration: string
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
            eq(EnvironmentVariableTable.integration, input.integration),
          ),
        )
        .all()
        .pipe(Effect.orDie, Effect.map((matches) => matches.find((row) => row.id !== input.except)))

    const defaultsRows = (projectID: string | undefined) =>
      db
        .select()
        .from(EnvironmentDefaultTable)
        .all()
        .pipe(
          Effect.orDie,
          Effect.map((all) =>
            all.filter(
              (row) =>
                row.scope === "global" || (projectID !== undefined && row.scope === "project" && row.project_id === projectID),
            ),
          ),
        )

    const list = (input?: Environment.ListInput): Effect.Effect<Environment.Page> =>
      Effect.gen(function* () {
        const pageSize = [10, 25, 50, 100].includes(input?.pageSize ?? 10) ? (input?.pageSize ?? 10) : 10
        const page = Math.max(1, input?.page ?? 1)
        const search = input?.search?.trim()
        const conditions: SQL[] = []

        if (input?.type) conditions.push(eq(EnvironmentVariableTable.type, input.type))
        if (input?.filter === "secret") conditions.push(eq(EnvironmentVariableTable.is_secret, true))
        if (input?.filter === "nonsecret") conditions.push(eq(EnvironmentVariableTable.is_secret, false))
        if (input?.filter === "global") conditions.push(eq(EnvironmentVariableTable.scope, "global"))
        if (input?.filter === "project") conditions.push(eq(EnvironmentVariableTable.scope, "project"))
        if (input?.projectID)
          conditions.push(
            or(
              eq(EnvironmentVariableTable.scope, "global"),
              and(eq(EnvironmentVariableTable.scope, "project"), eq(EnvironmentVariableTable.project_id, input.projectID)),
            )!,
          )
        if (input?.profile) conditions.push(eq(EnvironmentVariableTable.profile, input.profile))
        if (input?.integration) conditions.push(eq(EnvironmentVariableTable.integration, input.integration))
        if (search) {
          const pattern = `%${search}%`
          conditions.push(
            or(
              like(EnvironmentVariableTable.key, pattern),
              like(EnvironmentVariableTable.description, pattern),
              like(EnvironmentVariableTable.type, pattern),
              like(EnvironmentVariableTable.scope, pattern),
              like(EnvironmentVariableTable.project_id, pattern),
              like(EnvironmentVariableTable.profile, pattern),
              like(EnvironmentVariableTable.integration, pattern),
            )!,
          )
        }

        const where = conditions.length > 0 ? and(...conditions) : undefined
        const totalRow = yield* db
          .select({ value: count() })
          .from(EnvironmentVariableTable)
          .where(where)
          .get()
          .pipe(Effect.orDie)
        const matched = yield* db
          .select()
          .from(EnvironmentVariableTable)
          .where(where)
          .orderBy(asc(EnvironmentVariableTable.key), asc(EnvironmentVariableTable.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize)
          .all()
          .pipe(Effect.orDie)
        return { items: matched.map(fromRow), total: totalRow?.value ?? 0, page, pageSize }
      })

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
        const environment = input.profile ?? "default"
        const environmentFailure = validEnvironment(environment)
        if (environmentFailure) return yield* environmentFailure

        let key = input.key as string
        let integration = input.integration ?? ""
        let profile = environment
        if (key.includes(".")) {
          const parsed = parseReference(key, environment, integration)
          if ("failure" in parsed) return yield* parsed.failure
          key = parsed.key
          integration = parsed.integration
          profile = parsed.environment
        }
        const keyFailure = validateKey(key)
        if (keyFailure) return yield* keyFailure
        const integrationFailure = validIntegration(integration)
        if (integrationFailure) return yield* integrationFailure
        const valueFailure = validateValue(input.type, input.value)
        if (valueFailure) return yield* valueFailure

        const scope = input.scope ?? "global"
        const projectID = input.projectID ?? ""
        const scopeFailure = validateScope(scope, projectID || undefined)
        if (scopeFailure) return yield* scopeFailure
        if (yield* findDuplicate({ key, scope, projectID, profile, integration }))
          return yield* new Failure("duplicate", `${key} already exists in this scope`, "key")

        const id = input.id ?? Environment.ID.create()
        const isSecret = isSecretType(input.type)
        const secret = isSecret ? yield* seal({ id, scope, projectID, profile, value: input.value }) : null
        const now = Date.now()
        const row = yield* db
          .insert(EnvironmentVariableTable)
          .values({
            id,
            key: key as Environment.Key,
            type: input.type,
            description: trimDescription(input.description) ?? null,
            is_secret: isSecret,
            scope,
            project_id: projectID,
            profile: profile as Environment.Profile,
            integration: integration as Environment.Integration,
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
        const integration = input.integration === null ? "" : (input.integration ?? current.integration)
        const environmentFailure = validEnvironment(profile)
        if (environmentFailure) return yield* environmentFailure
        const integrationFailure = validIntegration(integration)
        if (integrationFailure) return yield* integrationFailure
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

        if (yield* findDuplicate({ key: current.key, scope, projectID, profile, integration, except: current.id }))
          return yield* new Failure("duplicate", `${current.key} already exists in this scope`, "key")

        const isSecret = isSecretType(type)
        // The envelope binds scope, project and environment through its AAD, so a move must reseal.
        const identityChanged = scope !== current.scope || projectID !== current.project_id || profile !== current.profile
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
            profile: profile as Environment.Profile,
            integration: integration as Environment.Integration,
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
        yield* audit({ variableID: id, projectID: row.project_id, operation: "delete", integrationID: row.integration })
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
        yield* audit({ variableID: row.id, projectID: row.project_id, operation: "reveal", integrationID: row.integration })
        return value
      })

    const resolve = (input: Environment.ResolveInput): Effect.Effect<Environment.ResolveOutput, Failure> =>
      Effect.gen(function* () {
        const environment = input.environment ?? input.profile ?? "default"
        const environmentFailure = validEnvironment(environment)
        if (environmentFailure) return yield* environmentFailure
        const integration = input.integration ?? ""
        const integrationFailure = validIntegration(integration)
        if (integrationFailure) return yield* integrationFailure
        const all = yield* rows()
        const keys = input.keys.length > 0 ? new Set(input.keys) : new Set(all.map((row) => row.key))
        const values: Record<string, string> = {}
        const missing: Environment.Key[] = []

        for (const requested of keys) {
          const reference = parseReference(requested, environment, integration)
          if ("failure" in reference) {
            missing.push(requested)
            continue
          }
          const candidates = all.filter(
            (row) =>
              row.profile === reference.environment &&
              row.key === reference.key &&
              (row.scope === "global" ||
                (input.projectID !== undefined && row.scope === "project" && row.project_id === input.projectID)),
          )
          const row =
            candidates.find((item) => item.scope === "project" && item.integration === reference.integration) ??
            candidates.find((item) => item.scope === "project" && item.integration === "") ??
            candidates.find((item) => item.scope === "global" && item.integration === reference.integration) ??
            candidates.find((item) => item.scope === "global" && item.integration === "")
          if (!row) {
            missing.push(requested)
            continue
          }
          values[requested] = yield* open(row)
          if (row.is_secret)
            yield* audit({
              variableID: row.id,
              projectID: row.project_id,
              operation: "use",
              integrationID: row.integration || reference.integration,
            })
        }
        return { values, missing }
      })

    const requirements = (input: Environment.RequirementsInput): Effect.Effect<Environment.RequirementsOutput> =>
      rows().pipe(
        Effect.map((all) => {
          const environment = input.environment ?? input.profile ?? "default"
          const integration = input.integration ?? ""
          const keys = new Set([...input.required, ...input.optional])
          const found = [...keys].filter((requested) => {
            const reference = parseReference(requested, environment, integration)
            if ("failure" in reference) return false
            return all.some(
              (row) =>
                row.profile === reference.environment &&
                row.key === reference.key &&
                (row.integration === reference.integration || row.integration === "") &&
                (row.scope === "global" ||
                  (input.projectID !== undefined && row.scope === "project" && row.project_id === input.projectID)) &&
                (row.is_secret ? row.value_secret !== null : row.value_text !== null),
            )
          })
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
              integration: row.integration || undefined,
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
        const parsedEnvironment = input.profile ?? "default"
        const scopeFailure = validateScope(scope, projectID || undefined)
        if (scopeFailure) return yield* scopeFailure
        const environmentFailure = validEnvironment(parsedEnvironment)
        if (environmentFailure) return yield* environmentFailure
        const defaultIntegration = input.integration ?? ""
        const integrationFailure = validIntegration(defaultIntegration)
        if (integrationFailure) return yield* integrationFailure

        const results: Array<Environment.ImportOutput["results"][number]> = []
        for (const entry of parsed.entries) {
          const reference = parseReference(entry.key, parsedEnvironment, defaultIntegration)
          if ("failure" in reference) {
            results.push({ key: entry.key, action: "failed", message: reference.failure.message })
            continue
          }
          const referenceKeyFailure = validateKey(reference.key)
          if (referenceKeyFailure) {
            results.push({ key: entry.key, action: "failed", message: referenceKeyFailure.message })
            continue
          }
          const type = entry.type ?? inferType(reference.key, entry.value)
          const valueFailure = validateValue(type, entry.value)
          if (valueFailure) {
            results.push({ key: entry.key, action: "failed", message: valueFailure.message })
            continue
          }
          const existing = yield* findDuplicate({
            key: reference.key,
            scope,
            projectID,
            profile: reference.environment,
            integration: reference.integration,
          })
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
              profile: reference.environment,
              integration: reference.integration || null,
            })
            results.push({ key: entry.key, action: "updated" })
            continue
          }
          yield* create({
            key: reference.key as Environment.Key,
            type,
            value: entry.value,
            description: entry.description,
            scope,
            projectID: projectID || undefined,
            profile: reference.environment,
            integration: reference.integration || undefined,
          })
          results.push({ key: entry.key, action: "created" })
        }
        const total = (action: Environment.ImportOutput["results"][number]["action"]) =>
          results.filter((result) => result.action === action).length
        return {
          results,
          created: total("created"),
          updated: total("updated"),
          skipped: total("skipped"),
          failed: total("failed"),
        }
      })

    const visible = (projectID: string | undefined) =>
      rows().pipe(
        Effect.map((all) =>
          all.filter(
            (row) =>
              row.scope === "global" ||
              (projectID !== undefined && row.scope === "project" && row.project_id === projectID) ||
              projectID === undefined,
          ),
        ),
      )

    const options = (input?: Environment.OptionsInput): Effect.Effect<Environment.OptionsOutput> =>
      visible(input?.projectID).pipe(
        Effect.map((all) => ({
          environments: [...new Set(all.map((row) => row.profile))].toSorted((left, right) => left.localeCompare(right)),
          integrations: [...new Set(all.flatMap((row) => (row.integration ? [row.integration] : [])))].toSorted((left, right) =>
            left.localeCompare(right),
          ),
        })),
      )

    const defaults = (input?: Environment.OptionsInput): Effect.Effect<Environment.DefaultsOutput> =>
      defaultsRows(input?.projectID).pipe(
        Effect.map((all) => {
          const projectID = input?.projectID
          const inScope = all.filter((row) =>
            projectID === undefined
              ? row.scope === "global"
              : row.scope === "global" || (row.scope === "project" && row.project_id === projectID),
          )
          const projectDefault = projectID
            ? inScope.find((row) => row.scope === "project" && row.project_id === projectID && row.integration === "")
            : inScope.find((row) => row.scope === "global" && row.integration === "")
          const integrationDefaults = inScope.filter(
            (row) =>
              row.integration !== "" &&
              (projectID ? row.scope === "project" && row.project_id === projectID : row.scope === "global"),
          )
          return {
            projectID: projectID ? ProjectV2ID.ascending(projectID) : undefined,
            environment: projectDefault?.environment,
            integrations: integrationDefaults
              .map((row) => ({ integration: row.integration, environment: row.environment }))
              .toSorted((left, right) => left.integration.localeCompare(right.integration)),
          }
        }),
      )

    const putDefault = (scope: Environment.Scope, projectID: string, integration: string, environment: string | null) =>
      Effect.gen(function* () {
        const existing = yield* db
          .select()
          .from(EnvironmentDefaultTable)
          .where(
            and(
              eq(EnvironmentDefaultTable.scope, scope),
              eq(EnvironmentDefaultTable.project_id, projectID),
              eq(EnvironmentDefaultTable.integration, integration),
            ),
          )
          .get()
          .pipe(Effect.orDie)
        if (environment === null) {
          if (existing) yield* db.delete(EnvironmentDefaultTable).where(eq(EnvironmentDefaultTable.id, existing.id)).run().pipe(Effect.orDie)
          return
        }
        const now = Date.now()
        if (existing) {
          yield* db
            .update(EnvironmentDefaultTable)
            .set({ environment: environment as Environment.Profile, time_updated: now })
            .where(eq(EnvironmentDefaultTable.id, existing.id))
            .run()
            .pipe(Effect.orDie)
          return
        }
        yield* db
          .insert(EnvironmentDefaultTable)
          .values({
            id: `envd_${crypto.randomUUID()}`,
            scope,
            project_id: projectID,
            integration: integration as Environment.Integration,
            environment: environment as Environment.Profile,
            time_created: now,
            time_updated: now,
          })
          .run()
          .pipe(Effect.orDie)
      })

    const setDefaults = (input: Environment.DefaultsInput): Effect.Effect<Environment.DefaultsOutput, Failure> =>
      Effect.gen(function* () {
        const projectID = input.projectID ?? ""
        const scope: Environment.Scope = projectID ? "project" : "global"
        const all = yield* rows()

        if (input.environment !== undefined && input.environment !== null) {
          const environmentFailure = validEnvironment(input.environment)
          if (environmentFailure) return yield* environmentFailure
          const configured = all.some(
            (row) =>
              row.profile === input.environment &&
              (row.scope === "global" || (projectID !== "" && row.project_id === projectID)),
          )
          if (!configured)
            return yield* new Failure("missing_environment", `Environment "${input.environment}" has no configuration`, "environment")
        }
        if (input.environment !== undefined) yield* putDefault(scope, projectID, "", input.environment)

        for (const [integration, environment] of Object.entries(input.integrations ?? {})) {
          const integrationFailure = validIntegration(integration)
          if (integrationFailure || integration === "")
            return yield* new Failure("invalid_value", `Invalid integration name "${integration}"`, "integrations")
          if (environment !== null) {
            const environmentFailure = validEnvironment(environment)
            if (environmentFailure) return yield* environmentFailure
            const configured = all.some(
              (row) =>
                row.profile === environment &&
                row.integration === integration &&
                (row.scope === "global" || (projectID !== "" && row.project_id === projectID)),
            )
            if (!configured)
              return yield* new Failure(
                "missing_environment",
                `Integration "${integration}" has no configuration in "${environment}"`,
                "integrations",
              )
          }
          yield* putDefault(scope, projectID, integration, environment)
        }
        return yield* defaults({ projectID: projectID ? ProjectV2ID.ascending(projectID) : undefined })
      })

    const eligible = (
      availableRows: ReadonlyArray<typeof EnvironmentVariableTable.$inferSelect>,
      projectID: string | undefined,
      integration: string,
    ): ReadonlyArray<Environment.EnvironmentOption> => {
      const grouped = new Map<string, { variables: number; integrations: Set<string> }>()
      for (const row of availableRows) {
        if (!row.is_secret && row.value_text === null) continue
        if (row.is_secret && row.value_secret === null) continue
        if (row.integration !== integration) continue
        if (!(row.scope === "global" || (projectID !== undefined && row.scope === "project" && row.project_id === projectID)))
          continue
        const entry = grouped.get(row.profile) ?? { variables: 0, integrations: new Set<string>() }
        entry.variables += 1
        if (row.integration) entry.integrations.add(row.integration)
        grouped.set(row.profile, entry)
      }
      return [...grouped.entries()]
        .map(([environment, value]) => ({
          environment: environment as Environment.Profile,
          variables: value.variables,
          integrations: [...value.integrations],
        }))
        .toSorted((left, right) => left.environment.localeCompare(right.environment))
    }

    const resolveEnvironment = (input: Environment.ResolutionInput): Effect.Effect<Environment.ResolutionOutput> =>
      Effect.gen(function* () {
        const allRows = yield* rows()
        const projectID = input.projectID
        const candidates = eligible(allRows, projectID, input.integration)
        const available = (environment: string) => candidates.some((candidate) => candidate.environment === environment)

        if (input.environment) {
          const environmentFailure = validEnvironment(input.environment)
          if (environmentFailure)
            return {
              status: "missing" as const,
              source: "explicit" as const,
              candidates,
              message: environmentFailure.message,
            }
          if (!available(input.environment))
            return {
              status: "missing" as const,
              source: "explicit" as const,
              candidates,
              message: `No "${input.integration}" configuration in environment "${input.environment}"`,
            }
          return {
            status: "resolved" as const,
            source: "explicit" as const,
            environment: input.environment as Environment.Profile,
            candidates,
          }
        }

        const defaultsFor = yield* defaultsRows(projectID)
        const configuredDefault = (integration: string) =>
          projectID
            ? defaultsFor.find(
                (row) => row.scope === "project" && row.project_id === projectID && row.integration === integration,
              )
            : undefined
        const globalDefault = (integration: string) =>
          defaultsFor.find((row) => row.scope === "global" && row.integration === integration)

        const ordered = [
          { row: configuredDefault(input.integration), source: "integration-default" as const },
          { row: configuredDefault(""), source: "project-default" as const },
          { row: globalDefault(input.integration), source: "global-default" as const },
          { row: globalDefault(""), source: "global-default" as const },
        ]
        for (const item of ordered) {
          if (!item.row) continue
          if (!available(item.row.environment))
            return {
              status: "missing" as const,
              source: item.source,
              candidates,
              message: `The configured default "${item.row.environment}" has no "${input.integration}" configuration`,
            }
          return {
            status: "resolved" as const,
            source: item.source,
            environment: item.row.environment,
            candidates,
          }
        }

        if (candidates.length === 1)
          return {
            status: "resolved" as const,
            source: "unique" as const,
            environment: candidates[0]!.environment,
            candidates,
          }
        if (candidates.length === 0)
          return {
            status: "missing" as const,
            source: "none" as const,
            candidates,
            message: `No environment configures "${input.integration}"`,
          }
        return {
          status: "ambiguous" as const,
          source: "none" as const,
          candidates,
          message: `Choose an environment for "${input.integration}"`,
        }
      })

    const grant = (input: Environment.GrantInput): Effect.Effect<Environment.GrantEntry, Failure> =>
      Effect.gen(function* () {
        const environmentFailure = validEnvironment(input.environment)
        if (environmentFailure) return yield* environmentFailure
        if (input.decision === "allow" && input.scope === "project" && !input.projectID)
          return yield* new Failure("invalid_scope", "A project grant requires a project", "projectID")
        const now = Date.now()
        if (input.expiresAt !== undefined && input.expiresAt <= now)
          return yield* new Failure("invalid_value", "The grant expiry must be in the future", "expiresAt")
        const row = yield* db
          .insert(EnvironmentAccessGrantTable)
          .values({
            id: `envg_${crypto.randomUUID()}`,
            project_id: input.projectID ?? "",
            environment: input.environment,
            integration: input.integration,
            variable_id: input.variableID ?? "",
            operation: input.operation,
            decision: input.decision,
            scope: input.scope,
            execution_id: input.executionID ?? "",
            expires_at: input.expiresAt ?? null,
            time_created: now,
            time_updated: now,
          })
          .returning()
          .get()
          .pipe(Effect.orDie)
        return fromGrant(row)
      })

    const grants = (input?: Environment.GrantListInput): Effect.Effect<ReadonlyArray<Environment.GrantEntry>> =>
      db
        .select()
        .from(EnvironmentAccessGrantTable)
        .all()
        .pipe(
          Effect.orDie,
          Effect.map((all) =>
            all
              .filter((row) => (input?.projectID ? row.project_id === input.projectID || row.project_id === "" : true))
              .toSorted((left, right) => right.time_created - left.time_created)
              .map(fromGrant),
          ),
        )

    const revokeGrant = (id: string): Effect.Effect<void, Failure> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(EnvironmentAccessGrantTable)
          .where(eq(EnvironmentAccessGrantTable.id, id))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* new Failure("not_found", "Grant not found", "grantID")
        yield* db.delete(EnvironmentAccessGrantTable).where(eq(EnvironmentAccessGrantTable.id, id)).run().pipe(Effect.orDie)
      })

    const authorize = (input: Environment.GrantAuthorizationInput): Effect.Effect<Environment.GrantAuthorization> =>
      Effect.gen(function* () {
        const now = Date.now()
        const all = yield* db.select().from(EnvironmentAccessGrantTable).all().pipe(Effect.orDie)
        const matching = all
          .filter(
            (row) =>
              row.integration === input.integration &&
              row.environment === input.environment &&
              row.operation === input.operation &&
              (row.project_id === "" || row.project_id === (input.projectID ?? "")) &&
              (row.variable_id === "" || row.variable_id === (input.variableID ?? "")) &&
              (row.expires_at === null || row.expires_at > now) &&
              (row.scope !== "session" || row.execution_id === "" || row.execution_id === (input.executionID ?? "")),
          )
          .toSorted((left, right) => right.time_created - left.time_created)
        const grant = matching[0]
        if (!grant) return { allowed: false, decision: "ask" as const }
        if (grant.decision === "allow" && grant.scope === "once")
          yield* db
            .delete(EnvironmentAccessGrantTable)
            .where(eq(EnvironmentAccessGrantTable.id, grant.id))
            .run()
            .pipe(Effect.orDie)
        return {
          allowed: grant.decision === "allow",
          decision: grant.decision,
          grantID: grant.id,
        }
      })

    const resolveIntegration = (
      input: Environment.IntegrationResolveInput,
    ): Effect.Effect<Environment.IntegrationResolveOutput, Failure> =>
      Effect.gen(function* () {
        const resolution = yield* resolveEnvironment({
          projectID: input.projectID,
          integration: input.integration,
          environment: input.environment,
        })
        if (resolution.status === "ambiguous")
          return yield* new Failure("ambiguous_environment", resolution.message ?? "Choose an environment", "environment")
        if (resolution.status === "missing" || !resolution.environment)
          return yield* new Failure("missing_environment", resolution.message ?? "No environment configuration", "environment")
        const authorization = yield* authorize({
          projectID: input.projectID,
          environment: resolution.environment,
          integration: input.integration,
          operation: "use",
          executionID: input.executionID,
        })
        if (!authorization.allowed) {
          const requested = new Set(input.keys)
          const integrationRows = yield* rows()
          for (const row of integrationRows.filter(
            (item) =>
              item.profile === resolution.environment &&
              item.integration === input.integration &&
              requested.has(item.key) &&
              item.is_secret,
          ))
            yield* audit({
              variableID: row.id,
              projectID: row.project_id,
              operation: "use",
              decision: "denied",
              integrationID: input.integration,
            })
          return yield* new Failure(
            "unauthorized",
            authorization.decision === "ask"
              ? `Approval is required to use "${input.integration}" in "${resolution.environment}"`
              : `Access to "${input.integration}" in "${resolution.environment}" is denied`,
            "integration",
          )
        }
        const resolved = yield* resolve({
          projectID: input.projectID,
          environment: resolution.environment,
          integration: input.integration,
          keys: input.keys,
        })
        return {
          environment: resolution.environment,
          source: resolution.source,
          values: resolved.values,
          missing: resolved.missing,
        }
      })

    const validateIntegrationRequirements = (
      input: Environment.IntegrationRequirementsInput,
    ): Effect.Effect<Environment.IntegrationRequirementsOutput> =>
      Effect.gen(function* () {
        const resolution = yield* resolveEnvironment({
          projectID: input.projectID,
          integration: input.integration,
          environment: input.environment,
        })
        if (resolution.status !== "resolved" || !resolution.environment)
          return {
            ok: false,
            status: resolution.status,
            missing: input.keys,
            candidates: resolution.candidates,
            message: resolution.message,
          }
        const checked = yield* requirements({
          projectID: input.projectID,
          environment: resolution.environment,
          integration: input.integration,
          required: input.keys,
          optional: [],
        })
        return {
          ok: checked.ok,
          status: "resolved" as const,
          environment: resolution.environment,
          missing: checked.missing,
          candidates: resolution.candidates,
          message: checked.ok ? undefined : `Missing required variables: ${checked.missing.join(", ")}`,
        }
      })

    return Service.of({
      list,
      get,
      create,
      update,
      remove,
      reveal,
      resolve,
      requirements,
      exportVariables,
      importVariables,
      options,
      defaults,
      setDefaults,
      resolveEnvironment,
      resolveIntegration,
      validateIntegrationRequirements,
      grant,
      grants,
      revokeGrant,
      authorize,
    })
  }),
)

function fromGrant(row: typeof EnvironmentAccessGrantTable.$inferSelect): Environment.GrantEntry {
  return {
    id: row.id,
    projectID: row.project_id ? ProjectV2ID.ascending(row.project_id) : undefined,
    environment: row.environment,
    integration: row.integration,
    variableID: row.variable_id ? (row.variable_id as Environment.ID) : undefined,
    operation: row.operation,
    decision: row.decision,
    scope: row.scope,
    executionID: row.execution_id || undefined,
    expiresAt: row.expires_at ?? undefined,
    time: { created: row.time_created, updated: row.time_updated },
  }
}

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
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*)$/.exec(trimmed)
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
        type:
          typeof record.type === "string" && allTypes.has(record.type as Environment.VariableType)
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
