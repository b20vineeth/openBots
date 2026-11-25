export * as Cli from "./cli.js"

import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { filesystem, path as nodePath } from "@openbots/util/effect/app-node-platform"
import { Global } from "@openbots/util/global"
import { AppProcess } from "@openbots/util/process"
import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Schedule,
  Schema,
  Scope,
  SynchronizedRef,
} from "effect"
import { ChildProcess } from "effect/process"
import { accessSync, constants, existsSync, statSync } from "node:fs"
import path from "node:path"
import { Cli } from "@openbots/schema/cli"
import { CliEnvironment } from "./cli-environment.js"
import { CliSettings } from "./cli-settings.js"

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

/**
 * How OpenBots turns one chat request into a non-interactive CLI run. `args` put the CLI in print
 * mode; the prompt is always the last argument, so a provider that takes its prompt behind a flag
 * lists that flag last. `output` is the only stdout grammar the adapter parses.
 */
type Chat = {
  readonly args: readonly string[]
  readonly output: Cli.ChatOutput
  /** Flag that selects a model, when the CLI documents one. */
  readonly modelFlag?: string
  /** Catalog entry that delegates model selection to the authenticated CLI. */
  readonly defaultModel?: string
  /**
   * Where the prompt goes. Stdin avoids the Windows command-line length limit that a `.cmd` shim
   * (how npm installs these CLIs) imposes on an argv prompt.
   */
  readonly prompt: "argv" | "stdin"
}

type CatalogModel = Pick<Cli.Model, "id" | "name"> & Partial<Pick<Cli.Model, "capabilities" | "contextWindow">>

type AuthResult = {
  status: Cli.AuthStatus
  method?: string
  detail?: string
  /** The documented check is not understood by this build, so the version is treated as unsupported. */
  unsupported?: boolean
  expired?: boolean
}

type Catalog = { version: string; sourceURL: string; models: CatalogModel[] }

/**
 * A built-in adapter. Everything the server runs for a known CLI is declared here; a configured
 * path or command arguments may replace how it is launched, but never what it is.
 */
type Adapter = {
  id: ID
  name: string
  providerID: string
  executable: string
  documentation: string
  transport: Cli.Transport
  versionArgs?: string[]
  chat?: Chat
  auth?: { args: string[]; parse: (probe: Probe) => AuthResult }
  login?: { args: string[]; instructions: string; url?: string }
  /** Documented login exists but needs an interactive terminal this server cannot provide. */
  terminalLogin?: { command: string; instructions: string }
  /** Why no non-interactive authentication check is available. */
  authDetail?: string
  /** Credential variable names the CLI needs from the host environment. Values are never stored. */
  environment?: readonly string[]
  catalog: Catalog
}

