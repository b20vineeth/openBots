export * as ExtensionRepository from "./extension-repository.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const Kind = Schema.Literals(["mcp", "skill", "plugin"]).annotate({
  identifier: "ExtensionRepository.Kind",
  description: "The kind of component a repository provides.",
})
export type Kind = typeof Kind.Type

export const ReferenceType = Schema.Literals(["branch", "tag", "commit"]).annotate({
  identifier: "ExtensionRepository.ReferenceType",
})
export type ReferenceType = typeof ReferenceType.Type

export const GitReference = Schema.Struct({
  type: ReferenceType,
  value: Schema.String,
}).annotate({ identifier: "ExtensionRepository.GitReference" })
export type GitReference = typeof GitReference.Type

export const Transport = Schema.Literals(["stdio", "http", "sse"]).annotate({
  identifier: "ExtensionRepository.Transport",
  description: "The transport a detected MCP server speaks.",
})
export type Transport = typeof Transport.Type

export const Requirement = Schema.Struct({
  /** `runtime`, `dependency`, `environment`, `permission`, or `script`. */
  kind: Schema.String,
  name: Schema.String,
  /** Whether installation cannot proceed without it. */
  required: Schema.Boolean,
  detail: optional(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Requirement" })
export type Requirement = typeof Requirement.Type

export const Script = Schema.Struct({
  /** `install`, `postinstall`, `prepare`, or the entry point that would be executed. */
  name: Schema.String,
  /** The command a package manager or runtime would run, when the repository states one. */
  command: optional(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Script" })
export type Script = typeof Script.Type

export const Compatibility = Schema.Literals(["compatible", "unsupported", "needs-review"]).annotate({
  identifier: "ExtensionRepository.Compatibility",
})
export type Compatibility = typeof Compatibility.Type

export const Candidate = Schema.Struct({
  /** Stable within a preview: kind plus the repository-relative location. */
  id: Schema.String,
  kind: Kind,
  name: Schema.String,
  description: optional(Schema.String),
  /** The repository-relative directory that holds the component. */
  directory: Schema.String,
  compatibility: Compatibility,
  /** Why the component is unsupported or needs review; empty when compatible. */
  compatibilityDetail: optional(Schema.String),
  transport: optional(Transport),
  /** The command an MCP server would start with, or the plugin entry point. */
  entrypoint: optional(Schema.String),
  /** Argument list for a stdio MCP server's command. */
  args: optional(Schema.Array(Schema.String)),
  requirements: Schema.Array(Requirement),
  scripts: Schema.Array(Script),
  /** Repository-relative files the component needs when it is installed. */
  files: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Candidate" })
export type Candidate = typeof Candidate.Type

export const Repository = Schema.Struct({
  /** The URL exactly as the user supplied it. */
  input: Schema.String,
  /** The URL a browser would open, with any web path removed. */
  webUrl: Schema.String,
  /** The URL Git clones from. */
  cloneUrl: Schema.String,
  host: Schema.String,
  /** The repository path without a `.git` suffix. */
  path: Schema.String,
}).annotate({ identifier: "ExtensionRepository.Repository" })
export type Repository = typeof Repository.Type

export const Preview = Schema.Struct({
  repository: Repository,
  reference: optional(GitReference),
  /** The branch, tag, or commit the clone resolved to. */
  commit: Schema.String,
  subdirectory: optional(Schema.String),
  candidates: Schema.Array(Candidate),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Preview" })
export type Preview = typeof Preview.Type

export const Phase = Schema.Literals([
  "validating-url",
  "checking-git",
  "connecting",
  "cloning",
  "inspecting-files",
  "detecting-components",
  "checking-compatibility",
  "awaiting-approval",
  "installing",
  "registering",
  "verifying",
  "completed",
  "failed",
  "cancelled",
]).annotate({ identifier: "ExtensionRepository.Phase" })
export type Phase = typeof Phase.Type

export const Progress = Schema.Struct({
  phase: Phase,
  detail: optional(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Progress" })
export type Progress = typeof Progress.Type

export const Approval = Schema.Struct({
  /** Identifies the user who approved the installation; installation refuses without it. */
  approvedBy: Schema.String,
  /** Candidate ids the user selected from the preview. */
  candidates: Schema.Array(Schema.String),
  /** Whether the user authorized dependency installation and lifecycle scripts. */
  allowScripts: Schema.Boolean,
  /** Whether the user authorized installing a component's dependencies. */
  allowDependencies: optional(Schema.Boolean),
  /** Whether the user authorized exposing a component's required credentials to it. */
  allowCredentials: optional(Schema.Boolean),
}).annotate({ identifier: "ExtensionRepository.Approval" })
export type Approval = typeof Approval.Type

/** Everything a person needs in order to decide about one candidate. No secret values are included. */
export const ApprovalRequest = Schema.Struct({
  candidate: Schema.String,
  kind: Kind,
  name: Schema.String,
  /** The repository or marketplace the component comes from. Credentials are never part of it. */
  source: Schema.String,
  commit: Schema.String,
  publisher: optional(Schema.String),
  scope: Schema.Literal("project"),
  compatibility: Compatibility,
  /** The categories the project policy was asked about. */
  permissions: Schema.Array(Schema.String),
  /** Repository-relative files that would be copied or executed. */
  files: Schema.Array(Schema.String),
  commands: Schema.Array(Schema.String),
  scripts: Schema.Array(Script),
  dependencies: Schema.Array(Schema.String),
  /** Names only: values are never read, shown, or stored here. */
  environment: Schema.Array(Schema.String),
  credentials: Schema.Boolean,
  submodules: Schema.Boolean,
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "ExtensionRepository.ApprovalRequest" })
export type ApprovalRequest = typeof ApprovalRequest.Type

export const Installed = Schema.Struct({
  id: Schema.String,
  kind: Kind,
  name: Schema.String,
  /** Where the component now lives, or the MCP server name it registered as. */
  location: Schema.String,
}).annotate({ identifier: "ExtensionRepository.Installed" })
export type Installed = typeof Installed.Type

export const ErrorCode = Schema.Literals([
  "INVALID_GIT_URL",
  "UNSUPPORTED_PROTOCOL",
  "LOCAL_NETWORK_TARGET",
  "GIT_UNAVAILABLE",
  "AUTHENTICATION_REQUIRED",
  "REPOSITORY_NOT_FOUND",
  "CLONE_FAILED",
  "CLONE_TIMEOUT",
  "REPOSITORY_TOO_LARGE",
  "UNSUPPORTED_REFERENCE",
  "INVALID_SUBDIRECTORY",
  "SUBMODULES_NOT_ALLOWED",
  "INVALID_SYMLINK",
  "PATH_TRAVERSAL",
  "NO_COMPATIBLE_COMPONENTS",
  "MISSING_DEPENDENCIES",
  "UNSUPPORTED_PLUGIN_API",
  "PERMISSION_DENIED",
  "INSTALLATION_DISABLED",
  "INSTALLATION_FAILED",
  "VERIFICATION_FAILED",
  "CANCELLED",
]).annotate({ identifier: "ExtensionRepository.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type

export const Failure = Schema.Struct({
  code: ErrorCode,
  message: Schema.String,
  /** Credential-free detail suitable for logs and the UI. */
  detail: optional(Schema.String),
}).annotate({ identifier: "ExtensionRepository.Failure" })
export type Failure = typeof Failure.Type
