export * as EnvironmentProfile from "./environment-profile.js"

import { Context, Effect, Layer, Option, Schema } from "effect"
import path from "path"
import { rename } from "fs/promises"
import { Global } from "@openbots/util/global"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import {
  CreateInput,
  Document,
  Export,
  ID,
  OperatingSystem,
  Profile,
  Template,
  Templates,
  UpdateInput,
  Variable,
} from "@openbots/schema/environment-profile"

export { Template, Templates }
export const filename = "environment-profiles.json"

/** A rejected operation carries the field it concerns so a settings form can highlight it. */
export type Rejection = { readonly ok: false; readonly message: string; readonly field?: string }
export type Outcome<T> = { readonly ok: true; readonly value: T } | Rejection

export const empty: Document = { version: 1, profiles: [] }

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const decodeDocument = Schema.decodeUnknownOption(Document)
const decodeExport = Schema.decodeUnknownOption(Export)

/** A hand-edited or truncated file yields an empty document instead of taking the profile list down. */
export function fromJson(text: string): Document {
  if (!text.trim()) return empty
  const raw = decodeJson(text)
  if (Option.isNone(raw)) return empty
  return Option.getOrElse(decodeDocument(raw.value), () => empty)
}

const reject = (message: string, field?: string): Rejection => ({ ok: false, message, field })

/** Profiles are addressed by name in the settings list, so two identical names would be ambiguous. */
function nameTaken(document: Document, name: string, except?: ID) {
  return document.profiles.some(
    (profile) => profile.id !== except && profile.name.toLowerCase() === name.trim().toLowerCase(),
  )
}

function requireProfile(document: Document, profileID: ID): Outcome<Profile> {
  const profile = document.profiles.find((item) => item.id === profileID)
  return profile ? { ok: true, value: profile } : reject(`No environment profile with id ${profileID}`, "profileID")
}

export function createProfile(
  document: Document,
  input: CreateInput,
): Outcome<{ document: Document; profile: Profile }> {
  const name = input.name.trim()
  if (!name) return reject("Profile name cannot be empty", "name")
  if (nameTaken(document, name)) return reject(`An environment profile named '${name}' already exists`, "name")

  const scope = input.scope ?? "global"
  if (scope === "project" && !input.projectID) return reject("A project profile requires projectID", "projectID")
  if (scope === "global" && input.projectID)
    return reject("A global profile cannot be associated with a project", "projectID")

  const now = Date.now()
  const profile: Profile = {
    id: ID.create(),
    name,
    description: input.description,
    scope,
    projectID: input.projectID,
    platforms: input.platforms ?? ["darwin", "linux", "win32"],
    runtimes: input.runtimes ?? [],
    model: input.model,
    cli: input.cli,
    mcps: input.mcps ?? [],
    skills: input.skills ?? [],
    variables: input.variables ?? [],
    sandbox: input.sandbox ?? true,
    limits: input.limits,
    version: 1,
    time: { created: now, updated: now },
  }

  return { ok: true, value: { document: { ...document, profiles: [...document.profiles, profile] }, profile } }
}

/** Only execution inputs bump the version; renaming a profile does not invalidate captured runs. */
function changesExecution(input: UpdateInput) {
  return (
    input.runtimes !== undefined ||
    input.cli !== undefined ||
    input.model !== undefined ||
    input.variables !== undefined ||
    input.sandbox !== undefined ||
    input.limits !== undefined ||
    input.platforms !== undefined
  )
}

export function updateProfile(
  document: Document,
  input: UpdateInput,
): Outcome<{ document: Document; profile: Profile }> {
  const found = requireProfile(document, input.profileID)
  if (!found.ok) return found
  const current = found.value

  const name = input.name !== undefined ? input.name.trim() : current.name
  if (!name) return reject("Profile name cannot be empty", "name")
  if (nameTaken(document, name, current.id))
    return reject(`An environment profile named '${name}' already exists`, "name")

  const next: Profile = {
    ...current,
    name,
    description: input.description !== undefined ? (input.description ?? undefined) : current.description,
    runtimes: input.runtimes ?? current.runtimes,
    model: input.model !== undefined ? (input.model ?? undefined) : current.model,
    cli: input.cli !== undefined ? (input.cli ?? undefined) : current.cli,
    mcps: input.mcps ?? current.mcps,
    skills: input.skills ?? current.skills,
    variables: input.variables ?? current.variables,
    sandbox: input.sandbox ?? current.sandbox,
    limits: input.limits !== undefined ? (input.limits ?? undefined) : current.limits,
    platforms: input.platforms ?? current.platforms,
    version: changesExecution(input) ? current.version + 1 : current.version,
    time: { created: current.time.created, updated: Date.now() },
  }

  return {
    ok: true,
    value: {
      document: { ...document, profiles: document.profiles.map((item) => (item.id === current.id ? next : item)) },
      profile: next,
    },
  }
}

