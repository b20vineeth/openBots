export * as Cli from "./cli.js"

import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { AppProcess } from "@openbots/util/process"
import { Cause, Clock, Context, Duration, Effect, Exit, Layer, Schedule, Schema, Scope, SynchronizedRef } from "effect"
import { ChildProcess } from "effect/process"
import { existsSync, statSync } from "node:fs"
import path from "node:path"
import { Cli } from "@openbots/schema/cli"

export const ID = Cli.ID
export type ID = Cli.ID
export const Info = Cli.Info
export type Info = Cli.Info
export const Models = Cli.Models
export type Models = Cli.Models
export const Attempt = Cli.Attempt
export type Attempt = Cli.Attempt
export const AttemptStatus = Cli.AttemptStatus
export type AttemptStatus = Cli.AttemptStatus

const attemptLifetime = Duration.toMillis(Duration.minutes(10))
const terminalRetention = Duration.toMillis(Duration.minutes(1))
const probeTimeout = Duration.seconds(4)
const discoveryCache = Duration.toMillis(Duration.seconds(5))
const maxProbeOutput = 8_192

type Probe = { exitCode: number; stdout: string; stderr: string }

type CatalogModel = Pick<Cli.Model, "id" | "name"> & Partial<Pick<Cli.Model, "capabilities" | "contextWindow">>

type AuthResult = {
  status: Cli.AuthStatus
  method?: string
  detail?: string
  /** The documented check is not understood by this build, so the version is treated as unsupported. */
  unsupported?: boolean
  expired?: boolean
}

type Adapter = {
  id: ID
  name: string
  providerID: string
  executable: string
  documentation: string
  version?: { args: string[] }
  auth?: { args: string[]; parse: (probe: Probe) => AuthResult }
  login?: { args: string[]; instructions: string; url?: string }
  /** Documented login exists but needs an interactive terminal this server cannot provide. */
  terminalLogin?: { command: string; instructions: string }
  /** Why no non-interactive authentication check is available. */
  authDetail?: string
  catalog: { version: string; sourceURL: string; models: CatalogModel[] }
}

// Only commands that the vendor documents are listed here. Codex and Copilot do not document a
// non-interactive auth-status check, and Gemini documents none at all, so those adapters report
// `unverified` instead of inferring authentication from an installed executable.
const adapters: Adapter[] = [
  {
    id: "codex",
    name: "OpenAI Codex CLI",
    providerID: "openai",
    executable: "codex",
    documentation: "https://learn.chatgpt.com/docs/auth",
    // The version flag is best-effort: Codex does not document it, so an unparseable answer is
    // reported as an unknown version rather than an unsupported one.
    version: { args: ["--version"] },
    auth: {
      args: ["login", "status"],
      parse: (probe) => {
        if (probe.exitCode === 0) return { status: "authenticated", detail: "codex login status" }
        if (isUnknownSubcommand(probe)) {
          return {
            status: "unknown",
            unsupported: true,
            detail: "This Codex CLI build does not support `codex login status`.",
          }
        }
        if (isExpired(probe)) {
          return { status: "unauthenticated", expired: true, detail: "The Codex CLI session has expired." }
        }
        return { status: "unauthenticated", detail: "codex login status reported no active login." }
      },
    },
    login: {
      args: ["login", "--device-auth"],
      instructions:
        "Complete the device sign-in in your browser. Leave this dialog open: it verifies the login with `codex login status`.",
    },
    catalog: {
      version: "2026-10-27",
      sourceURL: "https://learn.chatgpt.com/docs/models",
      // Documented model selection example. Account availability is never inferred from it.
      models: [{ id: "gpt-6.1-sol", name: "gpt-6.1-sol" }],
    },
  },
  {
    id: "claude",
    name: "Anthropic Claude Code",
    providerID: "anthropic",
    executable: "claude",
    documentation: "https://code.claude.com/docs/en/cli-reference",
    version: { args: ["--version"] },
    auth: {
      args: ["auth", "status"],
      parse: (probe) => {
        if (isUnknownSubcommand(probe)) {
          return {
            status: "unknown",
            unsupported: true,
            detail: "This Claude Code build does not support `claude auth status`.",
          }
        }
        const status = probe.exitCode === 0 ? "authenticated" : "unauthenticated"
        const reported = parseJson(probe.stdout)
        const method = readString(reported?.authMethod)
        if (isExpired(probe)) {
          return { status: "unauthenticated", method, expired: true, detail: "The Claude Code session has expired." }
        }
        return {
          status,
          method,
          detail: status === "authenticated" ? "claude auth status reported an active login." : undefined,
        }
      },
    },
    login: {
      args: ["auth", "login"],
      instructions:
        "Complete sign-in in the browser window Claude Code opens. Leave this dialog open: it verifies the login with `claude auth status`.",
    },
    catalog: {
      version: "2026-10-27",
      sourceURL: "https://code.claude.com/docs/en/cli-reference",
      // The CLI documents these model aliases for `--model`.
      models: [
        { id: "sonnet", name: "sonnet" },
        { id: "opus", name: "opus" },
        { id: "haiku", name: "haiku" },
      ],
    },
  },
  {
    id: "gemini",
    name: "Google Gemini CLI",
    providerID: "google",
    executable: "gemini",
    documentation: "https://geminicli.com/docs/get-started/authentication/",
    version: { args: ["--version"] },
    terminalLogin: {
      command: "gemini",
      instructions:
        "Run `gemini` in a terminal and choose Sign in with Google. Gemini CLI does not document a non-interactive authentication check, so this build cannot verify the result automatically.",
    },
    authDetail:
      "Gemini CLI does not document a non-interactive authentication-status command. OpenBots will not read its credential files.",
    catalog: {
      version: "2026-10-27",
      sourceURL: "https://geminicli.com/docs/cli/model-routing/",
      models: [{ id: "gemini-2.5-flash", name: "gemini-2.5-flash" }],
    },
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    providerID: "github-copilot",
    executable: "copilot",
    documentation: "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
    version: { args: ["version"] },
    authDetail:
      "GitHub Copilot CLI does not document a non-interactive authentication-status command. OpenBots will not read its credential files.",
    login: {
      args: ["login", "--device-code"],
      instructions:
        "Open the device-code URL and enter the code shown by Copilot. GitHub Copilot CLI does not document a non-interactive auth-status check, so the sign-in result cannot be verified automatically.",
    },
    catalog: {
      version: "2026-10-27",
      sourceURL: "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
      // Copilot CLI documents model choice only through its interactive /model command.
      models: [],
    },
  },
]

