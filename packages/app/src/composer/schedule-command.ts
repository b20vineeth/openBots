import type { ScheduleInfo } from "@openbots/client/promise"
import type { ServerSDK } from "@/runtime/server/client"
import type { CommandOption } from "@/shell/commands/command"
import { defaultTimezone, draftFrom, emptyDraft, localInputValue, type Draft } from "@/scheduler/model"

/** The single slash the composer lists for every scheduling request. */
export const SCHEDULE_SLASH = "schedule"

export type ScheduleIntent = "create" | "list" | "update" | "pause" | "resume" | "delete" | "run" | "history"

export type ClockTime = { readonly hour: number; readonly minute: number }

export type ScheduleCadence =
  | { readonly kind: "daily"; readonly hour: number; readonly minute: number }
  | { readonly kind: "weekly"; readonly weekdays: ReadonlyArray<number>; readonly hour: number; readonly minute: number }
  | { readonly kind: "monthly"; readonly day: number; readonly hour: number; readonly minute: number }
  | { readonly kind: "interval"; readonly everyMinutes: number }
  | { readonly kind: "once"; readonly at: number }
  | { readonly kind: "cron"; readonly cron: string }

export type ScheduleRequest = {
  readonly intent: ScheduleIntent
  readonly title?: string
  readonly prompt?: string
  readonly target?: string
  readonly cadence?: ScheduleCadence
  readonly time?: ClockTime
  readonly timezone?: string
  readonly project?: string
  readonly agent?: string
  readonly clarify?: string
  /** True only when the deterministic pass found too little to act on and the model may help. */
  readonly needsAI?: boolean
  readonly original: string
}

/**
 * `/schedule` is one slash for every scheduling operation. The text after it is the request, so
 * this registration only opens the command; the interpreter and the create/edit dialog do the work.
 */
export function scheduleCommands(input: {
  title: string
  description: string
  category: string
  open: (input?: string) => void | Promise<void>
}): CommandOption[] {
  return [
    {
      id: "schedule.open",
      title: input.title,
      description: input.description,
      category: input.category,
      slash: SCHEDULE_SLASH,
      slashArguments: true,
      onSelect: (_source, argumentsText) => input.open(argumentsText),
    },
  ]
}

const WEEKDAY_NAMES: Readonly<Record<string, number>> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
}

const WEEKDAY_PATTERN = "sun(?:day)?|mon(?:day)?|tue(?:sday|s)?|wed(?:nesday)?|thu(?:rsday|rs|r)?|fri(?:day)?|sat(?:urday)?"

const CITY_TIMEZONES: Readonly<Record<string, string>> = {
  utc: "UTC",
  gmt: "UTC",
  london: "Europe/London",
  dublin: "Europe/Dublin",
  paris: "Europe/Paris",
  berlin: "Europe/Berlin",
  madrid: "Europe/Madrid",
  rome: "Europe/Rome",
  amsterdam: "Europe/Amsterdam",
  stockholm: "Europe/Stockholm",
  helsinki: "Europe/Helsinki",
  moscow: "Europe/Moscow",
  istanbul: "Europe/Istanbul",
  dubai: "Asia/Dubai",
  karachi: "Asia/Karachi",
  kolkata: "Asia/Kolkata",
  india: "Asia/Kolkata",
  singapore: "Asia/Singapore",
  hongkong: "Asia/Hong_Kong",
  "hong kong": "Asia/Hong_Kong",
  tokyo: "Asia/Tokyo",
  seoul: "Asia/Seoul",
  sydney: "Australia/Sydney",
  melbourne: "Australia/Melbourne",
  auckland: "Pacific/Auckland",
  "new york": "America/New_York",
  "los angeles": "America/Los_Angeles",
  "san francisco": "America/Los_Angeles",
  chicago: "America/Chicago",
  denver: "America/Denver",
  toronto: "America/Toronto",
  vancouver: "America/Vancouver",
  "sao paulo": "America/Sao_Paulo",
}

const PERIOD_TIMES: Readonly<Record<string, ClockTime>> = {
  morning: { hour: 9, minute: 0 },
  afternoon: { hour: 14, minute: 0 },
  evening: { hour: 18, minute: 0 },
  night: { hour: 20, minute: 0 },
  day: { hour: 9, minute: 0 },
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
}

const normalized = (value: string) =>
  value
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()

const remove = (text: string, phrase: string) => {
  if (!phrase) return text
  const index = text.toLowerCase().indexOf(phrase.toLowerCase())
  if (index === -1) return text
  return `${text.slice(0, index)} ${text.slice(index + phrase.length)}`
}

