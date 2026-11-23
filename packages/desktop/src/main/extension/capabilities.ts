export * as Capabilities from "./capabilities.js"

/**
 * Capability grants for GUI extensions.
 *
 * A manifest only *declares* what an extension needs; this table records what a person approved, and
 * every runtime check answers from it. Approvals are scoped either to the application or to one
 * project, and a project approval never applies anywhere else. The grants are pure data so a caller
 * can persist and reload them without this module owning storage. A journal that cannot be decoded
 * yields no grants: damage to the file can only deny capability, never grant it.
 */

import { Option, Schema } from "effect"

/** Where an approval applies. Application approvals cover app-scoped access; project approvals cover one project. */
export type Scope = "application" | "project"

/** An approval admits the named capabilities; an explicit denial refuses them for the same scope. */
export type Status = "granted" | "denied"

export type Entry = {
  readonly permissions: ReadonlyArray<string>
  readonly status: Status
  /** When the person approved or denied this exact set. */
  readonly approved: number
  /**
   * The installed version the decision was made for. A project approval deliberately does not carry
   * over to a later installation: a newer build must be approved again before it reaches a project.
   * Legacy application approvals decode with an empty identity and keep their per-permission meaning.
   */
  readonly installation: string
}

/** One project's approvals for one extension, keyed by the trusted project id. */
export type ProjectEntries = Readonly<Record<string, Entry>>

export type AuditAction = "granted" | "revoked" | "allowed" | "denied" | "reset"

export type Audit = {
  readonly extension: string
  readonly permission: string
  readonly action: AuditAction
  readonly at: number
  /** The scope the decision was made in. */
  readonly scope: Scope
  /** The trusted project id a decision was made for, never an extension-supplied value. */
  readonly project?: string
  /** The invocation that asked, when the decision answered one. */
  readonly invocation?: string
  /** Why the decision refused, when it did. Never a secret or a payload. */
  readonly reason?: string
}

export type Journal = {
  readonly version: 2
  /** Application-level approvals, by extension id. */
  readonly grants: Readonly<Record<string, Entry>>
  /** Project-level approvals, by extension id and trusted project id. */
  readonly projects: Readonly<Record<string, ProjectEntries>>
  readonly audit: ReadonlyArray<Audit>
}

export class Denied extends Error {
  readonly code = "capabilityDenied"

  constructor(
    readonly extension: string,
    readonly permission: string,
    readonly reason?: string,
    readonly project?: string,
  ) {
    super(`${extension} is not approved for ${permission}${project === undefined ? "" : ` in this project`}, so the capability is denied.`)
  }
}

const EntrySchema = Schema.Struct({
  permissions: Schema.Array(Schema.String),
  status: Schema.optionalKey(Schema.Literals(["granted", "denied"])),
  approved: Schema.Number,
  installation: Schema.optionalKey(Schema.String),
})

const AuditSchema = Schema.Struct({
  extension: Schema.String,
  permission: Schema.String,
  action: Schema.Literals(["granted", "revoked", "allowed", "denied", "reset"]),
  at: Schema.Number,
  scope: Schema.optionalKey(Schema.Literals(["application", "project"])),
  project: Schema.optionalKey(Schema.String),
  invocation: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
})

// Version 1 stored `{ grants, audit }` with no project table and no installation identity. It still
// decodes, so upgrading the app never wipes an approval a person already made.
const Stored = Schema.Struct({
  version: Schema.optionalKey(Schema.Number),
  grants: Schema.optionalKey(Schema.Record(Schema.String, EntrySchema)),
  projects: Schema.optionalKey(Schema.Record(Schema.String, Schema.Record(Schema.String, EntrySchema))),
  audit: Schema.optionalKey(Schema.Array(AuditSchema)),
})

const empty: Journal = { version: 2, grants: {}, projects: {}, audit: [] }

const limit = 512

/** Decodes a stored journal. Unreadable or malformed text yields no grants rather than an error. */
export function load(text: string | undefined): Journal {
  if (!text) return empty
  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(Stored))(text)

  return Option.match(decoded, {
    onNone: () => empty,
    onSome: (stored) => ({
      version: 2,
      grants: Object.fromEntries(Object.entries(stored.grants ?? {}).map(([id, entry]) => [id, normalize(entry)])),
      projects: Object.fromEntries(
        Object.entries(stored.projects ?? {}).map(([id, entries]) => [
          id,
          Object.fromEntries(Object.entries(entries).map(([project, entry]) => [project, normalize(entry)])),
        ]),
      ),
      audit: (stored.audit ?? []).map((entry) => ({
        ...entry,
        scope: entry.scope ?? "application",
      })),
    }),
  })
}