const byID = new Map(adapters.map((adapter) => [adapter.id, adapter]))

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Cli.NotFound", {
  id: Schema.String,
}) {}

export class AttemptNotFoundError extends Schema.TaggedError<AttemptNotFoundError>()("Cli.AttemptNotFound", {
  id: Schema.String,
  attemptID: Schema.String,
}) {}

export class UnsupportedError extends Schema.TaggedError<UnsupportedError>()("Cli.Unsupported", {
  message: Schema.String,
}) {}

export class AuthenticationError extends Schema.TaggedError<AuthenticationError>()("Cli.Authentication", {
  message: Schema.String,
}) {}

export type Error = NotFoundError | AttemptNotFoundError | UnsupportedError | AuthenticationError

/** First semantic version in CLI output. Unparseable output leaves the version unknown. */
export function parseVersion(output: string) {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(output)
  return match ? match[0] : undefined
}

/**
 * Maps probe results onto the public connection state. Kept pure so the precedence between a
 * missing executable, an unsupported command, and an expired session is explicit.
 */
export function connectionStatus(input: {
  installed: boolean
  auth?: AuthResult
  probeFailed?: boolean
}): Cli.Status {
  if (!input.installed) return "not_installed"
  if (input.probeFailed) return "error"
  if (input.auth?.unsupported) return "unsupported_version"
  if (input.auth?.expired) return "expired"
  if (input.auth?.status === "authenticated") return "connected"
  if (input.auth?.status === "unauthenticated") return "not_authenticated"
  return "unverified"
}

/** Drops token-shaped values and control characters from CLI output shown in the renderer. */
export function redact(input: string) {
  return input
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\b(sk|rk)-[A-Za-z0-9_-]{12,}/g, "[redacted]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{16,}/g, "[redacted]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, "[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, "[redacted]")
    .replace(/\b(token|secret|password|api[_-]?key)=\S+/gi, "$1=[redacted]")
    .replace(/\s+/g, " ")
    .trim()
}

