export * as Credential from "./credential.js"

import { asc, desc, eq, sql } from "drizzle-orm"
import { Cause, Context, Effect, Layer, Option, Schema } from "effect"
import { Credential } from "@openbots/schema/credential"
import { CredentialLegacy } from "@openbots/schema/credential-legacy"
import { Integration } from "@openbots/schema/integration"
import { Database } from "./database/database.js"
import { Bus } from "./bus.js"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { CredentialTable } from "./credential/sql.js"
import { CredentialEnvelope } from "./credential/envelope.js"
import { CredentialKeyStore } from "./credential/keystore.js"
import { CredentialMigration } from "./credential/migration.js"
import { SecretScrub } from "./secret-scrub.js"
import { ErrorSummary } from "./util/error-summary.js"

export const ID = Credential.ID
export type ID = Credential.ID

export const OAuth = Credential.OAuth
export type OAuth = Credential.OAuth

export const Key = Credential.Key
export type Key = Credential.Key

export const External = Credential.External
export type External = Credential.External

export const Value = Credential.Value
export type Value = Credential.Value

export const Event = Credential.Event

export class Info extends Schema.Class<Info>("Credential.Info")({
  id: ID,
  integrationID: Integration.ID,
  label: Schema.String,
  value: Value,
}) {}

/** A stored credential could not be opened. It fails the read instead of yielding an empty value. */
export class StorageError extends Error {
  readonly _tag = "CredentialStorageError"
  constructor(readonly credentialID: ID, cause: unknown) {
    super(`credential ${credentialID} could not be read: ${cause instanceof Error ? cause.message : "unknown error"}`)
    this.name = "CredentialStorageError"
  }
}

export interface Interface {
  /** Returns every stored credential. */
  readonly all: () => Effect.Effect<Info[]>
  /** Returns stored credentials belonging to one integration. */
  readonly list: (integrationID: Integration.ID) => Effect.Effect<Info[]>
  /** Returns one stored credential by ID. */
  readonly get: (id: ID) => Effect.Effect<Info | undefined>
  /**
   * Creates a credential for an integration and returns the new record. The new credential becomes the
   * integration's selection unless `activate` is false and the integration already has a credential.
   */
  readonly create: (input: {
    readonly id?: ID
    readonly integrationID: Integration.ID
    readonly value: Value
    readonly label?: string
    readonly activate?: boolean
  }) => Effect.Effect<Info>
  /** Selects a stored credential for its integration. */
  readonly activate: (id: ID) => Effect.Effect<void>
  /** Updates the label or secret value of a stored credential. */
  readonly update: (id: ID, updates: Partial<Pick<Info, "label" | "value">>) => Effect.Effect<void>
  /** Removes a stored credential. */
  readonly remove: (id: ID) => Effect.Effect<void>
  /** Every distinct secret the store holds, for scrubbing output that might echo one. */
  readonly secrets: () => Effect.Effect<string[]>
  /** Encrypts any row still holding a plaintext value. Safe to call repeatedly. */
  readonly migrate: () => Effect.Effect<CredentialMigration.Result>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Credential") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const bus = yield* Bus.Service
    const keys = yield* CredentialKeyStore.Service
    // Rows written before v2.1 may carry the old key credential shape.
    const decode = Schema.decodeUnknownOption(CredentialLegacy.Value)
    let secrets: string[] | undefined

    const seal = (input: { id: ID; integrationID: Integration.ID; value: Value }) =>
      Effect.gen(function* () {
        const { key, keyId } = yield* keys.key().pipe(Effect.orDie)
        return CredentialEnvelope.seal({
          key,
          keyId,
          plaintext: JSON.stringify(input.value),
          aad: CredentialEnvelope.aad(input),
        })
      })