// Only commands that the vendor documents are listed here. Codex and Copilot do not document a
// non-interactive auth-status check, and Gemini documents none at all, so those adapters report
// `unverified` instead of inferring authentication from an installed executable.
//
// `chat` lists only the vendor's documented non-interactive print mode. Copilot documents JSONL
// output for `-p` but not its record shape, and its programmatic runs expect blanket tool approval
// (`--allow-all-tools`), which OpenBots will not grant on the user's behalf, so it stays an
// authentication-only adapter.
const adapters: Adapter[] = [
  {
    id: "codex",
    name: "OpenAI Codex CLI",
    providerID: "openai",
    executable: "codex",
    documentation: "https://learn.chatgpt.com/docs/auth",
    transport: "jsonl",
    // `--ephemeral` keeps the CLI from accumulating sessions OpenBots never resumes: every request
    // replays the conversation, so a persisted CLI thread would only duplicate it on disk. The
    // prompt is passed as an argument and stdin stays closed, so an empty pipe cannot look like input.
    // `-` tells Codex to read the instructions from stdin.
    chat: {
      args: ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "-"],
      output: "jsonl",
      modelFlag: "-m",
      defaultModel: "default",
      prompt: "stdin",
    },
    // The version flag is best-effort: Codex does not document it, so an unparseable answer is
    // reported as an unknown version rather than an unsupported one.
    versionArgs: ["--version"],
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
      sourceURL: "https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan",
      // Account and workspace availability vary, so the CLI's authenticated default is the only
      // catalog choice that does not claim access the CLI cannot verify.
      models: [{ id: "default", name: "Codex default" }],
    },
  },
  {
    id: "claude",
    name: "Anthropic Claude Code",
    providerID: "anthropic",
    executable: "claude",
    documentation: "https://code.claude.com/docs/en/cli-reference",
    transport: "jsonl",
    // The documented streaming recipe: print mode, stream-json, verbose, with the prompt piped in.
    // Partial deltas are left off because their event schema is the raw API's, not the CLI's message
    // schema.
    chat: {
      args: ["-p", "--output-format", "stream-json", "--verbose"],
      output: "jsonl",
      modelFlag: "--model",
      prompt: "stdin",
    },
    versionArgs: ["--version"],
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
    transport: "one-shot",
    // `-p` takes the prompt as its value, so it stays last and the prompt is appended after it.
    chat: {
      args: ["--output-format", "json", "-p"],
      output: "json",
      modelFlag: "-m",
      prompt: "argv",
    },
    versionArgs: ["--version"],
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
    documentation:
      "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
    transport: "none",
    versionArgs: ["version"],
    authDetail:
      "GitHub Copilot CLI does not document a non-interactive authentication-status command. OpenBots will not read its credential files.",
    login: {
      args: ["login", "--device-code"],
      instructions:
        "Open the device-code URL and enter the code shown by Copilot. GitHub Copilot CLI does not document a non-interactive auth-status check, so the sign-in result cannot be verified automatically.",
    },
    catalog: {
      version: "2026-10-27",
      sourceURL:
        "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
      // Copilot CLI documents model choice only through its interactive /model command.
      models: [],
    },
  },
  {
    id: "acli",
    name: "Atlassian Rovo Dev",
    providerID: "atlassian",
    executable: "acli",
    documentation: "https://developer.atlassian.com/cloud/acli/",
    transport: "none",
    // Rovo Dev signs in through the shared acli command group. No non-interactive status
    // subcommand is documented, so a finished login leaves the connection unverified.
    login: {
      args: ["rovodev", "auth", "login"],
      instructions:
        "Complete the Atlassian sign-in in the browser window acli opens. Leave this dialog open: acli does not document a status command, so the result cannot be verified automatically.",
    },
    authDetail:
      "acli does not document a non-interactive authentication-status command. OpenBots will not read its credential files.",
    catalog: {
      version: "2026-10-27",
      sourceURL: "https://developer.atlassian.com/cloud/acli/",
      models: [],
    },
  },
]

const byID = new Map<string, Adapter>(adapters.map((adapter) => [adapter.id, adapter]))

/**
 * A provider as the server will inspect it. Built-in adapters and user-defined providers are
 * reduced to this one shape, so detection, authentication, and model listing have a single
 * implementation.
 */
type Provider = {
  id: Cli.ProviderID
  name: string
  providerID: string
  command: string
  /** True when the command came from settings rather than a built-in default. */
  configured: boolean
  custom: boolean
  documentation: string
  transport: Cli.Transport
  chat?: Chat
  versionArgs?: readonly string[]
  auth?: { args: readonly string[]; parse: (probe: Probe) => AuthResult }
  login?: { args: readonly string[]; instructions: string; url?: string }
  terminalLogin?: { command: string; instructions: string }
  authDetail?: string
  environment: readonly string[]
  /** False for a custom provider that has not been approved; it is never executed. */
  approved: boolean
  catalog: Catalog
}