/** Resolves an allowlisted executable name against PATH without invoking a shell. */
export function resolveExecutable(executable: string, env: NodeJS.ProcessEnv = process.env) {
  // Adapters supply bare executable names. Reject paths so resolution can never escape PATH lookup.
  if (executable !== path.basename(executable) || executable.includes("..")) return
  const directories = (env.PATH ?? "").split(path.delimiter).filter(Boolean)
  const extensions =
    process.platform === "win32"
      ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
      : [""]
  for (const directory of directories) {
    for (const extension of extensions) {
      const candidate = path.join(directory.replace(/^"(.*)"$/, "$1"), executable + extension.toLowerCase())
      if (!isFile(candidate)) continue
      return candidate
    }
  }
}

function isFile(file: string) {
  if (!existsSync(file)) return false
  return statSync(file).isFile()
}

function isUnknownSubcommand(probe: Probe) {
  return /unknown (command|subcommand)|unrecognized (command|subcommand|argument)|invalid subcommand|usage:/i.test(
    `${probe.stdout}\n${probe.stderr}`,
  )
}

function isExpired(probe: Probe) {
  return /expired|token has expired|session expired|re-?authenticate/i.test(`${probe.stdout}\n${probe.stderr}`)
}

function parseJson(input: string): Record<string, unknown> | undefined {
  const start = input.indexOf("{")
  const end = input.lastIndexOf("}")
  if (start === -1 || end <= start) return
  try {
    const value: unknown = JSON.parse(input.slice(start, end + 1))
    if (typeof value !== "object" || value === null || Array.isArray(value)) return
    return value as Record<string, unknown>
  } catch {
    return
  }
}

function readString(value: unknown) {
  return typeof value === "string" && value ? value : undefined
}

