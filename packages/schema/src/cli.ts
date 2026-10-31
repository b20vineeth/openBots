export * as Cli from "./cli.js"

import { Schema } from "effect"
import { optional, statics } from "./schema.js"

/**
 * Local CLIs OpenBots ships an adapter for. Their executable names and documented commands are
 * defined in code; a configured path only replaces how the adapter's own executable is found.
 */
export const ID = Schema.Literals(["codex", "claude", "gemini", "copilot", "acli"])
export type ID = typeof ID.Type

/**
 * A provider id as the API accepts it. Built-in ids come from `ID`; anything else is a custom
 * provider the user defined in config, and its commands are data rather than code.
 */
export const ProviderID = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{1,40}$/u)).annotate({
  description: "Lowercase letters, digits, and dashes, starting with a letter",
})
export type ProviderID = typeof ProviderID.Type

/** How a provider's executable was located. */
export const PathSource = Schema.Literals(["auto", "manual"])
export type PathSource = typeof PathSource.Type

/** Communication channel a CLI offers for chat. `none` means authentication only. */
export const Transport = Schema.Literals(["one-shot", "jsonl", "http", "none"])
export type Transport = typeof Transport.Type

/**
 * How a provider CLI reports one chat answer on stdout: one JSON event per line (`jsonl`), a single
 * JSON object (`json`), or plain text lines. Nothing else is parsed, so a CLI whose chat output is
 * undocumented is not offered as a chat agent.
 */
export const ChatOutput = Schema.Literals(["jsonl", "json", "text"])
export type ChatOutput = typeof ChatOutput.Type

/**
 * Distinct connection states. `unverified` is deliberately separate from `connected`: the CLI may
 * have credentials, but its documented interface does not expose a non-interactive way to prove
 * that without reading its private credential files.
 */
export const Status = Schema.Literals([
  "not_installed",
  "not_authenticated",
  "connecting",
  "connected",
  "expired",
  "error",
  "unsupported_version",
  "unverified",
])
export type Status = typeof Status.Type

export const AuthStatus = Schema.Literals(["authenticated", "unauthenticated", "unknown"])
export type AuthStatus = typeof AuthStatus.Type

export const Auth = Schema.Struct({
  status: AuthStatus,
  /** Authentication method the CLI itself reports, for example `claude.ai` or `api_key`. */
  method: optional(Schema.String),
  /** How the status was established, or why it could not be. */
  detail: optional(Schema.String),
})
export type Auth = typeof Auth.Type

export const Login = Schema.Struct({
  /** The server can start the documented login command as a controlled child process. */
  supported: Schema.Boolean,
  /** The documented flow needs an interactive terminal that the server cannot provide. */
  needsTerminal: Schema.Boolean,
  /** Documentation command to show as guidance. Never assembled from user input. */
  command: optional(Schema.String),
})
export type Login = typeof Login.Type

export const Discovery = Schema.Literals(["official", "catalog", "none"])
export type Discovery = typeof Discovery.Type

export const Info = Schema.Struct({
  id: ProviderID,
  name: Schema.String,
  /** Provider catalog id this CLI signs in for. */
  providerID: Schema.String,
  /** The command OpenBots resolves, or the configured path for a manual installation. */
  executable: Schema.String,
  /** Resolved path when the executable was found; absent when it is not installed. */
  executablePath: optional(Schema.String),
  pathSource: PathSource,
  /** True when this provider came from user config rather than a built-in adapter. */
  custom: Schema.Boolean,
  /** False for a custom provider the user has not approved; it is never executed in that state. */
  approved: Schema.Boolean,
  transport: Transport,
  documentation: Schema.String,
  status: Status,
  installed: Schema.Boolean,
  version: optional(Schema.String),
  auth: Auth,
  login: Login,
  /** Whether models come from a documented CLI command or a versioned compatibility catalog. */
  discovery: Discovery,
  /** Actionable detail for error, expired, and unsupported states. */
  message: optional(Schema.String),
})
export type Info = typeof Info.Type

export const Capability = Schema.Literals(["text", "reasoning", "vision", "tools", "structured-output"])
export type Capability = typeof Capability.Type

export const Model = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  providerID: Schema.String,
  connection: Schema.Literal("cli"),
  cliID: ProviderID,
  /** `verified` only when the CLI's own documented interface reported the model. */
  availability: Schema.Literals(["verified", "unverified"]),
  contextWindow: optional(Schema.Number),
  /** Empty when the source does not report capabilities; the UI must not infer them. */
  capabilities: Schema.Array(Capability),
  default: Schema.Boolean,
  source: Schema.Literals(["cli", "catalog"]),
  sourceURL: optional(Schema.String),
})
export type Model = typeof Model.Type

