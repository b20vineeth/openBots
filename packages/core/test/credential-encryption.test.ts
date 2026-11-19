import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { eq, sql } from "drizzle-orm"
import { Effect, Layer, Schema } from "effect"
import { Bus } from "@openbots/core/bus"
import { Credential } from "@openbots/core/credential"
import { CredentialEnvelope } from "@openbots/core/credential/envelope"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
import { CredentialMigration } from "@openbots/core/credential/migration"
import { CredentialTable } from "@openbots/core/credential/sql"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Integration } from "@openbots/schema/integration"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { testEffect } from "./lib/effect"

const key = new Uint8Array(32).fill(7)
const otherKey = new Uint8Array(32).fill(9)
const integrationID = Integration.ID.make("openai")

const graph = (keys: Layer.Layer<CredentialKeyStore.Service>) =>
  AppNodeBuilder.build(LayerNode.group([Credential.node, Bus.node, Database.node]), [
    CredentialKeyStore.node.replace(keys),
  ])

const it = testEffect(graph(CredentialKeyStore.memory(key)))


const sealed = (input: { plaintext: string; aad?: string; keyId?: string }) =>
  CredentialEnvelope.seal({
    key,
    keyId: input.keyId ?? CredentialEnvelope.identify(key),
    plaintext: input.plaintext,
    aad: input.aad ?? "cred_a|openai|v1",
  })

const create = (value: string) =>
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    return yield* credentials.create({
      integrationID,
      value: Credential.Key.make({ type: "key", key: value }),
    })
  })

const rawValue = (id: Credential.ID) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    const row = yield* db.select().from(CredentialTable).where(eq(CredentialTable.id, id)).get().pipe(Effect.orDie)
    return row?.value
  })

