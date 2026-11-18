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

/** A key this process can use, and why the operating-system store was not the one that produced it. */
interface Opened {
  readonly driver: Exclude<Driver, "memory">
  readonly key: Uint8Array
  readonly reason?: string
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

const spawnProcess = (command: ReadonlyArray<string>) =>
  Effect.try({
    try: () => Bun.spawn([...command], { stdin: "pipe", stdout: "pipe", stderr: "pipe" }),
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  })

/**
 * Runs one operating-system command and returns its trimmed output, killing the child when the command
 * outlives `timeout` or the caller stops waiting. An abandoned `security` process stays in front of the
 * user as a modal keychain dialog with nothing left to answer it, so the child is released with the
 * wait that created it.
 */
export const execute = (command: ReadonlyArray<string>, stdin: string, timeout: Duration.Duration = TIMEOUT) =>
  Effect.flatMap(spawnProcess(command), (child) =>
    Effect.tryPromise({
      try: async () => {
        child.stdin.write(stdin)
        await child.stdin.end()
        const [output, error, code] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
          child.exited,
        ])
        if (code !== 0) throw new Error(error.trim() || `${command[0]} exited with code ${code}`)
        return output.trim()
      },
      catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
    }).pipe(
      Effect.timeoutOption(timeout),
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(new Error(`${command[0]} timed out`)),
          onSome: Effect.succeed,
        }),
      ),
      // A child that already exited needs no signal; anything else ended without an exit status.
      Effect.ensuring(
        Effect.sync(() => {
          if (child.exitCode === null) child.kill()
        }),
      ),
    ),
  )

const powershell = (script: string, input: string) =>
  execute(
    [
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ],
    input,
  )

/** The operating-system boundary the key store runs against. */
export interface Host {
  /** The driver that protects a new key on this platform. */
  readonly platform: () => Exclude<Driver, "memory">
  /** Runs `security` with these arguments. */
  readonly security: (args: ReadonlyArray<string>) => Effect.Effect<string, Error>
  /** Runs a PowerShell script with `input` on stdin. */
  readonly powershell: (script: string, input: string) => Effect.Effect<string, Error>
}

/** The real macOS and Windows boundary. */
export const host: Host = {
  platform,
  security: (args) => execute(["security", ...args], ""),
  powershell,
}

/**
 * A store failure as text that is safe to log. The operating-system children can echo their own
 * arguments when they fail, and the keychain key travels on that command line, so any base64 run long
 * enough to be key material is removed before a reason reaches a log line or `probe()`.
 */
const safeReason = (message: string) => message.replace(/[A-Za-z0-9+/]{40,}={0,2}/g, "<redacted>").slice(0, 200)

/** The key file's path, so an operator can find it when the OS store is beyond repair. */
export const keyPath = (data: string) => path.join(data, "credential-key.json")