/** Builds the provider list from built-in adapters plus machine-local settings. Pure for tests. */
export function providers(settings: Cli.Settings = {}): Provider[] {
  const configured: Record<string, Cli.ProviderSettings> = { ...settings.providers }
  const builtin = adapters
    .filter((adapter) => !configured[adapter.id]?.disabled)
    .map((adapter): Provider => {
      const override = configured[adapter.id]
      return {
        id: adapter.id,
        name: override?.name ?? adapter.name,
        providerID: adapter.providerID,
        command: override?.executable ?? adapter.executable,
        configured: override?.executable !== undefined,
        custom: false,
        documentation: override?.documentation ?? adapter.documentation,
        // A configured argument list replaces the documented one and is read as plain text, because
        // no vendor-specific parser can be assumed for a command the adapter did not write.
        transport: override?.transport ?? (override?.chatArgs ? "one-shot" : adapter.transport),
        chat: override?.chatArgs ? { args: override.chatArgs, output: "text", prompt: "argv" } : adapter.chat,
        versionArgs: override?.versionArgs ?? adapter.versionArgs,
        ...(override?.statusArgs || adapter.auth
          ? {
              auth: {
                args: override?.statusArgs ?? adapter.auth!.args,
                parse: adapter.auth?.parse ?? genericAuthParse,
              },
            }
          : {}),
        ...(override?.loginArgs || adapter.login
          ? {
              login: {
                args: override?.loginArgs ?? adapter.login!.args,
                instructions: adapter.login?.instructions ?? customLoginInstructions(adapter.name),
                url: adapter.login?.url,
              },
            }
          : {}),
        terminalLogin: adapter.terminalLogin,
        authDetail: adapter.authDetail,
        // A built-in adapter's commands are code, so its environment needs no user approval. A
        // configured path still cannot widen it.
        environment: adapter.environment ?? [],
        approved: true,
        catalog: adapter.catalog,
      }
    })

  const custom = Object.entries(configured)
    .filter(([id, value]) => !byID.has(id) && !value.disabled)
    .map(
      ([id, value]): Provider => ({
        id,
        name: value.name ?? id,
        providerID: id,
        command: value.executable ?? "",
        configured: value.executable !== undefined,
        custom: true,
        documentation: value.documentation ?? "",
        transport: value.transport ?? (value.chatArgs ? "one-shot" : "none"),
        chat: value.chatArgs ? { args: value.chatArgs, output: "text", prompt: "argv" } : undefined,
        versionArgs: value.versionArgs,
        ...(value.statusArgs
          ? { auth: { args: value.statusArgs, parse: genericAuthParse } }
          : {}),
        ...(value.loginArgs
          ? {
              login: {
                args: value.loginArgs,
                instructions: customLoginInstructions(value.name ?? id),
              },
            }
          : {}),
        authDetail: value.statusArgs
          ? undefined
          : "This provider has no configured status command, so its sign-in cannot be verified.",
        environment: value.environment ?? [],
        approved: value.approved === true,
        catalog: { version: "custom", sourceURL: value.documentation ?? "", models: [] },
      }),
    )

  return [...builtin, ...custom]
}

// A user-defined status command has no documented output grammar: a zero exit code is the only
// signal it can offer.
const genericAuthParse = (probe: Probe): AuthResult =>
  probe.exitCode === 0
    ? { status: "authenticated", detail: "The configured status command exited successfully." }
    : { status: "unauthenticated", detail: redact(probe.stderr || probe.stdout).slice(0, 300) || undefined }

const customLoginInstructions = (name: string) =>
  `Complete the sign-in that ${name} opens. Leave this dialog open: the configured status command decides whether the connection is verified.`

export type ExecutableResolution =
  | { ok: true; path: string; source: Cli.PathSource }
  | { ok: false; reason: string }

/**
 * Resolves the command to launch. A bare name is looked up on PATH; an absolute path is accepted
 * only when it points at an existing file, so a configured path can never name a directory or a
 * shell string. Relative paths and parent traversal are rejected outright.
 */
export function resolveCommand(input: {
  command: string
  configured?: boolean
  env?: NodeJS.ProcessEnv
}): ExecutableResolution {
  const command = input.command.trim()
  const source: Cli.PathSource = input.configured ? "manual" : "auto"
  if (!command) return { ok: false, reason: "No executable is configured for this provider." }
  if (command.includes("\0")) return { ok: false, reason: "The executable path contains an invalid character." }
  if (command.split(/[\\/]/).includes("..")) {
    return { ok: false, reason: "The executable path must not contain `..`." }
  }

  const env = input.env ?? process.env
  const absolute = path.isAbsolute(command) || /^[a-zA-Z]:[\\/]/.test(command)
  if (!absolute) {
    if (command !== path.basename(command)) {
      return { ok: false, reason: "Enter an absolute path or a bare command name." }
    }
    const found = resolveExecutable(command, env)
    return found ? { ok: true, path: found, source } : { ok: false, reason: `\`${command}\` was not found on PATH.` }
  }

  if (!isFile(command)) return { ok: false, reason: `No file exists at ${command}.` }
  if (process.platform === "win32" && windowsScriptShims.includes(path.extname(command).toLowerCase())) {
    return {
      ok: false,
      reason: `${path.basename(command)} is a Windows script shim, not a program: running it needs a script host, and PowerShell refuses it under the default execution policy.`,
    }
  }
  if (process.platform !== "win32" && !isExecutable(command)) {
    return { ok: false, reason: `${command} is not executable.` }
  }
  return { ok: true, path: command, source }
}