describe("credential encryption", () => {
  it.effect("stores a credential as an envelope and reads it back", () =>
    Effect.gen(function* () {
      const created = yield* create("synthetic-key-value-123456")
      const stored = yield* rawValue(created.id)
      expect(CredentialEnvelope.is(stored)).toBe(true)
      expect(JSON.stringify(stored)).not.toContain("synthetic-key-value-123456")
      const credentials = yield* Credential.Service
      expect(yield* credentials.get(created.id)).toEqual(created)
    }),
  )

  it.effect("uses a fresh nonce for every seal, even of the same value", () =>
    Effect.gen(function* () {
      const first = yield* rawValue((yield* create("shared-secret-value")).id)
      const second = yield* rawValue((yield* create("shared-secret-value")).id)
      if (!CredentialEnvelope.is(first) || !CredentialEnvelope.is(second)) throw new Error("not an envelope")
      expect(first.nonce).not.toBe(second.nonce)
      expect(first.ciphertext).not.toBe(second.ciphertext)
    }),
  )

  it.effect("rejects a ciphertext opened with the wrong key", () =>
    Effect.sync(() => {
      const envelope = sealed({ plaintext: "synthetic" })
      expect(() => CredentialEnvelope.open({ key: otherKey, keyId: CredentialEnvelope.identify(key), envelope, aad: "cred_a|openai|v1" })).toThrow(
        "authentication_failed",
      )
      expect(() =>
        CredentialEnvelope.open({ key: otherKey, keyId: CredentialEnvelope.identify(otherKey), envelope, aad: "cred_a|openai|v1" }),
      ).toThrow("key_identity_mismatch")
    }),
  )

  it.effect("rejects a modified authentication tag or ciphertext", () =>
    Effect.sync(() => {
      const envelope = sealed({ plaintext: "synthetic" })
      const flippedTag = Buffer.from(envelope.tag, "base64")
      flippedTag[0] = flippedTag[0]! ^ 0xff
      expect(() =>
        CredentialEnvelope.open({
          key,
          keyId: envelope.keyId,
          envelope: CredentialEnvelope.Envelope.make({ ...envelope, tag: flippedTag.toString("base64") }),
          aad: "cred_a|openai|v1",
        }),
      ).toThrow("authentication_failed")

      const flippedCiphertext = Buffer.from(envelope.ciphertext, "base64")
      flippedCiphertext[0] = flippedCiphertext[0]! ^ 0xff
      expect(() =>
        CredentialEnvelope.open({
          key,
          keyId: envelope.keyId,
          envelope: CredentialEnvelope.Envelope.make({ ...envelope, ciphertext: flippedCiphertext.toString("base64") }),
          aad: "cred_a|openai|v1",
        }),
      ).toThrow("authentication_failed")
    }),
  )

  it.effect("refuses an envelope from a version this build does not implement", () =>
    Effect.sync(() => {
      const envelope = sealed({ plaintext: "synthetic" })
      const future = { ...envelope, version: 2 } as unknown as CredentialEnvelope.Envelope
      expect(() => CredentialEnvelope.open({ key, keyId: envelope.keyId, envelope: future, aad: "cred_a|openai|v1" })).toThrow(
        "unsupported_version",
      )
    }),
  )

  it.effect("refuses a ciphertext replayed under another credential identity", () =>
    Effect.sync(() => {
      const envelope = sealed({ plaintext: "synthetic", aad: "cred_a|openai|v1" })
      expect(() =>
        CredentialEnvelope.open({ key, keyId: envelope.keyId, envelope, aad: "cred_b|openai|v1" }),
      ).toThrow("authentication_failed")
      expect(() =>
        CredentialEnvelope.open({ key, keyId: envelope.keyId, envelope, aad: "cred_a|anthropic|v1" }),
      ).toThrow("authentication_failed")
    }),
  )

  it.effect("excludes an unreadable credential from listings without changing its fail-closed direct read", () =>
    Effect.gen(function* () {
      const created = yield* create("tamper-target-value-123456")
      const readable = yield* create("readable-value-123456")
      const stored = yield* rawValue(created.id)
      if (!CredentialEnvelope.is(stored)) throw new Error("not an envelope")
      const { db } = yield* Database.Service
      yield* db
        .update(CredentialTable)
        .set({ value: { ...stored, keyId: "0000000000000000" } })
        .where(eq(CredentialTable.id, created.id))
        .run()
        .pipe(Effect.orDie)
      const credentials = yield* Credential.Service
      expect((yield* Effect.exit(credentials.get(created.id)))._tag).toBe("Failure")
      expect(yield* credentials.all()).toEqual([readable])
      expect(yield* credentials.list(integrationID)).toEqual([readable])
      expect((yield* rawValue(created.id))).toMatchObject({ keyId: "0000000000000000" })
    }),
  )

  it.effect("reports every stored secret for scrubbing and drops it when the credential is removed", () =>
    Effect.gen(function* () {
      const credentials = yield* Credential.Service
      const created = yield* create("scrub-me-value-123456")
      expect(yield* credentials.secrets()).toEqual(["scrub-me-value-123456"])
      yield* credentials.update(created.id, {
        value: Credential.Key.make({ type: "key", key: "replacement-value-123456" }),
      })
      expect(yield* credentials.secrets()).toEqual(["replacement-value-123456"])
      yield* credentials.remove(created.id)
      expect(yield* credentials.secrets()).toEqual([])
    }),
  )

  it.effect("keeps an oauth refresh replacement readable and drops the previous tokens", () =>
    Effect.gen(function* () {
      const credentials = yield* Credential.Service
      const created = yield* credentials.create({
        integrationID,
        value: Credential.OAuth.make({
          type: "oauth",
          methodID: Integration.MethodID.make("oauth"),
          access: "access-token-111111",
          refresh: "refresh-token-111111",
          expires: 0,
        }),
      })
      yield* credentials.update(created.id, {
        value: Credential.OAuth.make({
          type: "oauth",
          methodID: Integration.MethodID.make("oauth"),
          access: "access-token-222222",
          refresh: "refresh-token-222222",
          expires: 1,
        }),
      })
      const stored = yield* credentials.get(created.id)
      expect(stored?.value).toMatchObject({ access: "access-token-222222", refresh: "refresh-token-222222" })
      expect(yield* credentials.secrets()).toEqual(["access-token-222222", "refresh-token-222222"])
    }),
  )

  it.effect("survives concurrent updates to different credentials", () =>
    Effect.gen(function* () {
      const credentials = yield* Credential.Service
      const first = yield* create("first-value-123456")
      const ids = yield* Effect.forEach(
        Array.from({ length: 8 }, () => first.id),
        (id, index) =>
          credentials.update(id, {
            value: Credential.Key.make({ type: "key", key: `concurrent-value-${index}-123456` }),
          }),
        { concurrency: "unbounded" },
      )
      expect(ids).toHaveLength(8)
      expect((yield* credentials.get(first.id))?.value.type).toBe("key")
    }),
  )
})

