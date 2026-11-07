export * as EnvironmentProfile from "./environment-profile.js"

import { Schema } from "effect"
import { AbsolutePath, NonNegativeInt, optional, statics } from "./schema.js"
import { ascending } from "./identifier.js"
import { Credential } from "./credential.js"
import { Model } from "./model.js"
import { ProjectV2ID } from "./project-v2-id.js"

/**
 * How an agent executes work: declared runtimes, AI selection, authorized CLI programs, tool
 * references and non-secret variables. Secrets never live here; a profile holds credential IDs.
 */
export const ID = Schema.String.pipe(
  Schema.brand("EnvironmentProfile.ID"),
  Schema.annotate({ identifier: "EnvironmentProfile.ID" }),
  statics((schema) => ({ create: () => schema.make("envp_" + ascending()) })),
)
export type ID = typeof ID.Type

export const OperatingSystem = Schema.Literals(["darwin", "linux", "win32"]).annotate({
  identifier: "EnvironmentProfile.OperatingSystem",
})
export type OperatingSystem = typeof OperatingSystem.Type

export const Scope = Schema.Literals(["global", "project"]).annotate({
  identifier: "EnvironmentProfile.Scope",
})
export type Scope = typeof Scope.Type

export const Name = Schema.Trim.pipe(
  Schema.check(Schema.isNonEmpty()),
  Schema.annotate({ identifier: "EnvironmentProfile.Name" }),
)
export type Name = typeof Name.Type

/** A runtime the profile expects, checked by executable lookup instead of running project code. */
export const Runtime = Schema.Struct({
  id: Schema.String,
  command: Schema.String,
  version: optional(Schema.String),
  /** Absent means required: an unavailable runtime fails validation. */
  required: optional(Schema.Boolean),
}).annotate({ identifier: "EnvironmentProfile.Runtime" })
export interface Runtime extends Schema.Schema.Type<typeof Runtime> {}

export const VariableName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Z_][A-Z0-9_]*$/)),
  Schema.annotate({ identifier: "EnvironmentProfile.VariableName" }),
)
export type VariableName = typeof VariableName.Type

/** A literal value is stored in the profile; a secret is a reference the credential store owns. */
export const Variable = Schema.Union([
  Schema.Struct({
    source: Schema.Literal("literal"),
    name: VariableName,
    value: Schema.String,
  }),
  Schema.Struct({
    source: Schema.Literal("secret"),
    name: VariableName,
    credentialID: Credential.ID,
  }),
])
  .pipe(Schema.toTaggedUnion("source"))
  .annotate({ identifier: "EnvironmentProfile.Variable" })
export type Variable = Schema.Schema.Type<typeof Variable>

/** An authorized external program. The executable is pinned; arguments are not a shell string. */
export const CLI = Schema.Struct({
  executable: AbsolutePath,
  args: Schema.Array(Schema.String),
  timeoutMs: NonNegativeInt,
  sandbox: Schema.Boolean,
}).annotate({ identifier: "EnvironmentProfile.CLI" })
export interface CLI extends Schema.Schema.Type<typeof CLI> {}

export const Limits = Schema.Struct({
  memoryMB: optional(NonNegativeInt),
  cpu: optional(NonNegativeInt),
}).annotate({ identifier: "EnvironmentProfile.Limits" })
export interface Limits extends Schema.Schema.Type<typeof Limits> {}

export const Profile = Schema.Struct({
  id: ID,
  name: Schema.String,
  description: optional(Schema.String),
  scope: Scope,
  /** Present exactly when scope is "project". */
  projectID: optional(ProjectV2ID),
  platforms: Schema.Array(OperatingSystem),
  runtimes: Schema.Array(Runtime),
  model: optional(Model.Ref),
  cli: optional(CLI),
  mcps: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.String),
  variables: Schema.Array(Variable),
  sandbox: Schema.Boolean,
  limits: optional(Limits),
  version: NonNegativeInt,
  time: Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt }),
}).annotate({ identifier: "EnvironmentProfile.Profile" })
export interface Profile extends Schema.Schema.Type<typeof Profile> {}

export const Document = Schema.Struct({
  version: Schema.Literal(1),
  defaultProfileID: optional(ID),
  profiles: Schema.Array(Profile),
}).annotate({ identifier: "EnvironmentProfile.Document" })
export interface Document extends Schema.Schema.Type<typeof Document> {}

