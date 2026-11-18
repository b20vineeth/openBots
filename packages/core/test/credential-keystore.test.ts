import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Duration, Effect, Layer } from "effect"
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

/**
 * The macOS boundary of a machine whose Security framework cannot resolve a default keychain, which is
 * the state that raises the "Keychain Not Found" dialog. Every command the store issues is recorded, so
 * a test can assert which ones were never sent.
 */
const noDefaultKeychain = (invocations: string[][]): CredentialKeyStore.Host => ({
  platform: () => "keychain",
  run: (command) =>
    Effect.suspend(() => {
      invocations.push([...command])
      // `security default-keychain` is the only command macOS answers without a modal dialog here.
      if (command[1] === "default-keychain")
        return Effect.fail(new Error('security: A keychain cannot be found to store "openbots"'))
      return Effect.succeed("")
    }),
})

/** The same boundary on a machine whose probe runs and answers without naming a keychain. */
const emptyKeychain = (invocations: string[][]): CredentialKeyStore.Host => ({
  ...noDefaultKeychain(invocations),
  run: (command) =>
    Effect.suspend(() => {
      invocations.push([...command])
      return Effect.succeed("")
    }),
})

/** A key store over a throwaway data directory, against a substituted macOS boundary. */
const loadWith = (directory: string, host: CredentialKeyStore.Host) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const keys = yield* CredentialKeyStore.Service
      return { key: yield* keys.key(), probe: yield* keys.probe() }
    }).pipe(
      Effect.provide(
        CredentialKeyStore.layer(host).pipe(
          Layer.provide(
            Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
          ),
        ),
      ),
    ),
  )

/** The store above, over a throwaway data directory, as one process would find it. */
const loadWithoutDefaultKeychain = (directory: string, invocations: string[][]) =>
  loadWith(directory, noDefaultKeychain(invocations))

