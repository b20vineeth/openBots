import { createHash } from "node:crypto"

/**
 * Identity of one permission operation: what runs, on which resources, with which arguments, in
 * which scope. An approval is bound to this value, so a request cannot be answered once and then
 * authorize a different command, other resources, or another session or project.
 *
 * The fingerprint is stable only within this process and build: it orders object keys so equal
 * arguments hash equally, and it is never stored, so a restart cannot resurrect an old approval.
 */
export function fingerprint(input: {
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown>
  readonly sessionID: string
  readonly projectID: string
}) {
  return createHash("sha256")
    .update(
      canonical({
        action: input.action,
        projectID: input.projectID,
        resources: [...input.resources].sort(),
        sessionID: input.sessionID,
        metadata: input.metadata ?? {},
      }),
    )
    .digest("hex")
}

/** JSON with sorted keys, so two objects that describe the same operation serialize identically. */
function canonical(value: unknown): string {
  if (value === undefined || value === null) return "null"
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))

    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
  }
  return JSON.stringify(String(value))
}
