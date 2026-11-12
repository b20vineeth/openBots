import type { ScheduleInfo, ScheduleRun } from "@openbots/client/promise"

/**
 * Scheduler view model.
 *
 * Schedules are wall-clock jobs the server owns: this module only formats what the server reported and
 * validates a draft before it is sent. It never computes a next run locally, which keeps the displayed
 * time and the server's own planning from disagreeing.
 */

export type Status = "active" | "paused" | "disabled"

export const statusOf = (info: ScheduleInfo): Status => (!info.enabled ? "disabled" : info.paused ? "paused" : "active")

export const statusLabel = (status: Status): string =>
  status === "active" ? "Active" : status === "paused" ? "Paused" : "Disabled"

export const statusTone = (status: Status): string =>
  status === "active"
    ? "text-[var(--v2-state-fg-success)]"
    : status === "paused"
      ? "text-[var(--v2-state-fg-warning)]"
      : "text-text-weaker"

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const part = (major: number, majorUnit: string, minor: number, minorUnit: string) =>
  minor === 0 ? `${major} ${majorUnit}` : `${major} ${majorUnit} ${minor} ${minorUnit}`

/** Coarse duration for history and countdowns; a true value, never an estimate. */
export const elapsed = (milliseconds: number): string => {
  if (milliseconds < 0) return "—"
  if (milliseconds < SECOND) return "<1 s"
  if (milliseconds < MINUTE) return `${Math.floor(milliseconds / SECOND)} s`
  if (milliseconds < HOUR) return part(Math.floor(milliseconds / MINUTE), "m", Math.floor((milliseconds % MINUTE) / SECOND), "s")
  if (milliseconds < DAY) return part(Math.floor(milliseconds / HOUR), "h", Math.floor((milliseconds % HOUR) / MINUTE), "m")
  return `${Math.floor(milliseconds / DAY)} d`
}

/** Interval schedules read as a duration, since "every 90 minutes" is clearer than an hour and a half. */
export const intervalLabel = (minutes: number): string => {
  if (minutes % (60 * 24) === 0) return `Every ${minutes / (60 * 24)} d`
  if (minutes % 60 === 0) return `Every ${minutes / 60} h`
  return `Every ${minutes} min`
}

export const cadence = (info: ScheduleInfo): string => {
  if (info.kind === "cron") return `Cron ${info.cron ?? ""} · ${info.timezone}`
  if (info.kind === "interval") return `${intervalLabel(info.everyMinutes ?? 0)} · ${info.timezone}`
  return info.at === undefined ? "One time" : `Once · ${new Date(info.at).toLocaleString()}`
}

export const nextRunLabel = (info: ScheduleInfo, now: number): string => {
  const status = statusOf(info)
  if (status === "disabled") return "Disabled"
  if (status === "paused") return "Paused"
  if (info.nextRunAt === undefined || info.nextRunAt === null) return "Not scheduled"
  return info.nextRunAt <= now ? "Due now" : `in ${elapsed(info.nextRunAt - now)}`
}

export const lastRunLabel = (info: ScheduleInfo, now: number): string =>
  info.lastRunAt === undefined ? "Never run" : `${elapsed(now - info.lastRunAt)} ago`

export const runDuration = (run: ScheduleRun): string =>
  run.time.completed === undefined ? "running" : elapsed(run.time.completed - run.time.started)

export const runTone = (status: ScheduleRun["status"]): string => {
  if (status === "succeeded") return "text-[var(--v2-state-fg-success)]"
  if (status === "failed") return "text-[var(--v2-state-fg-danger)]"
  if (status === "running" || status === "queued") return "text-[var(--v2-state-fg-warning)]"
  return "text-text-weak"
}

/** A schedule is busy while any attempt is queued or running; Run Now is refused in that state. */
export const activeRun = (runs: ReadonlyArray<ScheduleRun> | undefined): ScheduleRun | undefined =>
  runs?.find((run) => run.status === "queued" || run.status === "running")