/** First URL in CLI output, with credential-shaped query parameters removed before display. */
export function safeUrl(output: string) {
  const raw = /https?:\/\/[^\s<>"']+/.exec(output)?.[0]
  if (!raw) return
  // Device-flow URLs carry only a public user code, but never hand the renderer a URL whose query
  // could contain an authorization code, token, or key.
  try {
    const url = new URL(raw)
    const sensitive = new Set([
      "code",
      "device_code",
      "token",
      "access_token",
      "refresh_token",
      "client_secret",
      "secret",
      "api_key",
      "key",
      "password",
    ])
    for (const key of [...url.searchParams.keys()]) {
      if (sensitive.has(key.toLowerCase())) url.searchParams.delete(key)
    }
    // `user_code` stays: the device flow expects the user to type it, and it is single-use.
    return url.href
  } catch {
    return
  }
}

type PendingAttempt = {
  status: "pending" | "complete" | "failed"
  id: ID
  message?: string
  scope: Scope.Closeable
  time: { created: number; expires: number }
  removeAt?: number
}

export interface Interface {
  readonly list: (options?: { readonly refresh?: boolean }) => Effect.Effect<Info[]>
  readonly models: (id: ID) => Effect.Effect<Models, NotFoundError>
  readonly login: (input: {
    readonly id: ID
  }) => Effect.Effect<Attempt, NotFoundError | UnsupportedError | AuthenticationError>
  readonly status: (input: {
    readonly id: ID
    readonly attemptID: string
  }) => Effect.Effect<AttemptStatus, AttemptNotFoundError>
  readonly cancel: (input: { readonly id: ID; readonly attemptID: string }) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Cli") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const processes = yield* AppProcess.Service
    const scope = yield* Scope.Scope
    const attempts = SynchronizedRef.makeUnsafe(new Map<string, PendingAttempt>())
    const cache = new Map<ID, { at: number; info: Info }>()

    const inspect = Effect.fn("Cli.inspect")(function* (adapter: Adapter) {
      const executable = resolveExecutable(adapter.executable)
      if (!executable) {
        return Info.make({
          id: adapter.id,
          name: adapter.name,
          providerID: adapter.providerID,
          executable: adapter.executable,
          documentation: adapter.documentation,
          status: "not_installed",
          installed: false,
          auth: { status: "unknown" },
          login: loginInfo(adapter),
          discovery: adapter.catalog.models.length > 0 ? "catalog" : "none",
        })
      }

      const [versionProbe, authProbe] = yield* Effect.all(
        [
          adapter.version ? probe(processes, executable, adapter.version.args) : Effect.succeed(undefined),
          adapter.auth ? probe(processes, executable, adapter.auth.args) : Effect.succeed(undefined),
        ],
        { concurrency: "unbounded" },
      )
      const version = versionProbe && versionProbe.exitCode === 0 ? parseVersion(versionProbe.stdout) : undefined
      const auth = authProbe && adapter.auth ? adapter.auth.parse(authProbe) : { status: "unknown" as const }
      const status = connectionStatus({
        installed: true,
        auth,
        // A probe that could not run at all is a connection error, not a signed-out session.
        probeFailed: authProbe?.exitCode === -1,
      })
      return Info.make({
        id: adapter.id,
        name: adapter.name,
        providerID: adapter.providerID,
        executable: adapter.executable,
        documentation: adapter.documentation,
        status,
        installed: true,
        ...(version ? { version } : {}),
        auth: {
          status: auth.status,
          ...(auth.method ? { method: auth.method } : {}),
          ...((auth.detail ?? adapter.authDetail) ? { detail: auth.detail ?? adapter.authDetail } : {}),
        },
        login: loginInfo(adapter),
        discovery: adapter.catalog.models.length > 0 ? "catalog" : "none",
        ...(auth.unsupported || auth.expired || status === "error"
          ? { message: auth.detail ?? "The CLI could not be inspected." }
          : {}),
      })
    })

    const list = Effect.fn("Cli.list")(function* (options?: { readonly refresh?: boolean }) {
      const now = yield* Clock.currentTimeMillis
      const results = yield* Effect.forEach(
        adapters,
        (adapter) => {
          const cached = cache.get(adapter.id)
          if (!options?.refresh && cached && now - cached.at < discoveryCache) return Effect.succeed(cached.info)
          return inspect(adapter).pipe(
            Effect.tap((info) => Effect.sync(() => cache.set(adapter.id, { at: now, info }))),
          )
        },
        { concurrency: "unbounded" },
      )
      return results
    })

    const login = Effect.fn("Cli.login")(function* (input: { readonly id: ID }) {
      const adapter = byID.get(input.id)
      if (!adapter) return yield* new NotFoundError({ id: input.id })
      if (!adapter.login) {
        return yield* new UnsupportedError({
          message: adapter.terminalLogin?.instructions ?? "This CLI does not document a login command.",
        })
      }
      const login = adapter.login
      const auth = adapter.auth
      const executable = resolveExecutable(adapter.executable)
      if (!executable) {
        return yield* new UnsupportedError({ message: `${adapter.name} is not installed.` })
      }
      const attemptScope = yield* Scope.fork(scope)
      const attemptID = Cli.AttemptID.create()
      const created = yield* Clock.currentTimeMillis
      const time = { created, expires: created + attemptLifetime }
      yield* SynchronizedRef.update(attempts, (current) =>
        new Map(current).set(attemptID, {
          status: "pending",
          id: adapter.id,
          scope: attemptScope,
          time,
        }),
      )

      const settle = (exit: Exit.Exit<{ authenticated: boolean; output: string; note?: string }, unknown>) =>
        Effect.gen(function* () {
          const finished = yield* Clock.currentTimeMillis
          const cause = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
          const message = Exit.isSuccess(exit)
            ? (exit.value.note ??
              (exit.value.authenticated
                ? "Signed in."
                : "The login finished, but the CLI still reports no active session."))
            : redact(cause instanceof Error ? cause.message : String(cause)).slice(0, 400)
          yield* SynchronizedRef.update(attempts, (current) => {
            const entry = current.get(attemptID)
            if (!entry) return current
            return new Map(current).set(attemptID, {
              ...entry,
              status: Exit.isSuccess(exit) && exit.value.authenticated ? "complete" : "failed",
              message,
              removeAt: finished + terminalRetention,
            })
          })
        })

      yield* Effect.gen(function* () {
        const result = yield* processes.run(
          ChildProcess.make(executable, login.args, { extendEnv: true, stdin: "ignore" }),
          { combineOutput: true, timeout: Duration.minutes(10), maxOutputBytes: maxProbeOutput },
        )
        const output = result.output?.toString("utf8") ?? ""
        const url = safeUrl(output)
        if (url) {
          yield* SynchronizedRef.update(attempts, (current) => {
            const entry = current.get(attemptID)
            if (!entry || entry.status !== "pending") return current
            return new Map(current).set(attemptID, { ...entry, message: redact(url).slice(0, 400) })
          })
        }
        if (auth) {
          const verified = yield* probe(processes, executable, auth.args)
          const result = auth.parse(verified)
          return { authenticated: result.status === "authenticated", output }
        }
        // Without a documented status check the login command finishing is the only signal; the
        // connection still stays `unverified` in `list`, and the message must say so.
        return {
          authenticated: result.exitCode === 0,
          output,
          note: "The login command finished. This CLI does not document a non-interactive authentication check, so the connection stays unverified.",
        }
      }).pipe(
        Scope.provide(attemptScope),
        Effect.exit,
        Effect.flatMap(settle),
        Effect.forkIn(attemptScope, { startImmediately: true }),
      )

      return Attempt.make({
        attemptID,
        instructions: login.instructions,
        ...(login.url ? { url: login.url } : {}),
        time,
      })
    })

    const status = Effect.fn("Cli.status")(function* (input: { readonly id: ID; readonly attemptID: string }) {
      const attempt = (yield* SynchronizedRef.get(attempts)).get(input.attemptID)
      if (!attempt || attempt.id !== input.id) return yield* new AttemptNotFoundError(input)
      if (attempt.status === "failed") {
        return { status: attempt.status, message: attempt.message ?? "Login failed", time: attempt.time }
      }
      if (attempt.message) return { status: attempt.status, message: attempt.message, time: attempt.time }
      return { status: attempt.status, time: attempt.time }
    })

    const cancel = Effect.fn("Cli.cancel")(function* (input: { readonly id: ID; readonly attemptID: string }) {
      const attempt = yield* SynchronizedRef.modify(attempts, (current) => {
        const match = current.get(input.attemptID)
        if (!match || match.id !== input.id || match.status !== "pending") return [undefined, current]
        const next = new Map(current)
        next.delete(input.attemptID)
        return [match, next]
      })
      if (attempt) yield* Scope.close(attempt.scope, Exit.void)
    })

    const scrub = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const expired = yield* SynchronizedRef.modify(attempts, (current) => {
        const next = new Map(current)
        const closing: Scope.Closeable[] = []
        for (const [key, attempt] of current) {
          if (attempt.status === "pending" && attempt.time.expires <= now) {
            closing.push(attempt.scope)
            next.delete(key)
            continue
          }
          if (attempt.status !== "pending" && attempt.removeAt !== undefined && attempt.removeAt <= now) next.delete(key)
        }
        return [closing, next]
      })
      yield* Effect.forEach(expired, (attemptScope) => Scope.close(attemptScope, Exit.void), { discard: true })
    })
    yield* scrub.pipe(Effect.repeat(Schedule.spaced(Duration.seconds(30))), Effect.forkIn(scope))

    return Service.of({
      list,
      models: Effect.fn("Cli.models")(function* (id: ID) {
        const adapter = byID.get(id)
        if (!adapter) return yield* new NotFoundError({ id })
        return Models.make({
          catalogVersion: adapter.catalog.version,
          models: adapter.catalog.models.map((model) =>
            Cli.Model.make({
              id: model.id,
              name: model.name,
              providerID: adapter.providerID,
              connection: "cli",
              cliID: adapter.id,
              availability: "unverified",
              capabilities: model.capabilities ?? [],
              ...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
              default: false,
              source: "catalog",
              sourceURL: adapter.catalog.sourceURL,
            }),
          ),
          note:
            adapter.catalog.models.length === 0
              ? "This CLI does not document a machine-readable model list or model identifiers."
              : "These identifiers come from the vendor's documented CLI reference. The CLI does not report which of them the signed-in account can use.",
        })
      }),
      login,
      status,
      cancel,
    })
  }),
)

function loginInfo(adapter: Adapter): Cli.Login {
  if (adapter.login) return { supported: true, needsTerminal: false }
  return {
    supported: false,
    needsTerminal: true,
    ...(adapter.terminalLogin ? { command: adapter.terminalLogin.command } : {}),
  }
}

function probe(processes: AppProcess.Interface, executable: string, args: string[]) {
  return processes
    .run(ChildProcess.make(executable, args, { extendEnv: true, stdin: "ignore" }), {
      timeout: probeTimeout,
      maxOutputBytes: maxProbeOutput,
      maxErrorBytes: maxProbeOutput,
    })
    .pipe(
      Effect.map((result) => ({
        exitCode: result.exitCode,
        stdout: result.stdout.toString("utf8"),
        stderr: result.stderr.toString("utf8"),
      })),
      Effect.catch(() => Effect.succeed({ exitCode: -1, stdout: "", stderr: "" })),
    )
}

export const node = makeGlobalNode({ service: Service, layer, deps: [AppProcess.node] })