export function duplicateProfile(
  document: Document,
  profileID: ID,
  name: string,
): Outcome<{ document: Document; profile: Profile }> {
  const found = requireProfile(document, profileID)
  if (!found.ok) return found
  return createProfile(document, {
    name,
    description: found.value.description,
    scope: found.value.scope,
    projectID: found.value.projectID,
    platforms: found.value.platforms,
    runtimes: found.value.runtimes,
    model: found.value.model,
    cli: found.value.cli,
    mcps: found.value.mcps,
    skills: found.value.skills,
    variables: found.value.variables,
    sandbox: found.value.sandbox,
    limits: found.value.limits,
  })
}

export function removeProfile(document: Document, profileID: ID): Outcome<{ document: Document }> {
  const found = requireProfile(document, profileID)
  if (!found.ok) return found
  return {
    ok: true,
    value: {
      document: {
        ...document,
        defaultProfileID: document.defaultProfileID === profileID ? undefined : document.defaultProfileID,
        profiles: document.profiles.filter((item) => item.id !== profileID),
      },
    },
  }
}

/** Only a global profile can be the machine-wide default; a project profile answers for its project. */
export function setDefaultProfile(document: Document, profileID: ID | null): Outcome<{ document: Document }> {
  if (profileID === null) return { ok: true, value: { document: { ...document, defaultProfileID: undefined } } }
  const found = requireProfile(document, profileID)
  if (!found.ok) return found
  if (found.value.scope !== "global") return reject("Only a global profile can be the default", "scope")
  return { ok: true, value: { document: { ...document, defaultProfileID: profileID } } }
}

export type Resolved = {
  readonly profile: Profile
  /** The version a task captured at launch; a later edit must not rewrite a running task. */
  readonly capturedVersion: number
  readonly source: "project" | "default"
}

/**
 * Resolution order: the project's own profile, then the global default. A profile from another
 * project is never a candidate, so one project cannot select another's environment.
 */
export function resolveFrom(document: Document, projectID?: string): Resolved | undefined {
  const project = document.profiles
    .filter((profile) => profile.scope === "project" && projectID !== undefined && profile.projectID === projectID)
    .sort((a, b) => b.time.updated - a.time.updated)[0]
  if (project) return { profile: project, capturedVersion: project.version, source: "project" }

  const preferred = document.defaultProfileID
    ? document.profiles.find((profile) => profile.id === document.defaultProfileID && profile.scope === "global")
    : undefined
  if (preferred) return { profile: preferred, capturedVersion: preferred.version, source: "default" }
  return undefined
}

export type Issue = {
  readonly kind: "platform" | "missing-runtime" | "optional-runtime" | "missing-cli" | "missing-secret"
  readonly detail: string
  readonly blocking: boolean
}

export type Validation = { readonly ok: boolean; readonly issues: ReadonlyArray<Issue> }

export type Probe = {
  readonly platform: OperatingSystem
  readonly commandAvailable: (command: string) => boolean
  readonly pathExists: (file: string) => boolean
  readonly credentialIDs: ReadonlySet<string>
}

/**
 * Validation is a lookup, not an execution: it checks that declared executables resolve and that
 * referenced credentials exist. Nothing from the profile is run to decide whether it is valid.
 */