/**
 * Extensions a Windows shell may offer for a bare name that are scripts rather than programs.
 *
 * Running one needs a script host, and PowerShell refuses an unsigned `.ps1` under the default
 * execution policy with a PSSecurityException that says nothing about the tool that was wanted.
 * Resolution therefore never selects one: a toolchain is always a real executable.
 */
const windowsScriptShims = [".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh"]

/** Resolves an allowlisted executable name against PATH without invoking a shell. */
export function resolveExecutable(
  executable: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
) {
  // Path semantics follow the platform being resolved for, not the host running the resolver: a build on
  // Windows can still answer how a macOS PATH resolves, and the answer must not mix separators.
  const paths = platform === "win32" ? path.win32 : path.posix
  // Adapters supply bare executable names. Reject paths so resolution can never escape PATH lookup.
  if (executable !== paths.basename(executable) || executable.includes("..")) return
  const directories = executableDirectories(env, platform)
  // Windows resolves through PATHEXT, so a `.cmd` shim is found the same way the shell would find
  // it. The file is launched as a program with an argument array, never as a shell string.
  const extensions =
    platform === "win32"
      ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .filter(Boolean)
          // A shim the shell would run through a script host is not a program this resolver may
          // return, so it keeps looking for the next PATHEXT candidate.
          .filter((extension) => !windowsScriptShims.includes(extension.toLowerCase()))
      : [""]
  for (const directory of directories) {
    for (const extension of extensions) {
      const candidate = paths.join(directory.replace(/^"(.*)"$/, "$1"), executable + extension.toLowerCase())
      if (!isFile(candidate)) continue
      if (platform !== "win32" && !isExecutable(candidate)) continue
      return candidate
    }
  }
}

/**
 * PATH entries plus the documented install roots a macOS GUI app commonly misses. The list is
 * deterministic and never runs a shell or scans user-controlled directories: resolution still
 * checks one exact executable name in each location.
 */
export function executableDirectories(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
) {
  const paths = platform === "win32" ? path.win32 : path.posix
  const inherited = (env.PATH ?? "").split(paths.delimiter).filter(Boolean)
  if (platform !== "darwin") return [...new Set(inherited)]

  const home = env.HOME?.trim()
  return [
    ...new Set([
      ...inherited,
      "/opt/homebrew/bin",
      "/usr/local/bin",
      ...(home
        ? [
            paths.join(home, ".bun", "bin"),
            paths.join(home, ".local", "bin"),
            paths.join(home, ".npm-global", "bin"),
            paths.join(home, ".local", "share", "pnpm"),
            paths.join(home, "Library", "pnpm"),
          ]
        : []),
      "/Applications/ChatGPT.app/Contents/Resources",
    ]),
  ]
}

function isFile(file: string) {
  if (!existsSync(file)) return false
  return statSync(file).isFile()
}

function isExecutable(file: string) {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Whether this provider's executable may be spawned. A built-in adapter runs commands this
 * repository defines. A custom provider runs data the user typed, so it stays inert until the user
 * has explicitly approved that exact executable and argument set.
 */
export function executionPolicy(provider: { custom: boolean; approved: boolean }) {
  if (!provider.custom || provider.approved) return { allowed: true as const }
  return {
    allowed: false as const,
    reason:
      "This custom provider is not approved. Approve the executable and its arguments in Settings → Providers before OpenBots runs it.",
  }
}

/** Adds an explicit model override unless the catalog entry delegates selection to the CLI. */
export function chatArguments(
  chat: { readonly args: readonly string[]; readonly modelFlag?: string; readonly defaultModel?: string },
  model?: string,
) {
  return [
    ...chat.args,
    ...(model !== undefined && model !== chat.defaultModel && chat.modelFlag ? [chat.modelFlag, model] : []),
  ]
}

const byProviderID = (list: Provider[], id: string) => list.find((provider) => provider.id === id)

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

export class InvalidExecutableError extends Schema.TaggedError<InvalidExecutableError>()(
  "Cli.InvalidExecutable",
  {
    id: Schema.String,
    message: Schema.String,
  },
) {}

export type Error =
  | NotFoundError
  | AttemptNotFoundError
  | UnsupportedError
  | AuthenticationError
  | InvalidExecutableError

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
  configurationInvalid?: boolean
}): Cli.Status {
  if (input.configurationInvalid) return "error"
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
  id: Cli.ProviderID
  message?: string
  scope: Scope.Closeable
  time: { created: number; expires: number }
  removeAt?: number
}