/** Remove the exact occurrence a regex matched, not merely the first equal phrase. */
const removeMatch = (text: string, match: RegExpMatchArray | null | undefined) => {
  if (!match) return text
  const index = match.index ?? 0
  return `${text.slice(0, index)} ${text.slice(index + match[0].length)}`
}

const clean = (value: string) =>
  value
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:!?—–-]+|[\s,.;:!?—–-]+$/g, "")
    .replace(/^(?:the|my|our|a|an)\s+/i, "")
    .replace(/^(?:to|at|for|on|in|by|from|about)\s+/i, "")
    .replace(/\s+(?:to|at|for|on|in|by|from|about|with|using)$/i, "")
    .replace(/\s+(?:schedule|job|task|time|cadence)$/i, "")
    .trim()

const sentence = (value: string) => {
  const text = clean(value)
  if (!text) return undefined
  return text[0]!.toLocaleUpperCase() + text.slice(1)
}

const validTimezone = (value: string | undefined): string | undefined => {
  const zone = value?.trim()
  if (!zone) return undefined
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format()
    return zone
  } catch {
    return undefined
  }
}

function clockFromText(text: string): { time: ClockTime; matched: string; ambiguous?: boolean } | undefined {
  const ampm = text.match(/\b(?:at\s+|by\s+|to\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i)
  if (ampm) {
    const raw = Number(ampm[1])
    if (raw >= 1 && raw <= 12) {
      const minute = ampm[2] === undefined ? 0 : Number(ampm[2])
      if (minute <= 59) {
        const evening = ampm[3]!.toLowerCase().startsWith("p")
        return {
          time: { hour: raw === 12 ? (evening ? 12 : 0) : raw + (evening ? 12 : 0), minute },
          matched: ampm[0],
        }
      }
    }
  }

  const twentyFour = text.match(/\b(?:at\s+|by\s+|to\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/)
  if (twentyFour) {
    return {
      time: { hour: Number(twentyFour[1]), minute: Number(twentyFour[2]) },
      matched: twentyFour[0],
    }
  }

  const named = text.match(/\b(?:at\s+|by\s+|to\s+)?(noon|midnight)\b/i)
  if (named) {
    return {
      time: { hour: named[1]!.toLowerCase() === "noon" ? 12 : 0, minute: 0 },
      matched: named[0],
    }
  }

  const bare =
    text.match(/\bat\s+(\d{1,2})(?!\s*(?::|a\.?m|p\.?m|o'?clock))\b/i) ??
    text.match(/\b(\d{1,2})\s*o'?clock\b/i)
  if (bare) {
    const hour = Number(bare[1])
    if (hour >= 0 && hour <= 23) return { time: { hour, minute: 0 }, matched: bare[0], ambiguous: true }
  }

  return undefined
}

function parseWeekdays(value: string): number[] {
  const found = new Set<number>()
  for (const token of value.toLowerCase().match(new RegExp(WEEKDAY_PATTERN, "g")) ?? []) {
    const day = WEEKDAY_NAMES[token]
    if (day !== undefined) found.add(day)
  }
  return [...found].sort((left, right) => left - right)
}

const nextWeekday = (from: Date, weekday: number) => {
  const date = new Date(from)
  const delta = (weekday - date.getDay() + 7) % 7
  date.setDate(date.getDate() + (delta === 0 ? 7 : delta))
  return date
}

const atLocalTime = (date: Date, time: ClockTime) => {
  const next = new Date(date)
  next.setHours(time.hour, time.minute, 0, 0)
  return next
}

function parseCadence(
  working: string,
  explicitClock: ClockTime | undefined,
  now: Date,
  allowBareNightly: boolean,
): { cadence?: ScheduleCadence; working: string; clarify?: string } {
  // Intervals own their own clock, so they are recognised before daily/weekly language.
  const countedInterval = working.match(
    /\bevery\s+(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b/i,
  )
  // "Every hour" and "every 15 minutes" are intervals, while "every day" is a daily wall-clock
  // cadence. An omitted count is therefore accepted only for the short units.
  const unitInterval = countedInterval
    ? undefined
    : working.match(/\bevery\s+(minutes?|mins?|hours?|hrs?)\b/i)
  const interval = countedInterval ?? unitInterval
  if (interval) {
    const raw = countedInterval?.[1]?.toLowerCase()
    const count = countedInterval ? (raw ? (NUMBER_WORDS[raw] ?? Number(raw)) : 1) : 1
    const unit = (countedInterval?.[2] ?? unitInterval?.[1])!.toLowerCase()
    const multiplier = unit.startsWith("min")
      ? 1
      : unit.startsWith("hour") || unit.startsWith("hr")
        ? 60
        : unit.startsWith("day")
          ? 1_440
          : unit.startsWith("week")
            ? 10_080
            : 43_200
    if (Number.isFinite(count) && count > 0) {
      return {
        cadence: { kind: "interval", everyMinutes: Math.max(1, Math.round(count * multiplier)) },
        working: remove(working, interval[0]),
      }
    }
  }

  const other = working.match(/\bevery\s+other\s+(day|week)\b/i)
  if (other) {
    return {
      cadence: { kind: "interval", everyMinutes: other[1]!.toLowerCase() === "day" ? 2_880 : 20_160 },
      working: remove(working, other[0]),
    }
  }

  const cron = working.match(/\bcron\s+([0-9*/,.-]+(?:\s+[0-9*/,.-]+){4})\b/i)
  if (cron) {
    return { cadence: { kind: "cron", cron: cron[1]! }, working: remove(working, cron[0]) }
  }

  const weekdayList = working.match(
    new RegExp(
      `\\b(?:every|each)\\s+((?:${WEEKDAY_PATTERN})(?:s)?(?:\\s*(?:,|and|&)\\s*(?:${WEEKDAY_PATTERN})(?:s)?)*)\\b`,
      "i",
    ),
  )
  if (weekdayList) {
    const weekdays = parseWeekdays(weekdayList[1]!)
    if (weekdays.length > 0) {
      const time = explicitClock ?? { hour: 9, minute: 0 }
      return {
        cadence: { kind: "weekly", weekdays, ...time },
        working: remove(working, weekdayList[0]),
        clarify: explicitClock ? undefined : "What time should it run on that day? 9:00 AM is prefilled; adjust it in the editor.",
      }
    }
  }

  const weekdayRange = working.match(/\b(?:every\s+)?(?:week\s?days?|(?:mon|tue|wed|thu|fri)(?:day)?\s+(?:to|through|thru)\s+(?:mon|tue|wed|thu|fri)(?:day)?)\b/i)
  if (weekdayRange) {
    const time = explicitClock ?? { hour: 9, minute: 0 }
    return {
      cadence: { kind: "weekly", weekdays: [1, 2, 3, 4, 5], ...time },
      working: remove(working, weekdayRange[0]),
      clarify: explicitClock ? undefined : "What time should it run on weekdays? 9:00 AM is prefilled; adjust it in the editor.",
    }
  }

  const weekend = working.match(/\b(?:every\s+)?weekends?\b/i)
  if (weekend) {
    const time = explicitClock ?? { hour: 9, minute: 0 }
    return {
      cadence: { kind: "weekly", weekdays: [0, 6], ...time },
      working: remove(working, weekend[0]),
      clarify: explicitClock ? undefined : "What time should it run on the weekend? 9:00 AM is prefilled; adjust it in the editor.",
    }
  }

  // A cadence word only counts when it is followed by the rest of a cadence clause. This keeps the
  // "Monthly" in "Monthly check" as part of the name.
  const monthlyWord = working.match(/\b(?:monthly|every\s+month)\b(?=\s*(?:$|on\b|the\b|at\b|,))/i)
  const monthlyDay =
    working.match(/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i) ??
    working.match(/\bon\s+day\s+(\d{1,2})\b/i)
  if (monthlyWord || monthlyDay) {
    const day = monthlyDay ? Number(monthlyDay[1]) : now.getDate()
    if (day >= 1 && day <= 31) {
      const time = explicitClock ?? { hour: 9, minute: 0 }
      return {
        cadence: { kind: "monthly", day, ...time },
        working: remove(removeMatch(working, monthlyWord), monthlyDay?.[0] ?? ""),
        clarify:
          explicitClock || monthlyDay
            ? undefined
            : "Which day of the month should it run? The current date is prefilled; adjust it in the editor.",
      }
    }
  }

  const weeklyWord = working.match(/\b(?:weekly|every\s+week)\b(?=\s*(?:$|on\b|at\b|by\b|,))/i)
  if (weeklyWord) {
    const weekday = parseWeekdays(working)[0] ?? now.getDay()
    const dayMatch = working.match(new RegExp(`\\b(?:on\\s+)?(${WEEKDAY_PATTERN})\\b`, "i"))
    const time = explicitClock ?? { hour: 9, minute: 0 }
    return {
      cadence: { kind: "weekly", weekdays: [weekday], ...time },
      working: remove(removeMatch(working, weeklyWord), dayMatch?.[0] ?? ""),
      clarify:
        explicitClock && dayMatch
          ? undefined
          : `Which day and time should it run each week? ${dayMatch ? "The time" : "The current weekday and time"} is prefilled; adjust it in the editor.`,
    }
  }

  const period = working.match(/\b(?:every|each)\s+(?:single\s+)?(day|night|morning|afternoon|evening)\b/i)
  if (period) {
    const key = period[1]!.toLowerCase()
    const time = explicitClock ?? PERIOD_TIMES[key]!
    return {
      cadence: { kind: "daily", ...time },
      working: remove(working, period[0]),
      clarify:
        explicitClock || key !== "day"
          ? undefined
          : "What time each day should it run? 9:00 AM is prefilled; adjust it in the editor.",
    }
  }

  // "Pause nightly" names a schedule; "schedule nightly at 8pm" asks for a cadence.
  const dailyWord = working.match(
    allowBareNightly
      ? /\b(?:daily|nightly(?=\s+(?:at|by|to)\b|\s*$))\b(?=\s*(?:$|at\b|by\b|to\b|,))/i
      : /\bdaily\b(?=\s*(?:$|at\b|by\b|to\b|,))/i,
  )
  if (dailyWord) {
    const time = explicitClock ?? { hour: 9, minute: 0 }
    return {
      cadence: { kind: "daily", ...time },
      working: removeMatch(working, dailyWord),
      clarify: explicitClock ? undefined : "What time each day should it run? 9:00 AM is prefilled; adjust it in the editor.",
    }
  }

  return { working }
}

function parseOnce(
  working: string,
  explicitClock: ClockTime | undefined,
  now: Date,
  inferClockOnlyDate: boolean,
): { cadence?: ScheduleCadence; working: string; clarify?: string } {
  const tomorrow = working.match(/\btomorrow\b/i)
  if (tomorrow) {
    const time = explicitClock ?? { hour: 9, minute: 0 }
    const date = new Date(now)
    date.setDate(date.getDate() + 1)
    return {
      cadence: { kind: "once", at: atLocalTime(date, time).getTime() },
      working: remove(working, tomorrow[0]),
      clarify: explicitClock ? undefined : "What time tomorrow? 9:00 AM is prefilled; adjust it in the editor.",
    }
  }

  const tonight = working.match(/\btonight\b/i)
  if (tonight) {
    const time = explicitClock ?? { hour: 20, minute: 0 }
    let date = atLocalTime(now, time)
    if (date.getTime() <= now.getTime()) {
      date = new Date(date)
      date.setDate(date.getDate() + 1)
    }
    return { cadence: { kind: "once", at: date.getTime() }, working: remove(working, tonight[0]) }
  }

  const today = working.match(/\btoday\b/i)
  if (today) {
    const time = explicitClock ?? { hour: 9, minute: 0 }
    const date = atLocalTime(now, time)
    return {
      cadence: { kind: "once", at: date.getTime() },
      working: remove(working, today[0]),
      clarify:
        explicitClock || date.getTime() > now.getTime()
          ? undefined
          : "That time has already passed today. Choose a future time in the editor.",
    }
  }

  const inDuration = working.match(/\bin\s+(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/i)
  if (inDuration) {
    const raw = inDuration[1]!.toLowerCase()
    const count = NUMBER_WORDS[raw] ?? Number(raw)
    const unit = inDuration[2]!.toLowerCase()
    const milliseconds = unit.startsWith("min")
      ? count * 60_000
      : unit.startsWith("hour") || unit.startsWith("hr")
        ? count * 3_600_000
        : unit.startsWith("day")
          ? count * 86_400_000
          : count * 604_800_000
    if (Number.isFinite(milliseconds) && milliseconds > 0) {
      return {
        cadence: { kind: "once", at: now.getTime() + milliseconds },
        working: remove(working, inDuration[0]),
      }
    }
  }

  const nextDay = working.match(new RegExp(`\\bnext\\s+(${WEEKDAY_PATTERN})\\b`, "i"))
  const onDay = working.match(new RegExp(`\\bon\\s+(${WEEKDAY_PATTERN})\\b`, "i"))
  const dayMatch = nextDay ?? onDay
  if (dayMatch) {
    const weekday = parseWeekdays(dayMatch[1]!)[0]
    if (weekday !== undefined) {
      const time = explicitClock ?? { hour: 9, minute: 0 }
      const date = nextWeekday(now, weekday)
      return {
        cadence: { kind: "once", at: atLocalTime(date, time).getTime() },
        working: remove(working, dayMatch[0]),
        clarify: explicitClock ? undefined : "What time should it run? 9:00 AM is prefilled; adjust it in the editor.",
      }
    }
  }

  if (explicitClock && inferClockOnlyDate) {
    let date = atLocalTime(now, explicitClock)
    if (date.getTime() <= now.getTime()) {
      date = new Date(date)
      date.setDate(date.getDate() + 1)
    }
    return { cadence: { kind: "once", at: date.getTime() }, working }
  }

  return { working }
}

function detectIntent(text: string): ScheduleIntent {
  if (/\b(?:history|runs?|executions?)\b/i.test(text) && /^(?:show|list|view|display|what|history)\b/i.test(text)) {
    return "history"
  }
  if (
    /^(?:show|list|view|display)\b/i.test(text) ||
    /^(?:what(?:'s| is| are)|which)\b.*\b(?:schedules?|jobs?)\b/i.test(text)
  ) {
    return "list"
  }
  if (/^(?:pause|disable|stop)\b/i.test(text)) return "pause"
  if (/^(?:resume|unpause|re-?enable)\b/i.test(text)) return "resume"
  if (/^(?:delete|remove|drop|discard|cancel)\b/i.test(text)) return "delete"
  if (/^(?:change|update|edit|modify|reschedule|move)\b/i.test(text)) return "update"
  if (/^(?:run|execute|trigger)\b/i.test(text)) return "run"
  return "create"
}

const INTENT_PREFIX =
  /^(?:schedule|create|add|new|make|set\s*up|show|list|view|display|pause|disable|stop|resume|unpause|re-?enable|delete|remove|drop|discard|cancel|change|update|edit|modify|reschedule|move|run|execute|trigger)\b\s*/i

function extractTarget(text: string): string | undefined {
  // The intent prefix was already removed before cadence parsing; stripping another leading verb
  // here would turn a task named "Cancel check" into "check".
  const value = clean(
    text
      .replace(/^(?:the|my|our|all|any)\s+/i, "")
      .replace(/\b(?:schedules?|jobs?)\b/gi, " ")
      .replace(/\b(?:history|runs?|executions?)\b/gi, " "),
  )
  return value || undefined
}

/**
 * Deterministic interpretation of the phrases people use most: daily/weekly/monthly cadences,
 * intervals, explicit clock times, one-time dates, IANA zones, and named schedules. The result is
 * intentionally reviewable: every mutating intent is confirmed by the existing dialog before the API
 * is called.
 */
export function parseScheduleRequest(input: string, now = new Date()): ScheduleRequest {
  let working = normalized(input)
  const original = working

  let timezone: string | undefined
  const timezoneClause = working.match(
    /\b(?:with\s+)?(?:timezone|time\s+zone|tz)\s*[:=]?\s*([A-Za-z][A-Za-z0-9_+-]*\/[A-Za-z0-9_+\-]+(?:\/[A-Za-z0-9_+\-]+)?)\b/i,
  )
  const zoneIn = working.match(
    /\bin\s+([A-Za-z][A-Za-z0-9_+-]*\/[A-Za-z0-9_+\-]+(?:\/[A-Za-z0-9_+\-]+)?)\b/i,
  )
  const zoneUTC = working.match(/\b(?:timezone|time\s+zone|tz)\s*[:=]?\s*(UTC|GMT)\b/i)
  const zoneMatch = timezoneClause ?? zoneIn ?? zoneUTC
  if (zoneMatch) {
    timezone = validTimezone(zoneMatch[1])
    if (timezone) working = remove(working, zoneMatch[0])
  }
  if (!timezone) {
    const city = working.match(/\b([A-Za-z][A-Za-z .'-]{1,30}?)\s+time\b/i)
    if (city) {
      timezone = validTimezone(CITY_TIMEZONES[city[1]!.trim().toLowerCase()])
      if (timezone) working = remove(working, city[0])
    }
  }

  let project: string | undefined
  const projectAfter = working.match(/\bproject\s+["']?([A-Za-z0-9][\w .&'-]*?)["']?(?=\s+(?:every|each|daily|weekly|monthly|at|using|with|agent)\b|$)/i)
  const projectBefore = working.match(/\b(?:in|for|on)\s+["']?([A-Za-z0-9][\w .&'-]*?)["']?\s+project\b/i)
  const projectMatch = projectAfter ?? projectBefore
  if (projectMatch) {
    project = clean(projectMatch[1])
    working = remove(working, projectMatch[0])
  }

  let agent: string | undefined
  const agentMatch = working.match(
    /\b(?:using|with)\s+(?:the\s+)?agent\s+["']?([A-Za-z0-9][\w .&'-]*?)["']?(?=\s+(?:every|each|daily|weekly|monthly|at|for|in|on|project)\b|$)/i,
  )
  if (agentMatch) {
    agent = clean(agentMatch[1])
    working = remove(working, agentMatch[0])
  }

  let explicitTitle: string | undefined
  const nameMatch = working.match(/\b(?:named|called)\s+["“']?(.+?)["”']?(?=\s+(?:every|each|daily|weekly|monthly|at|for|in|on|using|with)\b|$)/i)
  if (nameMatch) {
    explicitTitle = clean(nameMatch[1])
    working = remove(working, nameMatch[0])
  }

  // "schedule pause nightly regression" still names the pause action, not a task called "pause".
  if (/^schedule\s+(?:pause|resume|delete|remove|run|execute|list|show|update|change|edit|history)\b/i.test(working)) {
    working = working.replace(/^schedule\s+/i, "")
  }

  let intent = detectIntent(working)
  // Remove the leading verb before looking for the cadence, so a task such as "Monthly check"
  // keeps its name and the later "monthly" is the repeat rule.
  working = working.replace(INTENT_PREFIX, "").trim()
  const clock = clockFromText(working)
  if (clock) working = remove(working, clock.matched)

  const allowsCadenceNightly = intent === "create" || intent === "update"
  let cadenceInfo = parseCadence(working, clock?.time, now, allowsCadenceNightly)
  working = cadenceInfo.working
  if (intent === "run" && cadenceInfo.cadence) intent = "create"
  if (intent === "pause" && cadenceInfo.cadence) {
    // "pause every Monday" is not a coherent mutation; the target remains and the cadence is ignored.
    cadenceInfo = { working, clarify: undefined }
  }

  if (!cadenceInfo.cadence) {
    // A bare clock time creates a one-time job, but on an update it only changes the existing
    // schedule's wall-clock time. "Tomorrow at 9am" still switches an update to one-time.
    const once = parseOnce(working, clock?.time, now, intent === "create")
    if (once.cadence) {
      cadenceInfo = { cadence: once.cadence, working: once.working, clarify: once.clarify }
      working = once.working
    } else if (once.clarify) {
      cadenceInfo = { working, clarify: once.clarify }
    }
  }

  if (intent === "create" && cadenceInfo.cadence?.kind === "once") intent = "create"
  if (intent === "run" && cadenceInfo.cadence) intent = "create"

  const target = extractTarget(working)
  const title = explicitTitle ?? (intent === "create" ? sentence(target ?? "") : undefined)
  const prompt = intent === "create" ? (target ?? title) : undefined

  let clarify = cadenceInfo.clarify
  if ((intent === "create" || intent === "update") && !cadenceInfo.cadence && !clock) {
    clarify ??=
      intent === "create"
        ? "When should this schedule run? Add a cadence such as “every weekday at 9am”, or open the editor to set one."
        : "What should change? Add a new time or cadence, or open the editor to review the schedule."
  }
  if ((intent === "pause" || intent === "resume" || intent === "delete" || intent === "run" || intent === "update") && !target) {
    clarify ??= "Which schedule do you mean? Choose one from the list below."
  }
  if (clock?.ambiguous) {
    clarify ??= `Did you mean ${clock.time.hour}:00 AM or PM? The time is prefilled for review.`
  }

  const needsAI =
    (intent === "create" || intent === "update") &&
    !cadenceInfo.cadence &&
    !clock &&
    (working.split(/\s+/).filter(Boolean).length >= 4 ||
      /\b(?:alternate|fortnight|biweekly|twice|business\s+days?|working\s+days?|end\s+of\s+(?:the\s+)?month|sunrise|sunset)\b/i.test(
        working,
      ))

  return {
    intent,
    original,
    ...(title ? { title } : {}),
    ...(prompt ? { prompt } : {}),
    ...(target ? { target } : {}),
    ...(cadenceInfo.cadence ? { cadence: cadenceInfo.cadence } : {}),
    ...(clock?.time ? { time: clock.time } : {}),
    ...(timezone ? { timezone } : {}),
    ...(project ? { project } : {}),
    ...(agent ? { agent } : {}),
    ...(clarify ? { clarify } : {}),
    ...(needsAI ? { needsAI } : {}),
  }
}

/** Best title/name matches first; the caller asks the user to choose when more than one remains. */
export function matchSchedules(schedules: ReadonlyArray<ScheduleInfo>, target: string | undefined): ReadonlyArray<ScheduleInfo> {
  const query = target?.trim().toLowerCase()
  if (!query) return schedules
  const exact = schedules.filter((item) => item.title.trim().toLowerCase() === query)
  if (exact.length > 0) return exact
  const contains = schedules.filter((item) => {
    const title = item.title.toLowerCase()
    return title.includes(query) || query.includes(title)
  })
  if (contains.length > 0) return contains
  const words = query.split(/\s+/).filter(Boolean)
  return schedules.filter((item) => {
    const title = item.title.toLowerCase()
    return words.length > 0 && words.every((word) => title.includes(word))
  })
}

const clockOfCron = (cron: string | undefined): ClockTime => {
  const fields = cron?.trim().split(/\s+/)
  const hour = Number(fields?.[1])
  const minute = Number(fields?.[0])
  if (Number.isInteger(hour) && hour >= 0 && hour <= 23 && Number.isInteger(minute) && minute >= 0 && minute <= 59) {
    return { hour, minute }
  }
  return { hour: 9, minute: 0 }
}

const clockOfDraft = (draft: Draft): ClockTime => {
  if (draft.kind === "cron") return clockOfCron(draft.cron)
  if (draft.kind === "once") {
    const date = new Date(draft.at)
    if (!Number.isNaN(date.getTime())) return { hour: date.getHours(), minute: date.getMinutes() }
  }
  return { hour: 9, minute: 0 }
}

const cronFor = (cadence: Exclude<ScheduleCadence, { kind: "interval" } | { kind: "once" }>, fallback: ClockTime) => {
  if (cadence.kind === "cron") return cadence.cron
  const hour = cadence.hour ?? fallback.hour
  const minute = cadence.minute ?? fallback.minute
  if (cadence.kind === "daily") return `${minute} ${hour} * * *`
  if (cadence.kind === "weekly") return `${minute} ${hour} * * ${cadence.weekdays.join(",")}`
  return `${minute} ${hour} ${cadence.day} * *`
}

/** Every interpreted value is constrained to the scheduler's existing Draft shape before review. */
export function draftForCreate(request: ScheduleRequest, projectID: string): Draft {
  const base = emptyDraft(projectID)
  const timezone = request.timezone ?? defaultTimezone()
  const cadence = request.cadence
  const draft: Draft = {
    ...base,
    title: request.title ?? "Scheduled task",
    prompt: request.prompt ?? request.title ?? "",
    timezone,
  }

  if (!cadence) return draft
  if (cadence.kind === "interval") return { ...draft, kind: "interval", everyMinutes: String(cadence.everyMinutes) }
  if (cadence.kind === "once") return { ...draft, kind: "once", at: localInputValue(cadence.at) }
  return { ...draft, kind: "cron", cron: cronFor(cadence, { hour: 9, minute: 0 }) }
}

/** Update keeps every existing field unless the request supplied a replacement. */
export function draftForUpdate(info: ScheduleInfo, request: ScheduleRequest): Draft {
  const base = draftFrom(info)
  const fallback = clockOfDraft(base)
  const time = request.time ?? fallback
  let next: Draft = {
    ...base,
    ...(request.title ? { title: request.title } : {}),
    ...(request.prompt ? { prompt: request.prompt } : {}),
    ...(request.timezone ? { timezone: request.timezone } : {}),
  }

  if (request.cadence) {
    if (request.cadence.kind === "interval") next = { ...next, kind: "interval", everyMinutes: String(request.cadence.everyMinutes) }
    else if (request.cadence.kind === "once") next = { ...next, kind: "once", at: localInputValue(request.cadence.at) }
    else next = { ...next, kind: "cron", cron: cronFor(request.cadence, time) }
  } else if (request.time) {
    if (next.kind === "cron") next = { ...next, cron: cronFor({ kind: "daily", ...time }, fallback) }
    else if (next.kind === "once") {
      const date = new Date(next.at)
      if (!Number.isNaN(date.getTime())) {
        date.setHours(time.hour, time.minute, 0, 0)
        next = { ...next, at: localInputValue(date.getTime()) }
      }
    }
  }

  return next
}

/** True when an update asks for a wall-clock time on a schedule that has no wall clock. */
export function timeChangeNeedsCadence(info: ScheduleInfo, request: ScheduleRequest): boolean {
  return info.kind === "interval" && request.time !== undefined && request.cadence === undefined
}

function parseAIJson(output: string): unknown {
  const cleaned = output.replace(/```(?:json)?/gi, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) return undefined
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return undefined
  }
}

const textValue = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 500) : undefined

const clockValue = (value: unknown): ClockTime | undefined => {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  const hour = Number(record.hour)
  const minute = Number(record.minute)
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return undefined
  return { hour, minute }
}

function cadenceValue(value: unknown): ScheduleCadence | undefined {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  const time = clockValue(record) ?? { hour: 9, minute: 0 }
  if (record.kind === "daily") return { kind: "daily", ...time }
  if (record.kind === "weekly") {
    const weekdays = Array.isArray(record.weekdays)
      ? [...new Set(record.weekdays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
      : []
    return { kind: "weekly", weekdays: weekdays.length > 0 ? weekdays : [1], ...time }
  }
  if (record.kind === "monthly") {
    const day = Number(record.day)
    return { kind: "monthly", day: Number.isInteger(day) && day >= 1 && day <= 31 ? day : 1, ...time }
  }
  if (record.kind === "interval") {
    const everyMinutes = Number(record.everyMinutes)
    return Number.isInteger(everyMinutes) && everyMinutes > 0 ? { kind: "interval", everyMinutes } : undefined
  }
  if (record.kind === "once") {
    const at = typeof record.at === "number" ? record.at : typeof record.at === "string" ? Date.parse(record.at) : NaN
    return Number.isFinite(at) && at > 0 ? { kind: "once", at } : undefined
  }
  if (record.kind === "cron") {
    const cron = textValue(record.cron)
    return cron && cron.split(/\s+/).length === 5 ? { kind: "cron", cron } : undefined
  }
  return undefined
}

const AI_INTENTS: ReadonlyArray<ScheduleIntent> = ["create", "list", "update", "pause", "resume", "delete", "run", "history"]

function requestFromAI(output: string, original: string): ScheduleRequest | undefined {
  const value = parseAIJson(output)
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  const intent = AI_INTENTS.includes(record.intent as ScheduleIntent)
    ? (record.intent as ScheduleIntent)
    : undefined
  if (!intent) return undefined

  const title = textValue(record.title)
  const prompt = textValue(record.prompt)
  const target = textValue(record.target)
  const project = textValue(record.project)
  const agent = textValue(record.agent)
  const timezone = validTimezone(textValue(record.timezone))
  const time = clockValue(record.time)
  let cadence = cadenceValue(record.cadence)
  if (intent === "run" && cadence) return { intent: "create", cadence, original }
  const clarify = textValue(record.clarify)

  return {
    intent,
    original,
    ...(title ? { title } : {}),
    ...(prompt ? { prompt } : {}),
    ...(target ? { target } : {}),
    ...(cadence ? { cadence } : {}),
    ...(time ? { time } : {}),
    ...(timezone ? { timezone } : {}),
    ...(project ? { project } : {}),
    ...(agent ? { agent } : {}),
    ...(clarify ? { clarify } : {}),
  }
}

function mergeAI(local: ScheduleRequest, ai: ScheduleRequest): ScheduleRequest {
  const intent = ai.intent
  const cadence = ai.cadence ?? local.cadence
  const time = ai.time ?? local.time
  let clarify = ai.clarify ?? local.clarify
  if ((intent === "create" || intent === "update") && !cadence && !time) {
    clarify ??=
      intent === "create"
        ? "When should this schedule run? Add a cadence such as “every weekday at 9am”, or open the editor to set one."
        : "What should change? Add a new time or cadence, or open the editor to review the schedule."
  }
  const target = ai.target ?? local.target
  if ((intent === "pause" || intent === "resume" || intent === "delete" || intent === "run" || intent === "update") && !target) {
    clarify ??= "Which schedule do you mean? Choose one from the list below."
  }
  return {
    intent,
    original: local.original,
    ...((ai.title ?? local.title) ? { title: ai.title ?? local.title } : {}),
    ...(intent === "create" ? { prompt: ai.prompt ?? local.prompt } : {}),
    ...(target ? { target } : {}),
    ...(cadence ? { cadence } : {}),
    ...(time ? { time } : {}),
    ...((ai.timezone ?? local.timezone) ? { timezone: ai.timezone ?? local.timezone } : {}),
    ...((ai.project ?? local.project) ? { project: ai.project ?? local.project } : {}),
    ...((ai.agent ?? local.agent) ? { agent: ai.agent ?? local.agent } : {}),
    ...(clarify ? { clarify } : {}),
  }
}

function aiPrompt(text: string, now: Date) {
  return [
    "Extract one OpenBots scheduling request. Return JSON only, with no prose or code fences.",
    `Current time: ${now.toISOString()}. Local timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"}.`,
    "JSON shape:",
    '{"intent":"create|list|update|pause|resume|delete|run|history","title":string|null,"prompt":string|null,"target":string|null,"project":string|null,"agent":string|null,"timezone":IANA|null,"time":{"hour":0-23,"minute":0-59}|null,"cadence":{"kind":"daily|weekly|monthly|interval|once|cron", ...}|null,"clarify":string|null}',
    'Cadence fields: daily {hour,minute}; weekly {weekdays:[0-6],hour,minute}; monthly {day,hour,minute}; interval {everyMinutes}; once {at:"ISO date"}; cron {cron:"five fields"}.',
    "Use create for requests that should become a scheduled job. Use run only for an immediate one-off run with no cadence. Use history for past runs. Preserve a schedule name in target.",
    `Request: ${JSON.stringify(text)}`,
  ].join("\n")
}

/**
 * Used only when deterministic parsing has too little signal. The model's output is parsed into the
 * same constrained request shape, never executed, and still passes through review/confirmation.
 */
export async function interpretScheduleRequest(sdk: ServerSDK, text: string): Promise<ScheduleRequest> {
  const local = parseScheduleRequest(text)
  if (!local.needsAI) return local
  try {
    const result = await sdk.api.generate.text({ prompt: aiPrompt(text, new Date()) })
    const ai = requestFromAI(result.text, text)
    return ai ? mergeAI(local, ai) : local
  } catch {
    return local
  }
}