export const CreateInput = Schema.Struct({
  name: Name,
  description: optional(Schema.String),
  scope: optional(Scope),
  projectID: optional(ProjectV2ID),
  platforms: optional(Schema.Array(OperatingSystem)),
  runtimes: optional(Schema.Array(Runtime)),
  model: optional(Model.Ref),
  cli: optional(CLI),
  mcps: optional(Schema.Array(Schema.String)),
  skills: optional(Schema.Array(Schema.String)),
  variables: optional(Schema.Array(Variable)),
  sandbox: optional(Schema.Boolean),
  limits: optional(Limits),
}).annotate({ identifier: "EnvironmentProfile.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdateInput = Schema.Struct({
  profileID: ID,
  name: optional(Name),
  description: optional(Schema.NullOr(Schema.String)),
  runtimes: optional(Schema.Array(Runtime)),
  model: optional(Schema.NullOr(Model.Ref)),
  cli: optional(Schema.NullOr(CLI)),
  mcps: optional(Schema.Array(Schema.String)),
  skills: optional(Schema.Array(Schema.String)),
  variables: optional(Schema.Array(Variable)),
  sandbox: optional(Schema.Boolean),
  limits: optional(Schema.NullOr(Limits)),
  platforms: optional(Schema.Array(OperatingSystem)),
}).annotate({ identifier: "EnvironmentProfile.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

/**
 * A portable definition. It deliberately has no ID, no project association, no permission policy
 * and no variable values: an imported file describes requirements, not authority.
 */
export const Export = Schema.Struct({
  kind: Schema.Literal("openbots.environment-profile"),
  version: Schema.Literal(1),
  name: Schema.String,
  description: optional(Schema.String),
  platforms: Schema.Array(OperatingSystem),
  runtimes: Schema.Array(Runtime),
  model: optional(Model.Ref),
  cli: optional(CLI),
  mcps: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.String),
  /** Names only, so a reader knows which values to supply. */
  variableNames: Schema.Array(Schema.String),
  sandbox: Schema.Boolean,
  limits: optional(Limits),
}).annotate({ identifier: "EnvironmentProfile.Export" })
export interface Export extends Schema.Schema.Type<typeof Export> {}

/** A built-in starting point. Templates are editable data, never installed automatically. */
export const Template = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  runtimes: Schema.Array(Runtime),
}).annotate({ identifier: "EnvironmentProfile.Template" })
export interface Template extends Schema.Schema.Type<typeof Template> {}

export const Templates: ReadonlyArray<Template> = [
  {
    id: "java",
    name: "Java Developer",
    description: "Java 17/21 with Maven and Gradle",
    runtimes: [
      { id: "java", command: "java", version: "17", required: true },
      { id: "maven", command: "mvn", required: false },
      { id: "gradle", command: "gradle", required: false },
    ],
  },
  {
    id: "spring-boot",
    name: "Spring Boot Developer",
    description: "Java, Maven and a JUnit-capable JVM",
    runtimes: [
      { id: "java", command: "java", version: "21", required: true },
      { id: "maven", command: "mvn", required: true },
    ],
  },
  {
    id: "node",
    name: "Node.js Developer",
    description: "Node.js with npm and pnpm",
    runtimes: [
      { id: "node", command: "node", version: "20", required: true },
      { id: "npm", command: "npm", required: false },
      { id: "pnpm", command: "pnpm", required: false },
    ],
  },
  {
    id: "typescript",
    name: "TypeScript Developer",
    description: "TypeScript with Bun and Node.js",
    runtimes: [
      { id: "bun", command: "bun", required: true },
      { id: "node", command: "node", required: false },
    ],
  },
  {
    id: "python",
    name: "Python Developer",
    description: "Python with pip and virtual environments",
    runtimes: [
      { id: "python", command: "python3", version: "3.11", required: true },
      { id: "pip", command: "pip3", required: false },
    ],
  },
  {
    id: "flutter",
    name: "Flutter Developer",
    description: "Flutter SDK with Dart",
    runtimes: [
      { id: "flutter", command: "flutter", required: true },
      { id: "dart", command: "dart", required: true },
    ],
  },
  {
    id: "aws",
    name: "AWS Developer",
    description: "AWS CLI using credentials the credential store owns",
    runtimes: [{ id: "aws", command: "aws", required: true }],
  },
  {
    id: "docker",
    name: "Docker Developer",
    description: "Docker CLI and its engine",
    runtimes: [{ id: "docker", command: "docker", required: true }],
  },
  {
    id: "kubernetes",
    name: "Kubernetes Developer",
    description: "kubectl for the selected context",
    runtimes: [{ id: "kubectl", command: "kubectl", required: true }],
  },
  {
    id: "local-ai",
    name: "Local AI Developer",
    description: "A local model server such as Ollama or LM Studio",
    runtimes: [{ id: "ollama", command: "ollama", required: false }],
  },
  {
    id: "custom-cli",
    name: "Custom CLI Agent",
    description: "A user-supplied executable with explicit arguments",
    runtimes: [],
  },
]