/**
 * One resolved chat run. The executable and arguments are derived here, from machine-local settings
 * and the adapter's own definition, so a project config that names a CLI provider can never inject a
 * path or argument list of its own.
 */
export type Execution = {
  readonly id: Cli.ProviderID
  readonly name: string
  readonly custom: boolean
  /** True when a custom provider's exact executable and arguments were approved. */
  readonly approved: boolean
  readonly executable: string
  readonly args: readonly string[]
  /** Allowlisted child environment; only this provider's declared credentials are added. */
  readonly env: Record<string, string>
  readonly output: Cli.ChatOutput
  /** Whether the prompt is appended as the last argument or written to stdin. */
  readonly prompt: "argv" | "stdin"
}

export interface Interface {
  readonly list: (options?: { readonly refresh?: boolean }) => Effect.Effect<Info[]>
  /** Resolves one non-interactive chat run, re-checking the execution policy at call time. */
  readonly execution: (input: {
    readonly id: string
    readonly model?: string
  }) => Effect.Effect<Execution, NotFoundError | UnsupportedError>
  readonly models: (id: string) => Effect.Effect<Models, NotFoundError>
  readonly configure: (input: {
    readonly id: string
    readonly config: Cli.ConfigureInput
  }) => Effect.Effect<Info, NotFoundError | UnsupportedError | InvalidExecutableError>
  readonly remove: (input: { readonly id: string }) => Effect.Effect<void, NotFoundError | UnsupportedError>
  readonly login: (input: {
    readonly id: string
  }) => Effect.Effect<Attempt, NotFoundError | UnsupportedError | AuthenticationError>
  readonly status: (input: {
    readonly id: string
    readonly attemptID: string
  }) => Effect.Effect<AttemptStatus, AttemptNotFoundError>
  readonly cancel: (input: { readonly id: string; readonly attemptID: string }) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Cli") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const processes = yield* AppProcess.Service
    const global = yield* Global.Service
    const fs = yield* FileSystem.FileSystem
    const paths = yield* Path.Path
    const scope = yield* Scope.Scope
    const attempts = SynchronizedRef.makeUnsafe(new Map<string, PendingAttempt>())
    const cache = new Map<string, { at: number; info: Info }>()
    const file = paths.join(global.data, CliSettings.filename)
    // External CLIs run in a server-owned directory, never the project or the server's own cwd, so a
    // relative path argument cannot resolve against whatever directory the server was started in.
    const workdir = paths.join(global.data, "cli", "runtime")

    // A working directory the server cannot create or validate is a server fault, not a provider
    // state: nothing is spawned without it.
    const prepareWorkdir = Effect.gen(function* () {
      yield* fs.makeDirectory(workdir, { recursive: true, mode: 0o700 })
      const info = yield* fs.stat(workdir)
      if (info.type !== "Directory") {
        return yield* Effect.fail(new Error(`CLI working directory is not a directory: ${workdir}`))
      }
      return workdir
    }).pipe(Effect.orDie)

    // The audit line names the credentials a child could see without writing their values.
    const record = (
      provider: Provider,
      executable: string,
      args: readonly string[],
      cwd: string,
      env: Record<string, string>,
    ) =>
      Effect.logInfo(
        "cli.execute",
        CliEnvironment.audit({
          provider: provider.id,
          executable,
          args: args.map(redact),
          cwd,
          env,
          custom: provider.custom,
          approved: provider.custom ? provider.approved : true,
        }),
      )

    // Every execution is audited with the arguments it actually ran, then probed under the same
    // environment and working directory.
    const execute = (
      provider: Provider,
      executable: string,
      args: readonly string[],
      cwd: string,
      env: Record<string, string>,
    ) =>
      record(provider, executable, args, cwd, env).pipe(Effect.andThen(probe(processes, { executable, args, cwd, env })))

    const settings = Effect.fn("Cli.settings")(function* () {
      return yield* CliSettings.read(fs, file)
    })

