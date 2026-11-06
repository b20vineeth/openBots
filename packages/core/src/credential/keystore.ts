export * as CredentialKeyStore from "./keystore.js"

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Context, Duration, Effect, Layer, Option, Schema } from "effect"
import { Global } from "@openbots/util/global"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { CredentialEnvelope } from "./envelope.js"

/** How the key that protects credential ciphertext is itself protected. */
export type Driver = "dpapi" | "keychain" | "file" | "memory"

export interface Probe {
  readonly driver: Driver
  /** True only when an operating-system secret store protects the key rather than file permissions. */
  readonly protected: boolean
  readonly persistent: boolean
  readonly keyId?: string
  /** Why the key is absent, when it is. Never contains key material. */
  readonly reason?: string
}

/** The key could not be produced. Nothing encrypted with it can be read, and nothing new is written. */
export class Unavailable extends Error {
  readonly _tag = "CredentialKeyStoreUnavailable"
  constructor(readonly reason: string) {
    super(`credential key store unavailable: ${reason}`)
    this.name = "CredentialKeyStoreUnavailable"
  }
}

export interface Interface {
  readonly probe: () => Effect.Effect<Probe>
  /** The key, read at most once per process. Fails closed when the store cannot provide it. */
  readonly key: () => Effect.Effect<{ key: Uint8Array; keyId: string }, Unavailable>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/CredentialKeyStore") {}

const TIMEOUT = Duration.seconds(15)
const FAMILY = "openbots-credential-key"
const ACCOUNT = "openbots"

interface Stored {
  readonly driver: Exclude<Driver, "memory">
  /** The DPAPI-wrapped or raw base64 key; empty for the keychain, which holds the key itself. */
  readonly key: string
}

const decodeStored = Schema.decodeUnknownOption(
  Schema.Struct({ driver: Schema.Literals(["dpapi", "keychain", "file"]), key: Schema.String }),
)

function platform(): Exclude<Driver, "memory"> {
  if (process.platform === "win32") return "dpapi"
  if (process.platform === "darwin") return "keychain"
  // Neither target platform. Credentials are still encrypted; only the key's protection differs, and
  // `probe()` says so instead of pretending the key is OS-backed.
  return "file"
}

function run(command: ReadonlyArray<string>, stdin: string) {
  return Effect.tryPromise({
    try: async () => {
      const proc = Bun.spawn([...command], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      proc.stdin.write(stdin)
      await proc.stdin.end()
      const [output, error, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      if (code !== 0) throw new Error(error.trim() || `${command[0]} exited with code ${code}`)
      return output.trim()
    },
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  }).pipe(
    Effect.timeoutOption(TIMEOUT),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new Error(`${command[0]} timed out`)),
        onSome: Effect.succeed,
      }),
    ),
  )
}

const powershell = (script: string, input: string) =>
  run(
    [
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ],
    input,
  )

// The key travels on stdin, never on a command line, so it is not exposed in the process table.
const protect = (input: string) =>
  powershell(
    "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim()); $p=[System.Security.Cryptography.ProtectedData]::Protect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($p)",
    input,
  )
const unprotect = (input: string) =>
  powershell(
    "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim()); $p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($p)",
    input,
  )

const keychain = (args: ReadonlyArray<string>) => run(["security", ...args], "")

const wrap = (driver: Exclude<Driver, "memory">, key: Uint8Array) =>
  Effect.gen(function* () {
    const encoded = Buffer.from(key).toString("base64")
    if (driver === "dpapi") return yield* protect(encoded)
    if (driver === "keychain") {
      // `security` has no non-interactive stdin form for adding a password, so the value reaches the
      // keychain through argv. That still keeps another OS user and a copied database file out.
      yield* keychain(["add-generic-password", "-U", "-s", FAMILY, "-a", ACCOUNT, "-w", encoded])
      return ""
    }
    return encoded
  })

const unwrap = (driver: Exclude<Driver, "memory">, wrapped: string) => {
  if (driver === "dpapi") return unprotect(wrapped)
  if (driver === "keychain") return keychain(["find-generic-password", "-s", FAMILY, "-a", ACCOUNT, "-w"])
  return Effect.succeed(wrapped)
}

