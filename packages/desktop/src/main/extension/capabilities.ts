export * as Capabilities from "./capabilities.js"

/**
 * Capability grants for GUI extensions.
 *
 * A manifest only *declares* what an extension needs; this table records what a person approved, and
 * every runtime check answers from it. The grants are pure data so a caller can persist and reload
 * them without this module owning storage. A journal that cannot be decoded yields no grants: damage
 * to the file can only deny capability, never grant it.
 */

import { Option, Schema } from "effect"

export type Entry = {
  readonly permissions: ReadonlyArray<string>
  /** When the person approved this exact set. */
  readonly approved: number
}

export type AuditAction = "granted" | "revoked"

export type Audit = {
  readonly extension: string
  readonly permission: string
  readonly action: AuditAction
  readonly at: number
}

export type Journal = {
  readonly grants: Readonly<Record<string, Entry>>
  readonly audit: ReadonlyArray<Audit>
}

export class Denied extends Error {
  readonly code = "capabilityDenied"

  constructor(
    readonly extension: string,
    readonly permission: string,
  ) {
    super(`${extension} is not approved for ${permission}, so the capability is denied.`)
  }
}

const Stored = Schema.Struct({
  grants: Schema.Record(Schema.String, Schema.Struct({ permissions: Schema.Array(Schema.String), approved: Schema.Number })),
  audit: Schema.Array(
    Schema.Struct({
      extension: Schema.String,
      permission: Schema.String,
      action: Schema.Literals(["granted", "revoked"]),
      at: Schema.Number,
    }),
  ),
})

const empty: Journal = { grants: {}, audit: [] }

/** Decodes a stored journal. Unreadable or malformed text yields no grants rather than an error. */
export function load(text: string | undefined): Journal {
  if (!text) return empty
  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(Stored))(text)

  return Option.getOrElse(decoded, () => empty)
}

export function serialize(journal: Journal) {
  return JSON.stringify(journal)
}

/** The declared permissions a person has not approved yet. Any entry here blocks activation. */
export function pending(journal: Journal, extension: string, declared: ReadonlyArray<string>) {
  const approved = journal.grants[extension]?.permissions ?? []

  return declared.filter((permission) => !approved.includes(permission))
}

export function granted(journal: Journal, extension: string) {
  return journal.grants[extension]?.permissions ?? []
}

/**
 * Approves exactly the permissions named. An approval is additive and idempotent: repeating a set
 * already granted records no new fact, so an extension cannot be granted something by replaying an
 * old approval, and the audit trail keeps one entry per real change.
 */
export function grant(journal: Journal, extension: string, permissions: ReadonlyArray<string>, at: number): Journal {
  const current = granted(journal, extension)
  const added = permissions.filter((permission) => !current.includes(permission))
  if (added.length === 0) return journal

  return {
    grants: {
      ...journal.grants,
      [extension]: { permissions: [...current, ...added], approved: at },
    },
    audit: [...journal.audit, ...added.map((permission) => ({ extension, permission, action: "granted" as const, at }))],
  }
}

export function revoke(journal: Journal, extension: string, permission: string, at: number): Journal {
  const current = granted(journal, extension)
  if (!current.includes(permission)) return journal

  return {
    grants: {
      ...journal.grants,
      [extension]: { permissions: current.filter((item) => item !== permission), approved: at },
    },
    audit: [...journal.audit, { extension, permission, action: "revoked", at }],
  }
}

/** Throws {@link Denied} unless the extension holds this exact grant. */
export function assert(journal: Journal, extension: string, permission: string) {
  if (granted(journal, extension).includes(permission)) return
  throw new Denied(extension, permission)
}

export function history(journal: Journal, extension: string) {
  return journal.audit.filter((entry) => entry.extension === extension)
}