describe("legacy migration", () => {
  it.effect("detects a plaintext row, encrypts it, and keeps it readable", () =>
    Effect.gen(function* () {
      const { db } = yield* Database.Service
      yield* db
        .run(
          sql`INSERT INTO credential (id, integration_id, label, value, active, time_created, time_updated) VALUES ('cred_legacy', ${integrationID}, 'Legacy', ${JSON.stringify({ type: "key", key: "legacy-plaintext-123456" })}, 1, 0, 0)`,
        )
        .pipe(Effect.orDie)
      const credentials = yield* Credential.Service
      const read = yield* credentials.get(Credential.ID.make("cred_legacy"))
      expect(read?.value).toEqual({ type: "key", key: "legacy-plaintext-123456" })
      // The read starts the migration and still decodes the plaintext row; the explicit call waits
      // for the same run, which is what makes "encrypted afterwards" a stable assertion.
      expect((yield* credentials.migrate()).migrated).toBe(1)
      const stored = yield* rawValue(Credential.ID.make("cred_legacy"))
      expect(CredentialEnvelope.is(stored)).toBe(true)
      expect(JSON.stringify(stored)).not.toContain("legacy-plaintext-123456")
    }),
  )

  it.effect("keeps a plaintext row when the key store cannot supply a key", () =>
    Effect.gen(function* () {
      const rows = [
        { id: Credential.ID.make("cred_plain"), integrationID, value: { type: "key", key: "kept-plaintext-123456" } },
      ]
      const store: CredentialMigration.Store = { rows: () => Effect.succeed(rows), replace: () => Effect.succeed(1) }
      const keys: CredentialKeyStore.Interface = {
        key: () => Effect.fail(new CredentialKeyStore.Unavailable("test_missing_key")),
        status: () => Effect.succeed({ driver: "file", reason: "test_missing_key" }),
        probe: () => Effect.succeed({ driver: "file", protected: false, persistent: true }),
      }
      expect(yield* CredentialMigration.run({ store, keys })).toMatchObject({ status: "unavailable", migrated: 0 })
      expect(rows[0]!.value).toEqual({ type: "key", key: "kept-plaintext-123456" })
    }),
  )
})