function normalize(entry: typeof EntrySchema.Type): Entry {
  return {
    permissions: entry.permissions,
    status: entry.status ?? "granted",
    approved: entry.approved,
    installation: entry.installation ?? "",
  }
}

export function serialize(journal: Journal) {
  return JSON.stringify(journal)
}

/** The permissions a scope holds: only an approval admits anything. */
export function granted(journal: Journal, extension: string, project?: string) {
  const value = entryOf(journal, extension, project)

  return value?.status === "granted" ? value.permissions : []
}

/** The permissions an explicit denial refuses in a scope. */
export function denied(journal: Journal, extension: string, project?: string) {
  const value = entryOf(journal, extension, project)

  return value?.status === "denied" ? value.permissions : []
}

/** The installation a decision was recorded for, when one was recorded. */
export function installation(journal: Journal, extension: string, project?: string) {
  return entryOf(journal, extension, project)?.installation
}

/** The declared permissions a person has not approved in this scope yet. Any entry here blocks activation. */
export function pending(journal: Journal, extension: string, declared: ReadonlyArray<string>, project?: string) {
  const approved = granted(journal, extension, project)

  return declared.filter((permission) => !approved.includes(permission))
}

/** Every project with an entry for this extension. */
export function projects(journal: Journal, extension: string) {
  return Object.keys(journal.projects[extension] ?? {})
}

/**
 * Approves exactly the permissions named in one scope.
 *
 * Application approvals are additive and idempotent per permission, so replaying an old approval
 * grants nothing new. A project approval is bound to the installation that was approved: when the
 * installed version changed, the old approval is reset instead of silently covering the new build.
 */
export function grant(
  journal: Journal,
  extension: string,
  permissions: ReadonlyArray<string>,
  at: number,
  options: { readonly project?: string; readonly installation?: string } = {},
): Journal {
  return write(journal, extension, permissions, "granted", at, options)
}

/** Refuses exactly the permissions named in one scope. A denial outranks any older approval. */
export function deny(
  journal: Journal,
  extension: string,
  permissions: ReadonlyArray<string>,
  at: number,
  options: { readonly project?: string; readonly installation?: string } = {},
): Journal {
  return write(journal, extension, permissions, "denied", at, options)
}

function write(
  journal: Journal,
  extension: string,
  permissions: ReadonlyArray<string>,
  status: Status,
  at: number,
  options: { readonly project?: string; readonly installation?: string },
): Journal {
  const project = options.project
  const installation = options.installation ?? ""
  const current = entryOf(journal, extension, project)
  const reset = project !== undefined && current !== undefined && current.installation !== installation
  const before = reset ? [] : (current?.status === status ? current.permissions : [])
  const added = permissions.filter((permission) => !before.includes(permission))

  // The opposite list loses whatever this decision now names: granting lifts a denial and vice versa.
  if (added.length === 0 && !reset) return journal

  const next: Entry = {
    permissions: [...before, ...added],
    status,
    approved: at,
    installation,
  }

  return {
    version: 2,
    grants: project === undefined ? { ...journal.grants, [extension]: next } : journal.grants,
    projects:
      project === undefined
        ? journal.projects
        : {
            ...journal.projects,
            [extension]: { ...journal.projects[extension], [project]: next },
          },
    audit: [
      ...journal.audit,
      ...(reset
        ? [
            {
              extension,
              permission: permissions.join(","),
              action: "reset" as const,
              at,
              scope: "project" as const,
              project,
              reason: "installation",
            },
          ]
        : []),
      ...added.map((permission) => ({
        extension,
        permission,
        action: status === "granted" ? ("granted" as const) : ("denied" as const),
        at,
        scope: project === undefined ? ("application" as const) : ("project" as const),
        ...(project === undefined ? {} : { project }),
      })),
    ].slice(-limit),
  }
}

export function revoke(
  journal: Journal,
  extension: string,
  permission: string,
  at: number,
  options: { readonly project?: string } = {},
): Journal {
  const project = options.project
  const current = entryOf(journal, extension, project)

  if (!current || !current.permissions.includes(permission)) return journal

  const permissions = current.permissions.filter((item) => item !== permission)
  const grants =
    project === undefined
      ? permissions.length === 0
        ? without(journal.grants, extension)
        : { ...journal.grants, [extension]: { ...current, permissions, approved: at } }
      : journal.grants

  const entries =
    project === undefined
      ? journal.projects
      : permissions.length === 0
        ? withoutProject(journal.projects, extension, project)
        : {
            ...journal.projects,
            [extension]: { ...journal.projects[extension], [project]: { ...current, permissions, approved: at } },
          }

  return {
    version: 2,
    grants,
    projects: entries,
    audit: [
      ...journal.audit,
      {
        extension,
        permission,
        action: "revoked" as const,
        at,
        scope: (project === undefined ? "application" : "project") as Scope,
        ...(project === undefined ? {} : { project }),
      },
    ].slice(-limit),
  }
}

