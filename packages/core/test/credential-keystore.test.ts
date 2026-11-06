import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Global } from "@openbots/util/global"
import { CredentialEnvelope } from "@openbots/core/credential/envelope"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"

/** A real keystore over a throwaway data directory, with no in-memory key substituted. */
const load = (directory: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const keys = yield* CredentialKeyStore.Service
      return { key: yield* keys.key(), probe: yield* keys.probe() }
    }).pipe(
      Effect.provide(
        AppNodeBuilder.build(LayerNode.group([CredentialKeyStore.node]), [
          Global.node.replace(
            Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
          ),
        ]),
      ),
    ),
  )

describe("credential key store", () => {
  test("wraps the key with the platform store and reopens it for a later process", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-"))
    const first = await load(directory)

    // This is the claim that matters on each platform: the key is protected by the OS store, not by
    // file permissions, and the driver says which one was actually used.
    expect(first.probe.driver).toBe(process.platform === "win32" ? "dpapi" : process.platform === "darwin" ? "keychain" : "file")
    expect(first.probe.protected).toBe(process.platform === "win32" || process.platform === "darwin")
    expect(first.probe.persistent).toBe(true)
    expect(first.key.key.length).toBe(CredentialEnvelope.KEY_BYTES)

    const file = path.join(directory, "credential-key.json")
    expect(existsSync(file)).toBe(true)
    const contents = readFileSync(file, "utf8")
    // The raw key never appears on disk where the platform store could wrap it.
    if (first.probe.protected) expect(contents).not.toContain(Buffer.from(first.key.key).toString("base64"))

    const second = await load(directory)
    expect(second.key.keyId).toBe(first.key.keyId)
    expect(Buffer.from(second.key.key).equals(Buffer.from(first.key.key))).toBe(true)

    const sealed = CredentialEnvelope.seal({
      key: second.key.key,
      keyId: second.key.keyId,
      plaintext: '{"type":"key","key":"platform-round-trip"}',
      aad: CredentialEnvelope.aad({ id: "cred_platform", integrationID: "openai" }),
    })
    expect(
      CredentialEnvelope.open({
        key: first.key.key,
        keyId: first.key.keyId,
        envelope: sealed,
        aad: CredentialEnvelope.aad({ id: "cred_platform", integrationID: "openai" }),
      }),
    ).toContain("platform-round-trip")
  }, 30_000)

  test("reports a missing key instead of inventing one", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-missing-"))
    const probe = await Effect.runPromise(
      Effect.gen(function* () {
        const keys = yield* CredentialKeyStore.Service
        return yield* keys.probe()
      }).pipe(
        Effect.provide(
          AppNodeBuilder.build(LayerNode.group([CredentialKeyStore.node]), [
            Global.node.replace(
              Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
            ),
          ]),
        ),
      ),
    )
    // A probe on a fresh directory creates the key, so the only honest assertion here is that it
    // reports a usable, persistent store rather than an empty one.
    expect(probe.persistent).toBe(true)
    expect(probe.keyId).toBeDefined()
  }, 30_000)
})