export type Draft = {
  readonly id?: string
  readonly title: string
  readonly prompt: string
  readonly projectID: string
  readonly agent: string
  readonly model: string
  readonly kind: ScheduleInfo["kind"]
  readonly at: string
  readonly everyMinutes: string
  readonly cron: string
  readonly timezone: string
}

export const defaultTimezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

const pad = (value: number) => String(value).padStart(2, "0")

/** `datetime-local` speaks local wall time without a zone, so the value is built from local parts. */
export const localInputValue = (at: number): string => {
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const localInputEpoch = (value: string): number | undefined => {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.getTime()
}

export const emptyDraft = (projectID = ""): Draft => ({
  title: "",
  prompt: "",
  projectID,
  agent: "",
  model: "",
  kind: "interval",
  at: localInputValue(Date.now() + 60 * 60 * 1_000),
  everyMinutes: "60",
  cron: "0 9 * * 1-5",
  timezone: defaultTimezone(),
})

export const draftFrom = (info: ScheduleInfo): Draft => ({
  id: info.id,
  title: info.title,
  prompt: info.prompt,
  projectID: info.projectID ?? "",
  agent: info.agent ?? "",
  model: info.model === undefined ? "" : `${info.model.providerID}/${info.model.id}`,
  kind: info.kind,
  at: info.at === undefined ? localInputValue(Date.now() + 60 * 60 * 1_000) : localInputValue(info.at),
  everyMinutes: String(info.everyMinutes ?? 60),
  cron: info.cron ?? "",
  timezone: info.timezone,
})

/**
 * The fields every draft sends. Optional kind fields are omitted rather than sent empty, so switching a
 * schedule from interval to cron cannot leave a stale interval behind.
 */
export function draftFields(draft: Draft, now = Date.now()) {
  const title = draft.title.trim()
  if (!title) return { ok: false as const, message: "Give the schedule a title." }
  const prompt = draft.prompt.trim()
  if (!prompt) return { ok: false as const, message: "Describe what the agent should do." }
  if (!draft.projectID) return { ok: false as const, message: "Choose a project for this schedule." }
  if (!draft.timezone.trim()) return { ok: false as const, message: "Choose a timezone." }

  const at = draft.kind === "once" ? localInputEpoch(draft.at) : undefined
  if (draft.kind === "once") {
    if (at === undefined) return { ok: false as const, message: "Choose when the schedule runs." }
    if (at <= now) return { ok: false as const, message: "Choose a start time in the future." }
  }
  const everyMinutes = draft.kind === "interval" ? Number(draft.everyMinutes) : undefined
  if (draft.kind === "interval" && (!Number.isInteger(everyMinutes) || (everyMinutes ?? 0) < 1))
    return { ok: false as const, message: "Enter at least one minute between runs." }
  const cron = draft.kind === "cron" ? draft.cron.trim() : undefined
  if (draft.kind === "cron" && !cron) return { ok: false as const, message: "Enter a five-field cron expression." }

  return {
    ok: true as const,
    value: {
      title,
      prompt,
      kind: draft.kind,
      timezone: draft.timezone.trim(),
      ...(at === undefined ? {} : { at }),
      ...(everyMinutes === undefined ? {} : { everyMinutes }),
      ...(cron === undefined ? {} : { cron }),
    },
  }
}

/** A model choice is stored as `provider/model` in the form; the server wants the two parts apart. */
export function parseModel(value: string): { readonly providerID: string; readonly id: string } | undefined {
  const providerEnd = value.indexOf("/")
  if (providerEnd <= 0) return undefined
  const id = value.slice(providerEnd + 1)
  return id ? { providerID: value.slice(0, providerEnd), id } : undefined
}

/** The repeat select only offers these three, so an unexpected value falls back to the default cadence. */
export const kindOf = (value: string): Draft["kind"] =>
  value === "once" ? "once" : value === "cron" ? "cron" : "interval"

export type ViewState = "loading" | "error" | "empty" | "ready"

export const viewState = (input: {
  readonly loading: boolean
  readonly error?: string
  readonly schedules: ReadonlyArray<ScheduleInfo>
}): ViewState =>
  input.loading ? "loading" : input.error !== undefined ? "error" : input.schedules.length === 0 ? "empty" : "ready"