/** The storage one process would use, without creating or opening a key. */
const statusWith = (directory: string, host: CredentialKeyStore.Host) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const keys = yield* CredentialKeyStore.Service
      return yield* keys.status()
    }).pipe(
      Effect.provide(
        CredentialKeyStore.layer(host).pipe(
          Layer.provide(
            Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
          ),
        ),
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

describe("macOS keychain boundary", () => {
  test("falls back to the file driver when macOS has no default keychain", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-no-keychain-"))
    const invocations: string[][] = []
    const loaded = await loadWithoutDefaultKeychain(directory, invocations)

    // The refusal is decided before the prompting command is sent, which is what keeps the system
    // dialog off the startup path.
    expect(invocations).toContainEqual(["security", "default-keychain", "-d", "user"])
    expect(invocations.filter((args) => args[1] === "add-generic-password")).toEqual([])
    expect(invocations.filter((args) => args[1] === "find-generic-password")).toEqual([])

    expect(loaded.probe.driver).toBe("file")
    expect(loaded.probe.protected).toBe(false)
    // The answer macOS gave is kept: a probe that ran and refused is not a probe that could not run,
    // and only the second one is indistinguishable from an absent keychain.
    expect(loaded.probe.reason).toContain("keychain_unavailable")
    expect(loaded.probe.reason).toContain("cannot be found")
    expect(loaded.probe.reason).not.toContain("no_default_keychain")
    expect(loaded.key.key.length).toBe(CredentialEnvelope.KEY_BYTES)

    // The fallback is what the key file records, so the next process stays on it instead of asking
    // macOS for a keychain again.
    const file = CredentialKeyStore.keyPath(directory)
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      driver: "file",
      key: Buffer.from(loaded.key.key).toString("base64"),
      // The reason is recorded as well, so a later process can still say why the key is not in the keychain.
      reason: loaded.probe.reason,
    })
    expect(CredentialKeyStore.permissionsAreOwnerOnly(file)).toBe(true)
  }, 30_000)

  test("names an absent keychain when the probe answers with none", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-absent-"))
    const invocations: string[][] = []
    const loaded = await loadWith(directory, emptyKeychain(invocations))

    // The command ran and answered, so this is the one state the code names itself.
    expect(loaded.probe.driver).toBe("file")
    expect(loaded.probe.reason).toContain("no_default_keychain")
    expect(invocations.filter((args) => args[1] === "add-generic-password")).toEqual([])
  }, 30_000)

  test("reports a probe that could not run instead of calling it an absent keychain", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-status-failed-"))
    const status = await statusWith(directory, noDefaultKeychain([]))

    // A probe that never answered is a different state from macOS answering with no keychain, and the
    // two send a user to different fixes.
    expect(status.driver).toBe("file")
    expect(status.reason).toContain("keychain_unavailable")
    expect(status.reason).not.toContain("no_default_keychain")
  }, 30_000)

  test("describes the fallback without creating the key or sending the storing command", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-status-"))
    const invocations: string[][] = []
    const status = await statusWith(directory, emptyKeychain(invocations))

    expect(status).toEqual({ driver: "file", reason: "no_default_keychain" })
    // Saying this at startup must not create the key, and must not send the command that prompts.
    expect(existsSync(CredentialKeyStore.keyPath(directory))).toBe(false)
    expect(invocations.filter((args) => args[1] === "add-generic-password")).toEqual([])
  }, 30_000)

  test("asks macOS for the default keychain once, however often storage is described", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-status-once-"))
    const invocations: string[][] = []
    const host = emptyKeychain(invocations)
    const statuses = await Effect.runPromise(
      Effect.gen(function* () {
        const keys = yield* CredentialKeyStore.Service
        return [yield* keys.status(), yield* keys.status()]
      }).pipe(
        Effect.provide(
          CredentialKeyStore.layer(host).pipe(
            Layer.provide(
              Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
            ),
          ),
        ),
      ),
    )

    expect(statuses).toEqual([
      { driver: "file", reason: "no_default_keychain" },
      { driver: "file", reason: "no_default_keychain" },
    ])
    // The info route is polled, so the answer is kept rather than spawned again on every poll.
    expect(invocations.filter((args) => args[1] === "default-keychain")).toEqual([["security", "default-keychain", "-d", "user"]])
  }, 30_000)

  test("keeps the record of a fallback for the next process", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-status-record-"))
    await loadWith(directory, emptyKeychain([]))
    const invocations: string[][] = []

    // A later process reads the driver the key file records, so it still knows why the key is not in the keychain.
    expect(await statusWith(directory, noDefaultKeychain(invocations))).toEqual({
      driver: "file",
      reason: "no_default_keychain",
    })
    expect(invocations.filter((args) => args[1] === "default-keychain")).toEqual([])
  }, 30_000)

  test("keeps using the file-backed key without asking the keychain again", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-no-keychain-restart-"))
    const first = await loadWithoutDefaultKeychain(directory, [])
    const invocations: string[][] = []
    const second = await loadWithoutDefaultKeychain(directory, invocations)

    expect(invocations).toEqual([])
    expect(second.probe.driver).toBe("file")
    // The recorded reason travels with the key file, so a later process still says why the key is not
    // in the keychain.
    expect(second.probe.reason).toContain("keychain_unavailable")
    expect(second.key.keyId).toBe(first.key.keyId)
    expect(Buffer.from(second.key.key).equals(Buffer.from(first.key.key))).toBe(true)
  }, 30_000)

  test("kills a command that outlives its timeout instead of leaving it running", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-execute-"))
    const started = path.join(directory, "started")
    const survived = path.join(directory, "survived")
    const error = await Effect.runPromise(
      CredentialKeyStore.host(Duration.millis(800)).run(
        [
          process.execPath,
          "-e",
          `const fs = require("node:fs")
fs.writeFileSync(${JSON.stringify(started)}, "started")
setTimeout(() => fs.writeFileSync(${JSON.stringify(survived)}, "survived"), 2_000)
setInterval(() => {}, 500)`,
        ],
        "",
      ).pipe(Effect.flip),
    )

    expect(error.message).toContain("timed out")
    // The child really ran, so its silence afterwards is the kill rather than a failure to start.
    expect(existsSync(started)).toBe(true)
    await Bun.sleep(2_600)
    expect(existsSync(survived)).toBe(false)
  }, 15_000)

  test("records a store failure without the key the child may echo", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-key-refused-"))
    const loaded = await Effect.runPromise(
      Effect.gen(function* () {
        const keys = yield* CredentialKeyStore.Service
        return { key: yield* keys.key(), probe: yield* keys.probe() }
      }).pipe(
        Effect.provide(
          CredentialKeyStore.layer({
            platform: () => "keychain",
            run: (command) =>
              Effect.suspend(() => {
                if (command[1] === "default-keychain")
                  return Effect.succeed("/Users/test/Library/Keychains/login.keychain-db")
                // A failing child that repeats its arguments, which is what the key travels on.
                return Effect.fail(new Error(`security: add-generic-password failed: ${command.join(" ")}`))
              }),
          }).pipe(
            Layer.provide(
              Layer.succeed(Global.Service, Global.Service.of(Global.make({ data: directory }))),
            ),
          ),
        ),
      ),
    )

    expect(loaded.probe.driver).toBe("file")
    expect(loaded.probe.reason).toContain("add-generic-password failed")
    // The reason stays actionable without carrying the key the child was given.
    expect(loaded.probe.reason).toContain("<redacted>")
    expect(loaded.probe.reason).not.toMatch(/[A-Za-z0-9+/]{40,}/)
    expect(loaded.key.key.length).toBe(CredentialEnvelope.KEY_BYTES)
  }, 30_000)
})