/** Removes every approval and denial for an extension, e.g. when it is uninstalled. */
export function forget(journal: Journal, extension: string, at: number): Journal {
  const permissions = [
    ...granted(journal, extension),
    ...denied(journal, extension),
    ...projects(journal, extension).flatMap((project) => [
      ...granted(journal, extension, project),
      ...denied(journal, extension, project),
    ]),
  ]

  if (permissions.length === 0 && !(extension in journal.grants) && !(extension in journal.projects)) return journal

  return {
    version: 2,
    grants: without(journal.grants, extension),
    projects: without(journal.projects, extension),
    audit: [
      ...journal.audit,
      ...permissions.map((permission) => ({
        extension,
        permission,
        action: "revoked" as const,
        at,
        scope: "application" as const,
        reason: "uninstalled",
      })),
    ].slice(-limit),
  }
}

/** Removes one removed project from every extension, so a recreated project cannot inherit the old approvals. */
export function forgetProject(journal: Journal, project: string, at: number): Journal {
  const removed = Object.entries(journal.projects).flatMap(([extension, entries]) =>
    project in entries
      ? [...granted(journal, extension, project), ...denied(journal, extension, project)].map((permission) => ({
          extension,
          permission,
        }))
      : [],
  )

  if (removed.length === 0) return journal

  return {
    version: 2,
    grants: journal.grants,
    projects: Object.fromEntries(
      Object.entries(journal.projects).flatMap(([extension, entries]) => {
        if (!(project in entries)) return [[extension, entries] as const]
        const next = without(entries, project)

        return Object.keys(next).length === 0 ? [] : [[extension, next] as const]
      }),
    ),
    audit: [
      ...journal.audit,
      ...removed.map((entry) => ({
        extension: entry.extension,
        permission: entry.permission,
        action: "revoked" as const,
        at,
        scope: "project" as const,
        project,
        reason: "project_removed",
      })),
    ].slice(-limit),
  }
}

/**
 * Drops project approvals recorded for another installation of an extension. Called when an install
 * or activation learns the version that is actually running, so a newer build never inherits an old
 * project approval. Application approvals keep their per-permission meaning for older journals.
 */
export function reconcile(journal: Journal, extension: string, installation: string, at: number): Journal {
  const entries = journal.projects[extension]

  if (!entries) return journal
  const stale = Object.entries(entries).filter(([, entry]) => entry.installation !== installation)

  if (stale.length === 0) return journal

  return {
    version: 2,
    grants: journal.grants,
    projects: {
      ...journal.projects,
      [extension]: Object.fromEntries(Object.entries(entries).filter(([, entry]) => entry.installation === installation)),
    },
    audit: [
      ...journal.audit,
      ...stale.flatMap(([project, entry]) =>
        entry.permissions.map((permission) => ({
          extension,
          permission,
          action: "reset" as const,
          at,
          scope: "project" as const,
          project,
          reason: "installation",
        })),
      ),
    ].slice(-limit),
  }
}

/**
 * Appends one decision. The audit is what explains a refusal, so it keeps the newest entries and a
 * fixed bound: a noisy extension cannot grow the journal without limit.
 */
export function record(journal: Journal, entry: Audit): Journal {
  const audit = [...journal.audit, entry]

  return {
    version: 2,
    grants: journal.grants,
    projects: journal.projects,
    audit: audit.length > limit ? audit.slice(audit.length - limit) : audit,
  }
}

/** Throws {@link Denied} unless the extension holds this exact grant in the scope. */
export function assert(journal: Journal, extension: string, permission: string, project?: string) {
  if (granted(journal, extension, project).includes(permission)) return
  throw new Denied(extension, permission, project === undefined ? "missing_grant" : "missing_project_grant", project)
}

export function history(journal: Journal, extension: string) {
  return journal.audit.filter((entry) => entry.extension === extension)
}

function entryOf(journal: Journal, extension: string, project?: string) {
  if (project === undefined) return journal.grants[extension]

  return journal.projects[extension]?.[project]
}

function without<Value>(record: Readonly<Record<string, Value>>, key: string) {
  const next = { ...record }

  delete next[key]

  return next
}

function withoutProject(
  record: Readonly<Record<string, ProjectEntries>>,
  extension: string,
  project: string,
) {
  const entries = without(record[extension] ?? {}, project)

  return Object.keys(entries).length === 0 ? without(record, extension) : { ...record, [extension]: entries }
}