export const Models = Schema.Struct({
  /** Version of the compatibility catalog, absent when discovery is official or unavailable. */
  catalogVersion: optional(Schema.String),
  models: Schema.Array(Model),
  /** Explains why no machine-readable model list exists. */
  note: optional(Schema.String),
})
export type Models = typeof Models.Type

/**
 * A variable name a provider may read. Only names are configured; values are taken from the server
 * environment at spawn time and never stored.
 */
export const EnvironmentName = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u)).annotate({
  description: "An environment variable name, for example ANTHROPIC_API_KEY",
})
export type EnvironmentName = typeof EnvironmentName.Type

/**
 * A provider configuration edit. Fields are optional so a caller can change just the executable
 * path; an empty `executable` clears the manual path and returns the provider to PATH detection.
 *
 * `approve` is the user's explicit consent to run a custom provider's executable and arguments.
 * Changing what a custom provider runs requires it again.
 */
export const ConfigureInput = Schema.Struct({
  name: optional(Schema.String),
  executable: optional(Schema.String),
  documentation: optional(Schema.String),
  versionArgs: optional(Schema.String.pipe(Schema.Array)),
  loginArgs: optional(Schema.String.pipe(Schema.Array)),
  statusArgs: optional(Schema.String.pipe(Schema.Array)),
  /** Fixed arguments that put the CLI in non-interactive print mode; the prompt is appended. */
  chatArgs: optional(Schema.String.pipe(Schema.Array)),
  environment: optional(EnvironmentName.pipe(Schema.Array)),
  transport: optional(Transport),
  approve: optional(Schema.Boolean),
})
export type ConfigureInput = typeof ConfigureInput.Type

/**
 * Machine-local settings for one provider. Paths live here rather than in project config because
 * they describe this computer's installation, and the file is written by the server that runs the
 * CLI. No credential value is ever stored.
 */
export const ProviderSettings = Schema.Struct({
  name: optional(Schema.String),
  executable: optional(Schema.String),
  documentation: optional(Schema.String),
  versionArgs: optional(Schema.String.pipe(Schema.Array)),
  loginArgs: optional(Schema.String.pipe(Schema.Array)),
  statusArgs: optional(Schema.String.pipe(Schema.Array)),
  /** Fixed arguments for non-interactive chat. A custom provider prints its answer as plain text. */
  chatArgs: optional(Schema.String.pipe(Schema.Array)),
  /** Credential variable names this provider needs; nothing else beyond the platform allowlist. */
  environment: optional(EnvironmentName.pipe(Schema.Array)),
  transport: optional(Transport),
  disabled: optional(Schema.Boolean),
  /** User consent to run this custom provider's executable and arguments. */
  approved: optional(Schema.Boolean),
})
export type ProviderSettings = typeof ProviderSettings.Type

export const Settings = Schema.Struct({
  /** Keyed by provider id. An id with no built-in adapter is a custom provider. */
  providers: Schema.Record(Schema.String, ProviderSettings).pipe(optional),
})
export type Settings = typeof Settings.Type

export const AttemptID = Schema.String.pipe(
  Schema.brand("Cli.AttemptID"),
  Schema.annotate({ identifier: "Cli.AttemptID" }),
  statics((schema) => ({ create: () => schema.make("cli_" + crypto.randomUUID()) })),
)
export type AttemptID = typeof AttemptID.Type

const AttemptTime = Schema.Struct({
  created: Schema.Number,
  expires: Schema.Number,
})

export const Attempt = Schema.Struct({
  attemptID: AttemptID,
  /** Human-readable next step from the adapter, for example a browser sign-in prompt. */
  instructions: Schema.String,
  /** Where to complete an official browser or device-code flow, when documented. */
  url: optional(Schema.String),
  time: AttemptTime,
})
export type Attempt = typeof Attempt.Type

export const AttemptStatus = Schema.Union([
  Schema.Struct({ status: Schema.Literal("pending"), message: optional(Schema.String), time: AttemptTime }),
  Schema.Struct({ status: Schema.Literal("complete"), message: optional(Schema.String), time: AttemptTime }),
  Schema.Struct({ status: Schema.Literal("failed"), message: Schema.String, time: AttemptTime }),
  Schema.Struct({ status: Schema.Literal("expired"), message: optional(Schema.String), time: AttemptTime }),
])
  .pipe(Schema.toTaggedUnion("status"))
  .annotate({ identifier: "Cli.AttemptStatus" })
export type AttemptStatus = typeof AttemptStatus.Type