/** The key file's path, so an operator can find it when the OS store is beyond repair. */
export const keyPath = (data: string) => path.join(data, "credential-key.json")

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const file = keyPath(global.data)
    let cached: { key: Uint8Array; keyId: string } | undefined
    let description: Probe | undefined

    const describe = (driver: Driver, keyId?: string, reason?: string): Probe => ({
      driver,
      protected: driver === "dpapi" || driver === "keychain",
      persistent: driver !== "memory",
      keyId,
      reason,
    })

    const create = (driver: Exclude<Driver, "memory">) =>
      Effect.gen(function* () {
        const key = crypto.getRandomValues(new Uint8Array(CredentialEnvelope.KEY_BYTES))
        const wrapped = yield* wrap(driver, key)
        mkdirSync(global.data, { recursive: true })
        // Write beside the target and rename, so a crash leaves either no key or a complete one.
        const temporary = `${file}.${process.pid}.tmp`
        writeFileSync(temporary, JSON.stringify({ driver, key: wrapped } satisfies Stored), { mode: 0o600 })
        chmodSync(temporary, 0o600)
        renameSync(temporary, file)
        return { driver, key }
      })

    const load = Effect.gen(function* () {
      if (cached) return cached
      const created = existsSync(file)
        ? yield* Effect.gen(function* () {
            const stored = decodeStored(JSON.parse(readFileSync(file, "utf8")))
            if (stored._tag === "None") return yield* Effect.fail(new Unavailable("key_file_malformed"))
            const opened = yield* unwrap(stored.value.driver, stored.value.key).pipe(
              Effect.mapError((cause) => new Unavailable(cause.message)),
            )
            const key = Buffer.from(opened, "base64")
            if (key.length !== CredentialEnvelope.KEY_BYTES)
              return yield* Effect.fail(new Unavailable("key_file_wrong_length"))
            return { driver: stored.value.driver, key }
          })
        : yield* Effect.gen(function* () {
            const driver = platform()
            // At creation time nothing is encrypted yet, so a machine without DPAPI or a locked
            // keychain can fall back to file permissions without risking existing ciphertext. The
            // fallback is recorded in the key file and reported by `probe()`.
            if (driver === "file") return yield* create("file")
            return yield* create(driver).pipe(Effect.catch(() => create("file")))
          })
      cached = { key: created.key, keyId: CredentialEnvelope.identify(created.key) }
      description = describe(created.driver, cached.keyId)
      return cached
    })

    return Service.of({
      key: () =>
        load.pipe(
          Effect.mapError((cause) =>
            cause instanceof Unavailable ? cause : new Unavailable(cause instanceof Error ? cause.message : String(cause)),
          ),
        ),
      probe: () =>
        Effect.gen(function* () {
          if (description) return description
          const attempted = yield* Effect.exit(load)
          if (attempted._tag === "Success") return description ?? describe("file", attempted.value.keyId)
          return describe(existsSync(file) ? platform() : "file", undefined, attempted.cause.toString().slice(0, 200))
        }),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })

/** A process-local key. Used by tests and by a caller that explicitly accepts non-persistent storage. */
export const memory = (
  key: Uint8Array = crypto.getRandomValues(new Uint8Array(CredentialEnvelope.KEY_BYTES)),
): Layer.Layer<Service> => {
  const keyId = CredentialEnvelope.identify(key)
  return Layer.succeed(
    Service,
    Service.of({
      key: () => Effect.succeed({ key, keyId }),
      probe: () => Effect.succeed({ driver: "memory", protected: false, persistent: false, keyId }),
    }),
  )
}

/** A key store that cannot produce its key, for exercising the fail-closed paths. */
export const failing = (reason: string): Layer.Layer<Service> =>
  Layer.succeed(
    Service,
    Service.of({
      key: () => Effect.fail(new Unavailable(reason)),
      probe: () => Effect.succeed({ driver: "file", protected: false, persistent: true }),
    }),
  )

/** A file-driver key is protected only by its mode, so a widened mode is worth reporting. */
export function permissionsAreOwnerOnly(file: string) {
  if (!existsSync(file)) return false
  if (process.platform === "win32") return true
  return (statSync(file).mode & 0o077) === 0
}
