export * as ScheduleCron from "./cron.js"

/**
 * Five-field cron arithmetic in a named IANA time zone, with no external dependency.
 *
 * Cron fields are evaluated against wall-clock time in `timezone`, so `0 9 * * 1` means 09:00 on
 * Monday where the person lives, not in UTC. The zone offset is sampled from `Intl` and applied to
 * an epoch instant, which keeps the walk over candidate minutes purely arithmetic.
 */
export type Field = { readonly values: ReadonlySet<number>; readonly wildcard: boolean }

export type Expression = {
  readonly minute: Field
  readonly hour: Field
  readonly dayOfMonth: Field
  readonly month: Field
  readonly dayOfWeek: Field
}

const ALIASES: Record<string, string> = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
}

const RANGES = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12 },
  { min: 0, max: 7 },
] as const

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

export class CronError extends Error {}

/** Parses a five-field expression; aliases such as `@daily` are expanded first. */
export function parse(input: string): Expression {
  const source = ALIASES[input.trim().toLowerCase()] ?? input.trim()
  const fields = source.split(/\s+/)
  if (fields.length !== 5) throw new CronError("A cron expression needs five fields: minute hour day month weekday")
  const read = (text: string, index: 0 | 1 | 2 | 3 | 4) => readField(text, index)
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields.map((field, index) =>
    read(field, index as 0 | 1 | 2 | 3 | 4),
  ) as [Field, Field, Field, Field, Field]
  // Cron treats 7 as Sunday; the calendar only has 0-6.
  const days = new Set([...dayOfWeek.values].map((value) => (value === 7 ? 0 : value)))
  return { minute, hour, dayOfMonth, month, dayOfWeek: { values: days, wildcard: dayOfWeek.wildcard } }
}

function readField(text: string, index: 0 | 1 | 2 | 3 | 4): Field {
  const range = RANGES[index]
  const values = new Set<number>()
  // A plain `*` is the only unrestricted form: a step or a named value restricts the field.
  let wildcard = false
  for (const part of text.split(",")) {
    if (!part) throw new CronError(`Empty cron field in '${text}'`)
    const [body, stepText] = part.split("/")
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) throw new CronError(`Invalid cron step '${stepText}'`)
    const unrestricted = body === "*" || body === "?"
    if (unrestricted && stepText === undefined) wildcard = true
    const span = unrestricted ? { start: range.min, end: range.max } : readSpan(body, index, range)
    for (let value = span.start; value <= span.end; value += step) values.add(value)
  }
  if (values.size === 0) throw new CronError(`Cron field '${text}' matches no value`)
  return { values, wildcard }
}

function readSpan(text: string, index: 0 | 1 | 2 | 3 | 4, range: { min: number; max: number }) {
  const [startText, endText] = text.split("-")
  const start = readValue(startText, index)
  const end = endText === undefined ? start : readValue(endText, index)
  if (start === undefined || end === undefined) throw new CronError(`Invalid cron field '${text}'`)
  if (start < range.min || start > range.max || end < range.min || end > range.max)
    throw new CronError(`Cron value out of range in '${text}' (${range.min}-${range.max})`)
  if (end < start) throw new CronError(`Cron range is reversed in '${text}'`)
  return { start, end }
}

function readValue(text: string, index: 0 | 1 | 2 | 3 | 4): number | undefined {
  if (index === 3) {
    const named = MONTHS.indexOf(text.slice(0, 3).toLowerCase())
    if (named >= 0 && /^[a-z]+$/i.test(text)) return named + 1
  }
  if (index === 4) {
    const named = DAYS.indexOf(text.slice(0, 3).toLowerCase())
    if (named >= 0 && /^[a-z]+$/i.test(text)) return named
  }
  if (!/^\d+$/.test(text)) return undefined
  return Number(text)
}

/** True when the wall-clock fields of `local` (an epoch shifted into the zone) match. */
export function matches(expression: Expression, local: number): boolean {
  const at = new Date(local)
  if (!expression.minute.values.has(at.getUTCMinutes())) return false
  if (!expression.hour.values.has(at.getUTCHours())) return false
  if (!expression.month.values.has(at.getUTCMonth() + 1)) return false
  const dayOfMonth = at.getUTCDate()
  const dayOfWeek = at.getUTCDay()
  const dayMatches = expression.dayOfMonth.values.has(dayOfMonth)
  const weekMatches = expression.dayOfWeek.values.has(dayOfWeek)
  // Standard cron: when both day fields are restricted, either may match.
  if (expression.dayOfMonth.wildcard) return weekMatches
  if (expression.dayOfWeek.wildcard) return dayMatches
  return dayMatches || weekMatches
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function formatter(timezone: string) {
  const existing = formatterCache.get(timezone)
  if (existing) return existing
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
  formatterCache.set(timezone, created)
  return created
}

/** Validates an IANA zone name without throwing. */
export function isTimezone(value: string): boolean {
  try {
    formatter(value)
    return true
  } catch {
    return false
  }
}

/** Milliseconds the zone is ahead of UTC at `instant`. */
export function offset(instant: number, timezone: string): number {
  const parts = formatter(timezone).formatToParts(new Date(instant))
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0")
  const asUTC = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
  )
  // formatToParts drops milliseconds; keep the sub-second part of the instant out of the offset.
  return asUTC - (instant - (instant % 1000))
}

/** Converts a wall-clock epoch (zone-shifted) back to a real instant, correcting across DST. */
export function toInstant(local: number, timezone: string): number {
  let guess = local - offset(local, timezone)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const next = local - offset(guess, timezone)
    if (next === guess) break
    guess = next
  }
  return guess
}

const MINUTE = 60_000
const HORIZON_MINUTES = 366 * 24 * 60

/**
 * The first instant strictly after `from` that matches, or undefined when the expression cannot
 * match within a year (for example `0 0 31 2 *`).
 */
export function next(input: string | Expression, from: number, timezone: string): number | undefined {
  const expression = typeof input === "string" ? parse(input) : input
  const start = Math.floor(from / MINUTE) * MINUTE + MINUTE
  const shifted = start + offset(start, timezone)
  for (let step = 0; step < HORIZON_MINUTES; step += 1) {
    const local = shifted + step * MINUTE
    if (!matches(expression, local)) continue
    const instant = toInstant(local, timezone)
    if (instant > from) return instant
  }
  return undefined
}