    const inspect = Effect.fn("Cli.inspect")(function* (provider: Provider) {
      const policy = executionPolicy(provider)
      const approved = !provider.custom || provider.approved
      const resolution = resolveCommand({ command: provider.command, configured: provider.configured })
      if (!resolution.ok) {
        const invalid = provider.configured
        return Info.make({
          id: provider.id,
          name: provider.name,
          providerID: provider.providerID,
          executable: provider.command,
          pathSource: provider.configured ? "manual" : "auto",
          custom: provider.custom,
          approved,
          transport: provider.transport,
          documentation: provider.documentation,
          status: invalid ? "error" : "not_installed",
          installed: false,
          auth: { status: "unknown" },
          login: loginInfo(provider),
          discovery: provider.catalog.models.length > 0 ? "catalog" : "none",
          ...(invalid ? { message: resolution.reason } : {}),
        })
      }

      // An unapproved custom provider is never spawned, not even to read its version.
      if (!policy.allowed) {
        return Info.make({
          id: provider.id,
          name: provider.name,
          providerID: provider.providerID,
          executable: provider.command,
          executablePath: resolution.path,
          pathSource: resolution.source,
          custom: provider.custom,
          approved,
          transport: provider.transport,
          documentation: provider.documentation,
          status: "error",
          installed: true,
          auth: { status: "unknown" },
          login: loginInfo(provider),
          discovery: provider.catalog.models.length > 0 ? "catalog" : "none",
          message: policy.reason,
        })
      }

      const env = CliEnvironment.environment({ credentials: provider.environment })
      const cwd = yield* prepareWorkdir
      const [versionProbe, authProbe] = yield* Effect.all(
        [
          provider.versionArgs
            ? execute(provider, resolution.path, provider.versionArgs, cwd, env)
            : Effect.succeed(undefined),
          provider.auth
            ? execute(provider, resolution.path, provider.auth.args, cwd, env)
            : Effect.succeed(undefined),
        ],
        { concurrency: "unbounded" },
      )
      const version =
        versionProbe && versionProbe.exitCode === 0 ? parseVersion(versionProbe.stdout) : undefined
      const auth =
        authProbe && provider.auth ? provider.auth.parse(authProbe) : { status: "unknown" as const }
      const status = connectionStatus({
        installed: true,
        auth,
        // A probe that could not run at all is a connection error, not a signed-out session.
        probeFailed: authProbe?.exitCode === -1,
      })
      return Info.make({
        id: provider.id,
        name: provider.name,
        providerID: provider.providerID,
        executable: provider.command,
        executablePath: resolution.path,
        pathSource: resolution.source,
        custom: provider.custom,
        approved,
        transport: provider.transport,
        documentation: provider.documentation,
        status,
        installed: true,
        ...(version ? { version } : {}),
        auth: {
          status: auth.status,
          ...(auth.method ? { method: auth.method } : {}),
          ...((auth.detail ?? provider.authDetail)
            ? { detail: auth.detail ?? provider.authDetail }
            : {}),
        },
        login: loginInfo(provider),
        discovery: provider.catalog.models.length > 0 ? "catalog" : "none",
        ...(auth.unsupported || auth.expired || status === "error"
          ? { message: auth.detail ?? "The CLI could not be inspected." }
          : {}),
      })
    })

    const list = Effect.fn("Cli.list")(function* (options?: { readonly refresh?: boolean }) {
      const now = yield* Clock.currentTimeMillis
      const current = yield* settings()
      const resolved = providers(current)
      const results = yield* Effect.forEach(
        resolved,
        (provider) => {
          const cached = cache.get(provider.id)
          if (!options?.refresh && cached && now - cached.at < discoveryCache) return Effect.succeed(cached.info)
          return inspect(provider).pipe(
            Effect.tap((info) => Effect.sync(() => cache.set(provider.id, { at: now, info }))),
          )
        },
        // Bounded concurrency keeps detection off the startup path on a 4 GB machine.
        { concurrency: 3 },
      )
      // Forget entries removed while this instance was running.
      for (const key of cache.keys()) if (!resolved.some((provider) => provider.id === key)) cache.delete(key)
      return results
    })