export function validateProfile(profile: Profile, probe: Probe): Validation {
  const issues: Issue[] = []

  if (!profile.platforms.includes(probe.platform))
    issues.push({
      kind: "platform",
      detail: `Profile supports ${profile.platforms.join(", ")} but this machine is ${probe.platform}`,
      blocking: true,
    })

  for (const runtime of profile.runtimes) {
    if (probe.commandAvailable(runtime.command)) continue
    issues.push({
      kind: runtime.required === false ? "optional-runtime" : "missing-runtime",
      detail: `${runtime.id} ('${runtime.command}') was not found on PATH`,
      blocking: runtime.required !== false,
    })
  }

  if (profile.cli && !probe.pathExists(profile.cli.executable))
    issues.push({
      kind: "missing-cli",
      detail: `Configured executable is missing: ${profile.cli.executable}`,
      blocking: true,
    })

  for (const variable of profile.variables) {
    if (variable.source !== "secret") continue
    if (probe.credentialIDs.has(variable.credentialID)) continue
    issues.push({
      kind: "missing-secret",
      detail: `${variable.name} references a credential that is not stored: ${variable.credentialID}`,
      blocking: true,
    })
  }

  return { ok: !issues.some((issue) => issue.blocking), issues }
}

/** Variable names only: a validation message or log line must never carry a resolved secret. */
export function variableNames(profile: Profile): ReadonlyArray<string> {
  return profile.variables.map((variable) => variable.name)
}

export function resolveVariables(
  profile: Profile,
  credentials: ReadonlyMap<string, string>,
): Outcome<Record<string, string>> {
  const values: Record<string, string> = {}
  for (const variable of profile.variables) {
    if (variable.source === "literal") {
      values[variable.name] = variable.value
      continue
    }
    const secret = credentials.get(variable.credentialID)
    if (secret === undefined) return reject(`${variable.name} references an unavailable credential`, variable.name)
    values[variable.name] = secret
  }
  return { ok: true, value: values }
}

/** Everything a portable file may say about a profile, with every value withheld. */
export function exportProfile(profile: Profile): Export {
  return {
    kind: "openbots.environment-profile",
    version: 1,
    name: profile.name,
    description: profile.description,
    platforms: profile.platforms,
    runtimes: profile.runtimes,
    model: profile.model,
    cli: profile.cli,
    mcps: profile.mcps,
    skills: profile.skills,
    variableNames: variableNames(profile),
    sandbox: profile.sandbox,
    limits: profile.limits,
  }
}

/** Keys an imported file may never set: they would smuggle in authority or plaintext secrets. */
const forbidden = new Set([
  "value",
  "credentialid",
  "credential",
  "secret",
  "secrets",
  "token",
  "password",
  "apikey",
  "permissions",
  "permissionpolicy",
  "projectid",
])

function containsForbiddenKey(input: unknown): boolean {
  if (Array.isArray(input)) return input.some(containsForbiddenKey)
  if (input === null || typeof input !== "object") return false
  return Object.entries(input).some(([key, value]) => forbidden.has(key.toLowerCase()) || containsForbiddenKey(value))
}

/**
 * An import is untrusted input. It arrives with no project association, no permission policy, no
 * variable values and the sandbox forced on, so importing a file cannot widen what an agent may do.
 */
export function importProfile(document: Document, raw: unknown, name?: string): Outcome<{ document: Document; profile: Profile }> {
  if (containsForbiddenKey(raw)) return reject("Imported profiles cannot carry values, secrets or permissions")
  // A file arrives as JSON, so normalize away `undefined` members the schema never sees.
  const decoded = decodeExport(JSON.parse(JSON.stringify(raw)))
  if (Option.isNone(decoded)) return reject("Not a valid OpenBots environment profile file")
  const source = decoded.value
  return createProfile(document, {
    name: (name ?? source.name).trim(),
    description: source.description,
    scope: "global",
    platforms: source.platforms,
    runtimes: source.runtimes,
    model: source.model,
    cli: source.cli,
    mcps: source.mcps,
    skills: source.skills,
    variables: [],
    sandbox: true,
    limits: source.limits,
  })
}