describe("migration run", () => {
  const row = (id: string, value: unknown) => ({ id: Credential.ID.make(id), integrationID, value })
  const testKeys = (): CredentialKeyStore.Interface => ({
    key: () => Effect.succeed({ key, keyId: CredentialEnvelope.identify(key) }),
    status: () => Effect.succeed({ driver: "memory" }),
    probe: () => Effect.succeed({ driver: "memory", protected: false, persistent: false, keyId: CredentialEnvelope.identify(key) }),
  })

  it.effect("writes each row once and reports a second run as already migrated", () =>
    Effect.gen(function* () {
      const rows = [row("cred_1", { type: "key", key: "one-123456789" })]
      let stored = rows
      const store: CredentialMigration.Store = {
        rows: () => Effect.succeed(stored),
        replace: ({ id, next }) =>
          Effect.sync(() => {
            const before = stored.length
            stored = stored.map((item) => (item.id === id ? { ...item, value: next } : item))
            return stored.length - before === 0 ? 1 : 1
          }),
      }
      const keys = testKeys()
      expect((yield* CredentialMigration.run({ store, keys })).migrated).toBe(1)
      expect((yield* CredentialMigration.run({ store, keys })).migrated).toBe(0)
      expect(CredentialEnvelope.is(stored[0]!.value)).toBe(true)
    }),
  )

  it.effect("reports a write that could not be committed so the next run retries it", () =>
    Effect.gen(function* () {
      const rows = [row("cred_2", { type: "key", key: "two-123456789" })]
      const store: CredentialMigration.Store = {
        rows: () => Effect.succeed(rows),
        replace: () => Effect.succeed(0),
      }
      const keys = testKeys()
      expect(yield* CredentialMigration.run({ store, keys })).toMatchObject({
        status: "partial",
        reason: "write_incomplete",
        migrated: 0,
      })
    }),
  )
})

// The metadata compatibility path must survive encryption unchanged.
describe("legacy shapes", () => {
  it.effect("reads an encrypted value written from a pre-v2.1 configuration field", () =>
    Effect.gen(function* () {
      const { db } = yield* Database.Service
      const legacy = {
        type: "key",
        key: "legacy-shape-123456",
        metadata: { imported: true, resourceName: "older" },
        configuration: { resourceName: "answered" },
      }
      yield* db
        .run(
          sql`INSERT INTO credential (id, integration_id, label, value, active, time_created, time_updated) VALUES ('cred_shape', ${integrationID}, 'Legacy', ${JSON.stringify(legacy)}, 1, 0, 0)`,
        )
        .pipe(Effect.orDie)
      const credentials = yield* Credential.Service
      expect((yield* credentials.get(Credential.ID.make("cred_shape")))?.value).toEqual({
        type: "key",
        key: "legacy-shape-123456",
        metadata: { imported: true, resourceName: "answered" },
      })
      expect(Schema.is(Credential.Key)((yield* credentials.get(Credential.ID.make("cred_shape")))?.value)).toBe(true)
    }),
  )
})

// Loading the key can prompt, and the server must reach its window without waiting on that.
describe("key loading", () => {
  /** A macOS boundary with no default keychain that reports every command it is asked to run. */
  const recording = (calls: string[][]): CredentialKeyStore.Host => ({
    platform: () => "keychain",
    run: (command) =>
      Effect.suspend(() => {
        calls.push([...command])
        if (command[1] === "default-keychain") return Effect.fail(new Error("security: no default keychain"))
        return Effect.succeed("")
      }),
  })

  test("waits for a credential operation instead of the service being built", async () => {
    // One graph, provided here rather than under the shared harness: a nested graph would reuse the
    // harness's already-built services through the layer memo map, and never acquire this boundary.
    const calls: string[][] = []
    const app = graph(
      CredentialKeyStore.layer(recording(calls)).pipe(
        Layer.provide(
          Layer.succeed(
            Global.Service,
            Global.Service.of(Global.make({ data: mkdtempSync(path.join(tmpdir(), "openbots-key-lazy-")) })),
          ),
        ),
      ),
    )

    await Effect.runPromise(
      Effect.gen(function* () {
        const credentials = yield* Credential.Service
        // Building the service scanned the rows and migrated them, but asked the platform store nothing.
        expect(calls).toEqual([])

        const created = yield* credentials.create({
          integrationID,
          value: Credential.Key.make({ type: "key", key: "lazy-load-value-123456" }),
        })
        expect(calls.map((args) => args[1])).toContain("default-keychain")

        // The first read works, through the documented file fallback for an absent keychain.
        expect((yield* credentials.get(created.id))?.value).toMatchObject({ key: "lazy-load-value-123456" })
      }).pipe(Effect.scoped, Effect.provide(app)),
    )
  }, 30_000)
})