    const configure = Effect.fn("Cli.configure")(function* (input: {
      readonly id: string
      readonly config: Cli.ConfigureInput
    }) {
      const current = yield* settings()
      const existing = providerSettings(current)[input.id]
      const builtin = byID.get(input.id)
      if (!builtin && !existing && !input.config.name) {
        return yield* new UnsupportedError({
          message: "A custom provider needs a display name.",
        })
      }

      const executable = input.config.executable
      if (executable !== undefined && executable.trim()) {
        const resolution = resolveCommand({ command: executable, configured: true })
        if (!resolution.ok) return yield* new InvalidExecutableError({ id: input.id, message: resolution.reason })
      }

      // Clearing the path returns the provider to PATH detection instead of pinning an empty value.
      const kept = executable !== undefined && !executable.trim() ? withoutExecutable(existing) : { ...existing }

      const edited: Cli.ProviderSettings = {
        ...kept,
        ...(input.config.name?.trim() ? { name: input.config.name.trim() } : {}),
        ...(input.config.documentation ? { documentation: input.config.documentation } : {}),
        ...(input.config.versionArgs?.length ? { versionArgs: [...input.config.versionArgs] } : {}),
        ...(input.config.loginArgs?.length ? { loginArgs: [...input.config.loginArgs] } : {}),
        ...(input.config.statusArgs?.length ? { statusArgs: [...input.config.statusArgs] } : {}),
        ...(input.config.chatArgs?.length ? { chatArgs: [...input.config.chatArgs] } : {}),
        ...(input.config.environment?.length ? { environment: [...input.config.environment] } : {}),
        ...(input.config.transport ? { transport: input.config.transport } : {}),
        ...(executable?.trim() ? { executable: executable.trim() } : {}),
      }

      // Approval covers exactly what a custom provider runs. Changing the executable, its
      // arguments, or the credentials it may see needs the user's consent for the new program, so it
      // is withdrawn here unless the same request also approves it.
      const changed =
        edited.executable !== kept?.executable ||
        JSON.stringify(edited.loginArgs ?? []) !== JSON.stringify(kept?.loginArgs ?? []) ||
        JSON.stringify(edited.statusArgs ?? []) !== JSON.stringify(kept?.statusArgs ?? []) ||
        JSON.stringify(edited.chatArgs ?? []) !== JSON.stringify(kept?.chatArgs ?? []) ||
        JSON.stringify(edited.environment ?? []) !== JSON.stringify(kept?.environment ?? [])
      const approved = builtin
        ? undefined
        : input.config.approve === true
          ? true
          : changed
            ? false
            : (kept?.approved ?? false)
      const next: Cli.ProviderSettings = { ...edited, ...(approved === undefined ? {} : { approved }) }

      yield* CliSettings.write(fs, paths, file, {
        ...current,
        providers: { ...providerSettings(current), [input.id]: next },
      })
      cache.delete(input.id)

      // A built-in provider that no longer carries an override is reported by its adapter again.
      const provider = byProviderID(providers(yield* settings()), input.id)
      if (!provider) return yield* new NotFoundError({ id: input.id })
      return yield* inspect(provider)
    })

    const remove = Effect.fn("Cli.remove")(function* (input: { readonly id: string }) {
      const current = yield* settings()
      if (byID.has(input.id) || !providerSettings(current)[input.id]) {
        return yield* new NotFoundError({ id: input.id })
      }
      const remaining = Object.entries(providerSettings(current)).filter(([id]) => id !== input.id)
      yield* CliSettings.write(fs, paths, file, { ...current, providers: Object.fromEntries(remaining) })
      cache.delete(input.id)
    })