const makeLayer = (boundary: Host) =>
  Layer.effect(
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

      /**
       * Whether this process has a user default keychain.
       *
       * Without one, macOS answers both the add and the copy command with a modal "Keychain Not Found"
       * dialog, and that dialog is raised from the caller's process. The state is asked about before
       * either command is sent, so the answer decides instead of the dialog.
       *
       * A probe that never ran — a timeout, or `security` missing from the environment — is a different
       * state from a keychain that macOS reports absent, and keeps its own reason instead of being
       * folded into `no_default_keychain`: the two send an operator to different fixes. A *locked*
       * keychain is not detectable here at all; it only shows up when the item is used, which is why the
       * caller still has to handle an unlock or access prompt there.
       */
      const keychainAvailable = () =>
        boundary.security(["default-keychain", "-d", "user"]).pipe(
          Effect.map((output) => output.length > 0),
          Effect.catch((cause) => Effect.fail(new Error(`keychain_unavailable: ${safeReason(cause.message)}`))),
        )

      const keychain = (args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          if (!(yield* keychainAvailable())) return yield* Effect.fail(new Unavailable("no_default_keychain"))
          return yield* boundary.security(args)
        })

      const wrap = (driver: Exclude<Driver, "memory">, key: Uint8Array) =>
        Effect.gen(function* () {
          const encoded = Buffer.from(key).toString("base64")
          if (driver === "dpapi") return yield* boundary.powershell(protect, encoded)
          if (driver === "keychain") {
            // `security` has no non-interactive stdin form for adding a password, so the value reaches
            // the keychain through argv. That still keeps another OS user and a copied database file out.
            yield* keychain(["add-generic-password", "-U", "-s", FAMILY, "-a", ACCOUNT, "-w", encoded])
            return ""
          }
          return encoded
        })

      const unwrap = (driver: Exclude<Driver, "memory">, wrapped: string) => {
        if (driver === "dpapi") return boundary.powershell(unprotect, wrapped)
        if (driver === "keychain") return keychain(["find-generic-password", "-s", FAMILY, "-a", ACCOUNT, "-w"])
        return Effect.succeed(wrapped)
      }

      const create = (driver: Exclude<Driver, "memory">, reason?: string) =>
        Effect.gen(function* () {
          const key = crypto.getRandomValues(new Uint8Array(CredentialEnvelope.KEY_BYTES))
          const wrapped = yield* wrap(driver, key)
          mkdirSync(global.data, { recursive: true })
          // Write beside the target and rename, so a crash leaves either no key or a complete one.
          const temporary = `${file}.${process.pid}.tmp`
          writeFileSync(temporary, JSON.stringify({ driver, key: wrapped } satisfies Stored), { mode: 0o600 })
          chmodSync(temporary, 0o600)
          renameSync(temporary, file)
          return { driver, key, reason } satisfies Opened
        })

      const load = Effect.gen(function* () {
        if (cached) return cached
        const created: Opened = existsSync(file)
          ? yield* Effect.gen(function* () {
              const stored = decodeStored(JSON.parse(readFileSync(file, "utf8")))
              if (stored._tag === "None") return yield* Effect.fail(new Unavailable("key_file_malformed"))
              const opened = yield* unwrap(stored.value.driver, stored.value.key).pipe(
                Effect.mapError((cause) => new Unavailable(cause.message)),
              )
              const key = Buffer.from(opened, "base64")
              if (key.length !== CredentialEnvelope.KEY_BYTES)
                return yield* Effect.fail(new Unavailable("key_file_wrong_length"))
              return { driver: stored.value.driver, key } satisfies Opened
            })
          : yield* Effect.gen(function* () {
              const driver = boundary.platform()
              // At creation time nothing is encrypted yet, so a machine without DPAPI or a reachable
              // keychain can fall back to file permissions without risking existing ciphertext. The
              // fallback is recorded in the key file and reported by `probe()`, with the reason kept so
              // an operator can tell a missing keychain from a refused one.
              if (driver === "file") return yield* create("file")
              return yield* create(driver).pipe(Effect.catch((cause) => create("file", safeReason(cause.message))))
            })
        cached = { key: created.key, keyId: CredentialEnvelope.identify(created.key) }
        description = describe(created.driver, cached.keyId, created.reason)
        if (created.reason)
          yield* Effect.logWarning("credential key store unavailable, falling back to a permission-protected file", {
            driver: created.driver,
            reason: created.reason,
          })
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
            return describe(existsSync(file) ? boundary.platform() : "file", undefined, safeReason(attempted.cause.toString()))
          }),
      })
    }),
  )

export const layer = makeLayer(host)

/** A key store over a substituted operating-system boundary, so one platform's driver can be exercised elsewhere. */
export const configured = (input: Host) => makeLayer(input)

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

// The DPAPI scripts stay beside the boundary so the Windows half reads as one piece. The key travels on
// stdin, never on a command line, so it is not exposed in the process table.
const protect =
  "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim()); $p=[System.Security.Cryptography.ProtectedData]::Protect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($p)"
const unprotect =
  "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim()); $p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($p)"
