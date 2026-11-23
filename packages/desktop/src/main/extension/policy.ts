import { Capabilities } from "./capabilities"

/**
 * The privileged app capabilities, keyed by the host accessor that exposes them.
 *
 * The manifest names these strings; this map is what makes a name mean something. An accessor that
 * is not listed here is not privileged on its own: logging, translating, contributing menu items and
 * serving one's own Ipc are how an extension does its job, not ways to reach the person's machine.
 */
export const required = {
  storage: "storage.extension",
  cli: "process.cli",
  serverEndpoints: "server.endpoints",
  embeds: "window.embed",
  restart: "app.restart",
} as const

export type Capability = keyof typeof required

export type Decision =
  | { readonly allowed: true; readonly journal: Capabilities.Journal }
  | { readonly allowed: false; readonly journal: Capabilities.Journal; readonly denied: Capabilities.Denied }

/**
 * Decides one privileged access and returns the journal with the decision audited.
 *
 * A built-in is trusted by installation: it ships inside the app. An installed extension must both
 * declare the permission and hold an approval for it, and the declaration is checked first, so a
 * stale approval can never authorize something the current manifest does not name. Every decision,
 * allowed or not, leaves one entry naming the extension, the permission, the time and the project.
 */
export function decide(input: {
  readonly journal: Capabilities.Journal
  readonly extension: string
  readonly declared: ReadonlyArray<string>
  readonly capability: Capability
  readonly at: number
  readonly project?: string
  readonly trusted?: boolean
}): Decision {
  if (input.trusted) return { allowed: true, journal: input.journal }

  const permission = required[input.capability]
  const approved =
    input.declared.includes(permission) && Capabilities.granted(input.journal, input.extension).includes(permission)
  const journal = Capabilities.record(input.journal, {
    extension: input.extension,
    permission,
    action: approved ? "allowed" : "denied",
    at: input.at,
    ...(input.project === undefined ? {} : { project: input.project }),
  })

  if (approved) return { allowed: true, journal }

  return { allowed: false, journal, denied: new Capabilities.Denied(input.extension, permission) }
}