    const login = Effect.fn("Cli.login")(function* (input: { readonly id: string }) {
      const current = yield* settings()
      const provider = byProviderID(providers(current), input.id)
      if (!provider) return yield* new NotFoundError({ id: input.id })
      // Approval is decided before anything provider-specific, so an unapproved custom provider is
      // refused for the reason that matters rather than for a missing command.
      const policy = executionPolicy(provider)
      if (!policy.allowed) return yield* new UnsupportedError({ message: policy.reason })
      if (!provider.login) {
        return yield* new UnsupportedError({
          message: provider.terminalLogin?.instructions ?? "This CLI does not document a login command.",
        })
      }
      const login = provider.login
      const auth = provider.auth
      const resolution = resolveCommand({ command: provider.command, configured: provider.configured })
      if (!resolution.ok) {
        return yield* new UnsupportedError({ message: `${provider.name} is not installed.` })
      }
      const executable = resolution.path
      const env = CliEnvironment.environment({ credentials: provider.environment })
      const cwd = yield* prepareWorkdir
      yield* record(provider, executable, login.args, cwd, env)
      const attemptScope = yield* Scope.fork(scope)
      const attemptID = Cli.AttemptID.create()
      const created = yield* Clock.currentTimeMillis
      const time = { created, expires: created + attemptLifetime }
      yield* SynchronizedRef.update(attempts, (current) =>
        new Map(current).set(attemptID, {
          status: "pending",
          id: provider.id,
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
          ChildProcess.make(executable, login.args, { env, cwd, stdin: "ignore" }),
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
          const verified = yield* execute(provider, executable, auth.args, cwd, env)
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

    const status = Effect.fn("Cli.status")(function* (input: { readonly id: string; readonly attemptID: string }) {
      const attempt = (yield* SynchronizedRef.get(attempts)).get(input.attemptID)
      if (!attempt || attempt.id !== input.id) return yield* new AttemptNotFoundError(input)
      if (attempt.status === "failed") {
        return { status: attempt.status, message: attempt.message ?? "Login failed", time: attempt.time }
      }
      if (attempt.message) return { status: attempt.status, message: attempt.message, time: attempt.time }
      return { status: attempt.status, time: attempt.time }
    })

    const cancel = Effect.fn("Cli.cancel")(function* (input: { readonly id: string; readonly attemptID: string }) {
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
          if (attempt.status !== "pending" && attempt.removeAt !== undefined && attempt.removeAt <= now)
            next.delete(key)
        }
        return [closing, next]
      })
      yield* Effect.forEach(expired, (attemptScope) => Scope.close(attemptScope, Exit.void), { discard: true })
    })
    yield* scrub.pipe(Effect.repeat(Schedule.spaced(Duration.seconds(30))), Effect.forkIn(scope))

    const execution = Effect.fn("Cli.execution")(function* (input: {
      readonly id: string
      readonly model?: string
    }) {
      const provider = byProviderID(providers(yield* settings()), input.id)
      if (!provider) return yield* new NotFoundError({ id: input.id })
      if (!provider.chat) {
        return yield* new UnsupportedError({
          message: `${provider.name} does not document a non-interactive chat interface, so OpenBots cannot use it as a chat agent.`,
        })
      }
      const policy = executionPolicy(provider)
      if (!policy.allowed) return yield* new UnsupportedError({ message: policy.reason })
      const resolution = resolveCommand({ command: provider.command, configured: provider.configured })
      if (!resolution.ok) return yield* new UnsupportedError({ message: resolution.reason })
      return {
        id: provider.id,
        name: provider.name,
        custom: provider.custom,
        approved: !provider.custom || provider.approved,
        executable: resolution.path,
        args: chatArguments(provider.chat, input.model),
        env: CliEnvironment.environment({ credentials: provider.environment }),
        output: provider.chat.output,
        prompt: provider.chat.prompt,
      } satisfies Execution
    })

    return Service.of({
      list,
      execution,
      configure,
      remove,
      models: Effect.fn("Cli.models")(function* (id: string) {
        const provider = byProviderID(providers(yield* settings()), id)
        if (!provider) return yield* new NotFoundError({ id })
        return Models.make({
          catalogVersion: provider.catalog.version,
          models: provider.catalog.models.map((model) =>
            Cli.Model.make({
              id: model.id,
              name: model.name,
              providerID: provider.providerID,
              connection: "cli",
              cliID: provider.id,
              availability: "unverified",
              capabilities: model.capabilities ?? [],
              ...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
              default: false,
              source: "catalog",
              sourceURL: provider.catalog.sourceURL,
            }),
          ),
          note:
            provider.custom
              ? provider.catalog.models.length > 0
                ? undefined
                : "Custom providers do not report models. Configure a model discovery command before selecting models."
              : provider.catalog.models.length === 0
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

/** Schema.Record reads as a fixed-key map here; provider ids are open-ended, so index it explicitly. */
function providerSettings(settings: Cli.Settings): Record<string, Cli.ProviderSettings> {
  return settings.providers ?? {}
}

function withoutExecutable(settings: Cli.ProviderSettings | undefined): Cli.ProviderSettings {
  return Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => key !== "executable"))
}

function loginInfo(provider: Provider): Cli.Login {
  if (provider.login) return { supported: true, needsTerminal: false }
  return {
    supported: false,
    needsTerminal: true,
    ...(provider.terminalLogin ? { command: provider.terminalLogin.command } : {}),
  }
}

function probe(
  processes: AppProcess.Interface,
  input: { executable: string; args: readonly string[]; cwd: string; env: Record<string, string> },
) {
  return processes
    .run(ChildProcess.make(input.executable, input.args, { cwd: input.cwd, env: input.env, stdin: "ignore" }), {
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
      Effect.orElseSucceed(() => ({ exitCode: -1, stdout: "", stderr: "" })),
    )
}

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [AppProcess.node, Global.node, filesystem, nodePath],
})
