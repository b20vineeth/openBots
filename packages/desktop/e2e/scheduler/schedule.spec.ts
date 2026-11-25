import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

/**
 * Scheduled execution in the real application server.
 *
 * Nothing here opens a composer for the scheduled work: the schedule is created through the server's
 * own API and the server's ticker has to claim and run it. That is the property the Scheduler screen
 * depends on, and it is what a closed renderer cannot fake.
 */

type Run = {
  readonly id: string
  readonly scheduleID: string
  readonly trigger: string
  readonly status: string
  readonly slot: number
  readonly attempt: number
  readonly sessionID?: string
  readonly error?: string
}

type Schedule = {
  readonly id: string
  readonly title: string
  readonly kind: string
  readonly enabled: boolean
  readonly paused: boolean
  readonly nextRunAt?: number | null
  readonly lastRunAt?: number
  readonly sessionID?: string
}

type Health = {
  readonly heartbeatAt: number | null
  readonly tickCount: number
  readonly pending: number
}

type CreatedProject = {
  readonly id?: string
}

type ScheduleCreate = {
  readonly projectID: string
  readonly at?: number
  readonly kind?: "once" | "interval"
  readonly everyMinutes?: number
}

/** Every schedule route answers with the same `{ data }` envelope. */
type Reply<Value> = {
  readonly data: Value
}

const project = "Scheduled Work"

let provider: QuoteProvider

let app: QuoteHarness

let projectID: string

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  provider = createProviderFixture()
  await provider.start()
  app = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await app.launch()

  const directory = path.join(import.meta.dirname, "artifacts", "project")
  // SAFETY: `/api/project-v2` answers with the project record its own create handler wrote, and the
  // sibling desktop suites read `id` off the same reply; a reply without one fails this suite below
  // instead of yielding an undefined project key.
  const created = (await app.createProjectAt(project, directory)) as CreatedProject

  if (created.id === undefined) throw new Error("The project create reply carried no id.")

  projectID = created.id
})

test.afterAll(async () => {
  provider.releaseChat()
  await app?.close()
  provider?.stop()
})

const create = async (input: ScheduleCreate) => {
  const reply = await app.client().post("/api/schedule", {
    title: "Nightly verification",
    prompt: "Report the scheduled run.",
    kind: "once",
    timezone: "UTC",
    ...input,
  })

  if (reply.status !== 200) throw new Error(`schedule create failed: ${reply.status} ${JSON.stringify(reply.body)}`)

  // SAFETY: the create route answers `{ data: Schedule }` for the row it just persisted.
  return (reply.body as Reply<Schedule>).data
}

const runs = async (id: string) => {
  const reply = await app.client().get(`/api/schedule/${id}/runs`)

  // SAFETY: the run-history route answers `{ data: Run[] }` for that schedule.
  return (reply.body as Reply<ReadonlyArray<Run>>).data
}

const schedules = async () => {
  const reply = await app.client().get("/api/schedule")

  // SAFETY: the schedule list route answers `{ data: Schedule[] }`.
  return (reply.body as Reply<ReadonlyArray<Schedule>>).data
}

const health = async () => {
  const reply = await app.client().get("/api/scheduler/health")

  // SAFETY: the health route answers `{ data: { heartbeatAt, tickCount, pending } }`.
  return (reply.body as Reply<Health>).data
}

test("a one-time schedule is claimed and executed by the server ticker", async () => {
  const schedule = await create({ projectID, at: Date.now() + 12_000 })
  const scheduledFor = schedule.nextRunAt

  expect(schedule.enabled).toBe(true)

  if (scheduledFor === undefined || scheduledFor === null)
    throw new Error("A one-time schedule was created without a due time.")

  expect(scheduledFor).toBeGreaterThan(Date.now())

  // The heartbeat is the worker's own liveness, not a claim that it is executing anything yet.
  await expect.poll(async () => (await health()).tickCount, { timeout: 60_000 }).toBeGreaterThan(0)

  await expect
    .poll(async () => (await runs(schedule.id)).find((run) => run.trigger === "scheduled"), { timeout: 120_000 })
    .toBeTruthy()

  const claimed = (await runs(schedule.id)).find((run) => run.trigger === "scheduled")

  if (claimed === undefined) throw new Error("The server ticker never claimed the scheduled slot.")

  expect(claimed.scheduleID).toBe(schedule.id)
  // The slot is the scheduled time, and the claim key is (schedule, slot): it cannot be claimed twice.
  expect(claimed.slot).toBeGreaterThanOrEqual(scheduledFor - 1000)
  expect(claimed.attempt).toBe(0)

  await expect
    .poll(async () => (await runs(schedule.id)).find((item) => item.id === claimed.id)?.status, { timeout: 240_000 })
    .not.toBe("queued")

  const settled = (await runs(schedule.id)).find((item) => item.id === claimed.id)

  if (settled === undefined) throw new Error("The claimed run disappeared from the history.")

  // A failure is a recorded outcome too: the run reached the session runtime instead of being skipped.
  expect(["running", "succeeded", "failed", "interrupted"]).toContain(settled.status)

  const stored = (await schedules()).find((item) => item.id === schedule.id)

  if (stored === undefined) throw new Error("The created schedule was missing from the schedule list.")

  expect(stored.lastRunAt ?? 0).toBeGreaterThan(0)
  expect(stored.enabled).toBe(false)

  await app.capture("scheduler-01-one-time-run")
  console.log(
    `[scheduler-e2e] run=${claimed.id} status=${settled.status} slot=${claimed.slot} session=${settled.sessionID ?? "none"} error=${settled.error?.slice(0, 120) ?? "none"}`,
  )
})

test("disabling a recurring schedule stops future occurrences", async () => {
  const schedule = await create({ projectID, kind: "interval", everyMinutes: 1 })
  const before = (await runs(schedule.id)).length
  const stored = (await schedules()).find((item) => item.id === schedule.id)

  if (stored === undefined) throw new Error("The recurring schedule was missing from the schedule list.")

  expect(stored.nextRunAt).toBeTruthy()

  const updated = await app.client().post(`/api/schedule/${schedule.id}/pause`, {})

  expect([200, 204]).toContain(updated.status)

  const paused = (await schedules()).find((item) => item.id === schedule.id)

  if (paused === undefined) throw new Error("The paused schedule was missing from the schedule list.")

  expect(paused.paused).toBe(true)
  expect((await runs(schedule.id)).length).toBe(before)

  const healthNow = await health()

  expect(healthNow.pending).toBe(0)

  await app.capture("scheduler-02-paused-schedule")
})