export interface Interface {
  readonly list: () => Effect.Effect<ReadonlyArray<Profile>>
  readonly get: (profileID: ID) => Effect.Effect<Profile | undefined>
  readonly create: (input: CreateInput) => Effect.Effect<Outcome<Profile>>
  readonly update: (input: UpdateInput) => Effect.Effect<Outcome<Profile>>
  readonly duplicate: (profileID: ID, name: string) => Effect.Effect<Outcome<Profile>>
  readonly remove: (profileID: ID) => Effect.Effect<Outcome<void>>
  readonly setDefault: (profileID: ID | null) => Effect.Effect<Outcome<void>>
  readonly resolve: (projectID?: string) => Effect.Effect<Resolved | undefined>
  readonly validate: (input: { profileID: ID; probe: Probe }) => Effect.Effect<Outcome<Validation>>
  readonly export: (profileID: ID) => Effect.Effect<Outcome<Export>>
  readonly import: (raw: unknown, name?: string) => Effect.Effect<Outcome<Profile>>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/EnvironmentProfile") {}

export type Store = {
  readonly read: Effect.Effect<Document>
  readonly write: (document: Document) => Effect.Effect<void>
}

/** The profile document is machine-local, so it lives beside the other config files. */
export function fileStore(directory: string): Store {
  const target = path.join(directory, filename)
  return {
    read: Effect.promise(async () => {
      const file = Bun.file(target)
      if (!(await file.exists())) return empty
      return fromJson(await file.text())
    }).pipe(Effect.orElseSucceed(() => empty)),
    write: (document) =>
      Effect.promise(async () => {
        const temporary = `${target}.${crypto.randomUUID()}.tmp`
        await Bun.write(temporary, `${JSON.stringify(document, null, 2)}\n`)
        // A rename keeps the previous document intact if the process dies mid-write.
        await rename(temporary, target)
      }).pipe(Effect.orDie),
  }
}

export function layerWith(store: Store) {
  return Layer.effect(
    Service,
    Effect.gen(function* () {
      const list = () => store.read.pipe(Effect.map((document) => document.profiles))
      const save = <T>(document: Document, value: T) => store.write(document).pipe(Effect.as(value))

      return Service.of({
        list,
        get: (profileID) =>
          store.read.pipe(Effect.map((document) => document.profiles.find((profile) => profile.id === profileID))),
        create: (input) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = createProfile(document, input)
            if (!outcome.ok) return outcome
            yield* store.write(outcome.value.document)
            return { ok: true as const, value: outcome.value.profile }
          }),
        update: (input) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = updateProfile(document, input)
            if (!outcome.ok) return outcome
            yield* store.write(outcome.value.document)
            return { ok: true as const, value: outcome.value.profile }
          }),
        duplicate: (profileID, name) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = duplicateProfile(document, profileID, name)
            if (!outcome.ok) return outcome
            yield* store.write(outcome.value.document)
            return { ok: true as const, value: outcome.value.profile }
          }),
        remove: (profileID) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = removeProfile(document, profileID)
            if (!outcome.ok) return outcome
            yield* store.write(outcome.value.document)
            return { ok: true as const, value: undefined }
          }),
        setDefault: (profileID) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = setDefaultProfile(document, profileID)
            if (!outcome.ok) return outcome
            yield* store.write(outcome.value.document)
            return { ok: true as const, value: undefined }
          }),
        resolve: (projectID) => store.read.pipe(Effect.map((document) => resolveFrom(document, projectID))),
        validate: (input) =>
          store.read.pipe(
            Effect.map((document) => {
              const profile = document.profiles.find((item) => item.id === input.profileID)
              if (!profile) return reject(`No environment profile with id ${input.profileID}`, "profileID")
              return { ok: true as const, value: validateProfile(profile, input.probe) }
            }),
          ),
        export: (profileID) =>
          store.read.pipe(
            Effect.map((document) => {
              const profile = document.profiles.find((item) => item.id === profileID)
              if (!profile) return reject(`No environment profile with id ${profileID}`, "profileID")
              return { ok: true as const, value: exportProfile(profile) }
            }),
          ),
        import: (raw, name) =>
          Effect.gen(function* () {
            const document = yield* store.read
            const outcome = importProfile(document, raw, name)
            if (!outcome.ok) return outcome
            yield* save(outcome.value.document, undefined)
            return { ok: true as const, value: outcome.value.profile }
          }),
      })
    }),
  )
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    return yield* Layer.build(layerWith(fileStore(global.config))).pipe(
      Effect.map((context) => Context.get(context, Service)),
    )
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })

/** Exported for callers that build a variable reference rather than a whole profile. */
export type { Variable }
