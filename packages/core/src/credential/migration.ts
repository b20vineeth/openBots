export * as CredentialMigration from "./migration.js"

import { Effect } from "effect"
import { Credential } from "@openbots/schema/credential"
import { Integration } from "@openbots/schema/integration"
import { CredentialEnvelope } from "./envelope.js"
import { CredentialKeyStore } from "./keystore.js"

export interface Row {
  readonly id: Credential.ID
  readonly integrationID: Integration.ID
  readonly value: unknown
}

export interface Store {
  readonly rows: () => Effect.Effect<ReadonlyArray<Row>>
  /** Replaces one row only while it still holds `previous`, and reports how many rows changed. */
  readonly replace: (input: { id: Credential.ID; previous: unknown; next: unknown }) => Effect.Effect<number>
}

export interface Result {
  readonly status: "complete" | "unavailable" | "partial"
  readonly migrated: number
  readonly total: number
  readonly reason?: string
}

/**
 * Encrypts every credential row still holding a plaintext value.
 *
 * Each row is sealed, reopened, and compared before it is written, so a key that cannot reproduce
 * its own ciphertext leaves the plaintext row untouched instead of replacing it with an unreadable
 * one. Rows are written one at a time with an optimistic guard: an interrupted run leaves the
 * remaining rows plaintext for the next run, and a row another writer changed is skipped rather
 * than overwritten.
 */
export const run = (input: { store: Store; keys: CredentialKeyStore.Interface }): Effect.Effect<Result> =>
  Effect.gen(function* () {
    const rows = yield* input.store.rows()
    const plaintext = rows.filter((row) => !CredentialEnvelope.is(row.value))
    if (plaintext.length === 0) return { status: "complete", migrated: 0, total: rows.length } satisfies Result
    const key = yield* Effect.exit(input.keys.key())
    if (key._tag === "Failure")
      return { status: "unavailable", migrated: 0, total: rows.length, reason: "key_store_unavailable" } satisfies Result

    let migrated = 0
    let failed = 0
    let skipped = 0
    // Sequential on purpose: every row is sealed, verified, and committed before the next one is
    // touched, which is what makes an interruption resumable.
    for (const row of plaintext) {
      const plain = JSON.stringify(row.value)
      const envelope = CredentialEnvelope.seal({
        key: key.value.key,
        keyId: key.value.keyId,
        plaintext: plain,
        aad: CredentialEnvelope.aad(row),
      })
      const reopened = yield* Effect.try(() =>
        CredentialEnvelope.open({
          key: key.value.key,
          keyId: key.value.keyId,
          envelope,
          aad: CredentialEnvelope.aad(row),
        }),
      ).pipe(Effect.orElseSucceed(() => undefined))
      if (reopened !== plain) {
        failed++
        continue
      }
      const replaced = yield* input.store
        .replace({ id: row.id, previous: row.value, next: envelope })
        .pipe(Effect.orElseSucceed(() => 0))
      if (replaced > 0) migrated++
      else skipped++
    }

    if (failed > 0) return { status: "partial", migrated, total: rows.length, reason: "verification_failed" }
    if (skipped > 0) return { status: "partial", migrated, total: rows.length, reason: "write_incomplete" }
    return { status: "complete", migrated, total: rows.length }
  })
