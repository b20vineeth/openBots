export * as CatalogCompatibility from "./compatibility.js"

import type { Catalog } from "@openbots/schema/catalog"

/**
 * Compatibility needs to read the semver ranges the catalog publishes, and must never invent a
 * compatible answer. The grammar handled here is the common subset (`*`, partial versions, `^`, `~`,
 * comparators, `||`, hyphen ranges); anything else reports `unknown` so the entry stays visible but
 * is never presented as installable on this build.
 */

export type Input = {
  /** The running OpenBots version. Absent means this build cannot decide. */
  readonly version?: string
  /** Defaults to the host platform; passing one explicitly keeps evaluation honest in tests. */
  readonly platform?: string
}

export type Evaluation = {
  readonly compatibility: Catalog.CompatibilityStatus
  readonly reasons: readonly string[]
}

export function evaluate(entry: Catalog.Entry, input: Input = {}): Evaluation {
  if (entry.status.revoked) {
    return {
      compatibility: "revoked",
      reasons: [entry.status.revokedReason ?? "This release was revoked by the marketplace."],
    }
  }
  if (!entry.status.enabled) return { compatibility: "disabled", reasons: ["This release is disabled in the catalog."] }

  const platform = input.platform ?? process.platform
  if (!entry.compatibility.platforms.includes(platform as Catalog.Platform)) {
    return {
      compatibility: "unsupported-platform",
      reasons: [`Supports ${entry.compatibility.platforms.join(", ")}, not ${platform}.`],
    }
  }

  if (!input.version) return { compatibility: "unknown", reasons: ["This build cannot report its version."] }

  const satisfied = satisfies(input.version, entry.compatibility.openbots)
  if (satisfied === undefined) {
    return {
      compatibility: "unknown",
      reasons: [`The range ${entry.compatibility.openbots} is not one this build can evaluate.`],
    }
  }
  if (!satisfied) {
    return {
      compatibility: "incompatible-version",
      reasons: [`Requires OpenBots ${entry.compatibility.openbots}; this build is ${input.version}.`],
    }
  }
  return { compatibility: "compatible", reasons: [] }
}

type Triple = readonly [number, number, number]

/** Undefined means the range is outside the grammar this build understands. */
export function satisfies(version: string, range: string): boolean | undefined {
  const current = parseVersion(version)
  if (!current) return undefined
  const alternatives = range.split("||")
  let recognized = false
  for (const alternative of alternatives) {
    const bounds = parseAlternative(alternative.trim())
    if (!bounds) continue
    recognized = true
    if (bounds.every(([operator, target]) => compare(current, target, operator))) return true
  }
  return recognized ? false : undefined
}

type Operator = ">=" | "<=" | ">" | "<" | "="

function compare(current: Triple, target: Triple, operator: Operator) {
  const order = compareTriples(current, target)
  switch (operator) {
    case ">=":
      return order >= 0
    case "<=":
      return order <= 0
    case ">":
      return order > 0
    case "<":
      return order < 0
    case "=":
      return order === 0
  }
}

function parseAlternative(value: string): readonly (readonly [Operator, Triple])[] | undefined {
  if (!value || value === "*" || value === "x" || value === "latest") return []
  const hyphen = value.split(/\s+-\s+/)
  if (hyphen.length === 2) {
    const lower = parseVersion(hyphen[0]!)
    const upper = parseVersion(hyphen[1]!)
    if (!lower || !upper) return undefined
    return [
      [">=", lower],
      ["<=", upper],
    ]
  }

  const comparators = value.split(/\s+/).filter(Boolean)
  const bounds: [Operator, Triple][] = []
  for (const comparator of comparators) {
    const parsed = parseComparator(comparator)
    if (!parsed) return undefined
    bounds.push(...parsed)
  }
  return bounds
}

function parseComparator(value: string): [Operator, Triple][] | undefined {
  const prefix = value.startsWith(">=") ? ">=" : value.startsWith("<=") ? "<=" : value.startsWith(">") ? ">" : value.startsWith("<") ? "<" : value.startsWith("=") ? "=" : undefined
  const body = prefix ? value.slice(prefix.length) : value

  // A trailing wildcard is a partial version, not an unknown range.
  const cleaned = body.replace(/(?:\.(?:x|X|\*))+$/u, "")
  if (!cleaned || cleaned === "*" || cleaned === "x") return []

  if (cleaned.startsWith("^")) {
    const base = parseVersion(cleaned.slice(1))
    if (!base) return undefined
    return [
      [">=", base],
      ["<", nextMajor(base)],
    ]
  }
  if (cleaned.startsWith("~")) {
    const base = parseVersion(cleaned.slice(1))
    if (!base) return undefined
    return [
      [">=", base],
      ["<", nextMinor(base)],
    ]
  }

  const base = parseVersion(cleaned)
  if (!base) return undefined
  if (prefix) return [[prefix, base]]

  // A bare partial version is a range, not an exact match: `1.2` means `>=1.2.0 <1.3.0`.
  const parts = cleaned.split(".").filter(Boolean)
  if (parts.length < 3) {
    return [
      [">=", base],
      ["<", parts.length === 1 ? nextMajor(base) : nextMinor(base)],
    ]
  }
  return [["=", base]]
}

function parseVersion(value: string): Triple | undefined {
  const match = value.trim().match(/^v?([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(?:[-+].*)?$/)
  if (!match) return undefined
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

function compareTriples(left: Triple, right: Triple) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

function nextMajor(base: Triple): Triple {
  // 0.x releases break on the minor, so `^0.2.3` must not accept `0.3.0`.
  return base[0] === 0 ? [0, base[1] + 1, 0] : [base[0] + 1, 0, 0]
}

function nextMinor(base: Triple): Triple {
  return [base[0], base[1] + 1, 0]
}
