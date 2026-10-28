export * as Cli from "./cli.js"

import { Schema } from "effect"
import { optional, statics } from "./schema.js"

/**
 * Local CLIs that OpenBots can detect and authenticate. The set is fixed: adapters map these
 * identities to allowlisted executables and documented commands, so a client can never ask the
 * server to run an arbitrary program.
 */
export const ID = Schema.Literals(["codex", "claude", "gemini", "copilot"])
export type ID = typeof ID.Type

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
  id: ID,
  name: Schema.String,
  /** Provider catalog id this CLI signs in for. */
  providerID: Schema.String,
  executable: Schema.String,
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
  cliID: ID,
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