    /**
     * One row's value, decrypted when it is an envelope. A value that cannot be opened becomes a
     * defect on purpose: returning nothing would look like a credential that was never stored, and
     * returning a partial value would hand the caller a credential the store could not verify.
     */
    const readValue = (row: typeof CredentialTable.$inferSelect): Effect.Effect<unknown> =>
      Effect.gen(function* () {
        const envelope = CredentialEnvelope.parse(row.value)
        if (!envelope) return row.value
        const { key, keyId } = yield* keys.key().pipe(Effect.orDie)
        return yield* Effect.try({
          try: () =>
            JSON.parse(
              CredentialEnvelope.open({
                key,
                keyId,
                envelope,
                aad: CredentialEnvelope.aad({ id: row.id, integrationID: row.integration_id! }),
              }),
            ),
          catch: (cause) => new StorageError(row.id, cause),
        }).pipe(Effect.orDie)
      })

    const stored = (row: typeof CredentialTable.$inferSelect) =>
      Effect.gen(function* () {
        if (!row.integration_id) return undefined
        const value = Option.getOrUndefined(decode(yield* readValue(row)))
        if (!value) return undefined
        return new Info({ id: row.id, integrationID: row.integration_id, label: row.label, value })
      })

    const summarize = (cause: Cause.Cause<unknown>) =>
      ErrorSummary.from(Cause.squash(cause)).map((error) => ({
        ...error,
        message: error.message === undefined ? undefined : SecretScrub.text(error.message, secrets),
      }))

