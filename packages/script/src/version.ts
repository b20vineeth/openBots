import semver from "semver"

export type Input = {
  readonly branch?: string
  readonly bump?: string
  readonly channel?: string
  readonly rootVersion: string
  readonly runAttempt?: string
  readonly runNumber?: string
  readonly version?: string
}

/** Release channels are `latest`, `beta`, `dev`, or a branch-derived preview channel. */
export function resolveChannel(input: Pick<Input, "branch" | "bump" | "channel" | "version">) {
  const explicit = normalize(input.channel)

  if (explicit) return explicit
  if (input.bump) return "latest"
  if (input.version && !input.version.startsWith("0.0.0-")) return "latest"

  const branch = input.branch?.trim()

  if (!branch) return "detached"
  const channel = branch.replace(/[^a-zA-Z0-9._-]/g, "-")

  return /^[a-zA-Z0-9]/.test(channel) ? channel : `branch-${channel}`
}

/**
 * A release build carries the repository version, or the explicitly requested one. A preview
 * build is `0.0.0-<channel>-<run>`, which keeps it below every stable release.
 */
export function resolveVersion(input: Input & { readonly channel: string }) {
  const explicit = normalize(input.version)

  if (explicit) return explicit
  if (input.channel !== "latest") return `0.0.0-${input.channel}-${buildNumber(input)}`

  const current = normalize(input.rootVersion)

  if (!current || !semver.valid(current)) throw new Error(`Invalid repository version: ${input.rootVersion}`)
  const bump = normalize(input.bump)?.toLowerCase()

  if (bump === "major" || bump === "minor" || bump === "patch") return semver.inc(current, bump)!
  if (bump) throw new Error(`Unknown version bump: ${input.bump}`)

  return current
}

export function resolveRelease(input: { readonly release?: string }) {
  const value = normalize(input.release)?.toLowerCase()

  return value === "true" || value === "1"
}

function buildNumber(input: Pick<Input, "runAttempt" | "runNumber">) {
  if (!input.runNumber) return new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")

  return input.runAttempt && input.runAttempt !== "1" ? `${input.runNumber}.${input.runAttempt}` : input.runNumber
}

function normalize(value: string | undefined) {
  const normalized = value?.trim()

  if (!normalized) return
  // `prod` is the desktop packaging channel; the release version channel is `latest`.
  return normalized === "prod" ? "latest" : normalized
}