    const storedRows = (rows: ReadonlyArray<typeof CredentialTable.$inferSelect>) =>
      Effect.forEach(rows, (row) =>
        stored(row).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("credential excluded from listing because it could not be read", {
              credentialID: row.id,
              errors: summarize(cause),
            }).pipe(Effect.as(undefined)),
          ),
        ),
      ).pipe(Effect.map((items) => items.filter((item): item is Info => item !== undefined)))

    const store: CredentialMigration.Store = {
      rows: () =>
        db
          .select({ id: CredentialTable.id, integrationID: CredentialTable.integration_id, value: CredentialTable.value })
          .from(CredentialTable)
          .all()
          .pipe(
            Effect.orDie,
            Effect.map((rows) =>
              rows.flatMap((row) =>
                row.integrationID ? [{ id: row.id, integrationID: row.integrationID, value: row.value }] : [],
              ),
            ),
          ),
      replace: (input) =>
        db
          .update(CredentialTable)
          .set({
            value: input.next as Credential.Value | CredentialEnvelope.Envelope,
            time_updated: Date.now(),
          })
          .where(sql`${CredentialTable.id} = ${input.id} AND ${CredentialTable.value} = ${JSON.stringify(input.previous)}`)
          .returning({ id: CredentialTable.id })
          .all()
          .pipe(
            Effect.orDie,
            Effect.map((rows) => rows.length),
          ),
    }

    const migrate = Effect.fn("Credential.migrate")(function* () {
      return yield* CredentialMigration.run({ store, keys })
    })

    // Encrypting legacy rows happens while the service is built: a plaintext row must not stay readable
    // for however long a lazily started migration would take. A failure leaves the rows alone, so the
    // next construction retries instead of destroying them. The migration reaches the key store only
    // when a plaintext row actually needs sealing, which a database that has already been migrated
    // never does.
    yield* migrate().pipe(Effect.ignore)
    // The key itself is deliberately not loaded here. Its store can prompt or block (the macOS
    // Keychain raises a system dialog when it has no default keychain), and the server has to become
    // ready and open its window regardless. `seal` and `readValue` load it on first use, so a machine
    // that never stores or reads a credential never contacts the platform store at all.

    return Service.of({
      all: Effect.fn("Credential.all")(function* () {
        return yield* db
          .select()
          .from(CredentialTable)
          .orderBy(asc(CredentialTable.active), asc(CredentialTable.time_created), asc(CredentialTable.id))
          .all()
          .pipe(Effect.orDie, Effect.flatMap(storedRows))
      }),
      list: Effect.fn("Credential.list")(function* (integrationID) {
        return yield* db
          .select()
          .from(CredentialTable)
          .where(eq(CredentialTable.integration_id, integrationID))
          .orderBy(asc(CredentialTable.active), asc(CredentialTable.time_created), asc(CredentialTable.id))
          .all()
          .pipe(Effect.orDie, Effect.flatMap(storedRows))
      }),
      get: Effect.fn("Credential.get")(function* (id) {
        const row = yield* db.select().from(CredentialTable).where(eq(CredentialTable.id, id)).get().pipe(Effect.orDie)
        return row ? yield* stored(row) : undefined
      }),
      create: Effect.fn("Credential.create")(function* (input) {
        const credential = new Info({
          id: input.id ?? ID.create(),
          integrationID: input.integrationID,
          label: input.label ?? "default",
          value: input.value,
        })
        const sealed = yield* seal({
          id: credential.id,
          integrationID: credential.integrationID,
          value: credential.value,
        })
        const activated = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const current = yield* tx
                .select({ id: CredentialTable.id, active: CredentialTable.active })
                .from(CredentialTable)
                .where(eq(CredentialTable.integration_id, credential.integrationID))
                .orderBy(desc(CredentialTable.active), desc(CredentialTable.time_created), desc(CredentialTable.id))
                .get()
              const activate = input.activate !== false || !current
              if (activate)
                yield* tx
                  .update(CredentialTable)
                  .set({ active: false })
                  .where(eq(CredentialTable.integration_id, credential.integrationID))
                  .run()
              // Legacy rows have no active flag and the newest one is selected, so pin it before inserting a newer row.
              if (!activate && current && !current.active)
                yield* tx.update(CredentialTable).set({ active: true }).where(eq(CredentialTable.id, current.id)).run()
              yield* tx
                .insert(CredentialTable)
                .values({
                  id: credential.id,
                  integration_id: credential.integrationID,
                  label: credential.label,
                  value: sealed,
                  active: activate,
                })
                .run()
              return activate
            }),
          )
          .pipe(
            Effect.onError((cause) =>
              Effect.logError("credential create failed", {
                credentialID: credential.id,
                integrationID: credential.integrationID,
                errors: summarize(cause),
              }),
            ),
            Effect.orDie,
          )
        secrets = undefined
        yield* Effect.logInfo("credential created", {
          credentialID: credential.id,
          integrationID: credential.integrationID,
          type: credential.value.type,
          active: activated,
        })
        yield* bus.publish(Event.Updated, {}, { global: true })
        if (activated)
          yield* bus.publish(
            Event.Switched,
            { integrationID: credential.integrationID, credentialID: credential.id },
            { global: true },
          )
        return credential
      }),
      activate: Effect.fn("Credential.activate")(function* (id) {
        const integrationID = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const credential = yield* tx.select().from(CredentialTable).where(eq(CredentialTable.id, id)).get()
              if (!credential?.integration_id) return
              const active = yield* tx
                .select({ id: CredentialTable.id })
                .from(CredentialTable)
                .where(eq(CredentialTable.integration_id, credential.integration_id))
                .orderBy(desc(CredentialTable.active), desc(CredentialTable.time_created), desc(CredentialTable.id))
                .get()
              if (active?.id === id) return credential.integration_id
              yield* tx
                .update(CredentialTable)
                .set({ active: false })
                .where(eq(CredentialTable.integration_id, credential.integration_id))
                .run()
              yield* tx.update(CredentialTable).set({ active: true }).where(eq(CredentialTable.id, id)).run()
              return credential.integration_id
            }),
          )
          .pipe(
            Effect.onError((cause) =>
              Effect.logError("credential activate failed", {
                credentialID: id,
                errors: summarize(cause),
              }),
            ),
            Effect.orDie,
          )
        if (integrationID) {
          yield* Effect.logInfo("credential activated", { integrationID, credentialID: id })
          yield* bus.publish(Event.Switched, { integrationID, credentialID: id }, { global: true })
        }
      }),
      update: Effect.fn("Credential.update")(function* (id, updates) {
        if (updates.label === undefined && updates.value === undefined) return
        const credential = yield* db
          .select({ integrationID: CredentialTable.integration_id, label: CredentialTable.label })
          .from(CredentialTable)
          .where(eq(CredentialTable.id, id))
          .get()
          .pipe(
            Effect.onError((cause) =>
              Effect.logError("credential update lookup failed", {
                credentialID: id,
                errors: summarize(cause),
              }),
            ),
            Effect.orDie,
          )
        if (!credential?.integrationID) {
          yield* Effect.logWarning("credential update skipped", { credentialID: id, reason: "credential_missing" })
          return
        }
        if (updates.label === credential.label && updates.value === undefined) return
        const sealed =
          updates.value === undefined
            ? undefined
            : yield* seal({ id, integrationID: credential.integrationID, value: updates.value })
        const updated = yield* db
          .update(CredentialTable)
          .set({ label: updates.label, value: sealed })
          .where(eq(CredentialTable.id, id))
          .returning({ id: CredentialTable.id })
          .get()
          .pipe(
            Effect.onError((cause) =>
              Effect.logError("credential update failed", {
                credentialID: id,
                integrationID: credential.integrationID,
                errors: summarize(cause),
              }),
            ),
            Effect.orDie,
          )
        if (!updated) {
          yield* Effect.logWarning("credential update skipped", { credentialID: id, reason: "credential_removed" })
          return
        }
        secrets = undefined
        yield* Effect.logInfo("credential updated", {
          credentialID: id,
          integrationID: credential.integrationID,
          valueChanged: updates.value !== undefined,
          labelChanged: updates.label !== undefined && updates.label !== credential.label,
        })
        if (updates.label !== undefined && updates.label !== credential.label)
          yield* bus.publish(Event.Updated, {}, { global: true })
      }),
      remove: Effect.fn("Credential.remove")(function* (id) {
        const removed = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const credential = yield* tx.select().from(CredentialTable).where(eq(CredentialTable.id, id)).get()
              if (!credential) return
              const active = credential.integration_id
                ? yield* tx
                    .select({ id: CredentialTable.id })
                    .from(CredentialTable)
                    .where(eq(CredentialTable.integration_id, credential.integration_id))
                    .orderBy(desc(CredentialTable.active), desc(CredentialTable.time_created), desc(CredentialTable.id))
                    .get()
                : undefined
              yield* tx.delete(CredentialTable).where(eq(CredentialTable.id, id)).run()
              if (!credential.integration_id || active?.id !== id)
                return { switched: false as const, integrationID: credential.integration_id }
              const replacement = yield* tx
                .select({ id: CredentialTable.id })
                .from(CredentialTable)
                .where(eq(CredentialTable.integration_id, credential.integration_id))
                .orderBy(desc(CredentialTable.time_created), desc(CredentialTable.id))
                .get()
              if (replacement) {
                yield* tx
                  .update(CredentialTable)
                  .set({ active: false })
                  .where(eq(CredentialTable.integration_id, credential.integration_id))
                  .run()
                yield* tx
                  .update(CredentialTable)
                  .set({ active: true })
                  .where(eq(CredentialTable.id, replacement.id))
                  .run()
              }
              return {
                switched: true as const,
                integrationID: credential.integration_id,
                credentialID: replacement?.id ?? null,
              }
            }),
          )
          .pipe(
            Effect.onError((cause) =>
              Effect.logError("credential remove failed", {
                credentialID: id,
                errors: summarize(cause),
              }),
            ),
            Effect.orDie,
          )
        if (!removed) return
        secrets = undefined
        yield* Effect.logInfo("credential removed", {
          credentialID: id,
          integrationID: removed.integrationID,
          active: removed.switched,
          ...(removed.switched ? { replacementID: removed.credentialID } : {}),
        })
        yield* bus.publish(Event.Updated, {}, { global: true })
        if (removed.switched)
          yield* bus.publish(
            Event.Switched,
            { integrationID: removed.integrationID, credentialID: removed.credentialID },
            { global: true },
          )
      }),
      secrets: Effect.fn("Credential.secrets")(function* () {
        if (secrets) return secrets
        const items = yield* db
          .select()
          .from(CredentialTable)
          .all()
          .pipe(Effect.orDie, Effect.flatMap(storedRows))
        secrets = Array.from(
          new Set(
            items.flatMap((item) => {
              if (item.value.type === "key") return [item.value.key]
              if (item.value.type === "oauth") return [item.value.access, item.value.refresh]
              return []
            }),
          ),
        ).filter((secret) => secret.length >= 8)
        return secrets
      }),
      migrate: () => migrate(),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, Bus.node, CredentialKeyStore.node] })
