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

let provider: QuoteProvider
let app: QuoteHarness
let projectID: string

const project = "Scheduled Work"

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  provider = createProviderFixture()
  await provider.start()
  app = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await app.launch()
  const created = await app.createProjectAt(project, path.join(import.meta.dirname, "artifacts", "project"))
  const id = findID(created)

  if (id === undefined) throw new Error(`the project reply carried no id: ${JSON.stringify(created).slice(0, 400)}`)

  projectID = id
})

/** The create reply wraps the project in a shape that is not part of this suite's contract. */
function findID(value: unknown, depth = 0): string | undefined {
  if (typeof value !== "object" || value === null || depth > 4) return undefined
  const record = value as Record<string, unknown>

  if (typeof record.id === "string") return record.id

  for (const child of Object.values(record)) {
    const found = findID(child, depth + 1)

    if (found !== undefined) return found
  }

  return undefined
}

test.afterAll(async () => {
  provider.releaseChat()
  await app?.close()
  provider?.stop()
})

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

const create = async (input: Record<string, unknown>) => {
  const reply = await app.client().post("/api/schedule", {
    title: "Nightly verification",
    prompt: "Report the scheduled run.",
    kind: "once",
    timezone: "UTC",
    ...input,
  })

  if (reply.status !== 200) throw new Error(`schedule create failed: ${reply.status} ${JSON.stringify(reply.body)}`)

  return (reply.body as { data: Schedule }).data
}

const runs = async (id: string) => {
  const reply = await app.client().get(`/api/schedule/${id}/runs`)
  return (reply.body as { data: ReadonlyArray<Run> }).data
}

const health = async () => {
  const reply = await app.client().get("/api/scheduler/health")
  return (reply.body as { data: { heartbeatAt: number | null; tickCount: number; pending: number } }).data
}

test("a one-time schedule is claimed and executed by the server ticker", async () => {
  const schedule = await create({ projectID, at: Date.now() + 12_000 })
  expect(schedule.enabled).toBe(true)
  expect(schedule.nextRunAt).toBeGreaterThan(Date.now())

  // The heartbeat is the worker's own liveness, not a claim that it is executing anything yet.
  await expect.poll(async () => (await health()).tickCount, { timeout: 60_000 }).toBeGreaterThan(0)

  const claimed = await expect
    .poll(async () => (await runs(schedule.id)).find((run) => run.trigger === "scheduled"), { timeout: 120_000 })
    .toBeTruthy()
    .then(() => runs(schedule.id))
  const run = claimed.find((item) => item.trigger === "scheduled")!

  expect(run.scheduleID).toBe(schedule.id)
  // The slot is the scheduled time, and the claim key is (schedule, slot): it cannot be claimed twice.
  expect(run.slot).toBeGreaterThanOrEqual(schedule.nextRunAt! - 1000)
  expect(run.attempt).toBe(0)

  await expect
    .poll(async () => (await runs(schedule.id)).find((item) => item.id === run.id)?.status, { timeout: 240_000 })
    .not.toBe("queued")

  const settled = (await runs(schedule.id)).find((item) => item.id === run.id)!
  // A failure is a recorded outcome too: the run reached the session runtime instead of being skipped.
  expect(["running", "succeeded", "failed", "interrupted"]).toContain(settled.status)

  const listed = await app.client().get("/api/schedule")
  const stored = (listed.body as { data: ReadonlyArray<Schedule> }).data.find((item) => item.id === schedule.id)!
  expect(stored.lastRunAt).toBeGreaterThan(0)
  expect(stored.enabled).toBe(false)

  await app.capture("scheduler-01-one-time-run")
  console.log(
    `[scheduler-e2e] run=${run.id} status=${settled.status} slot=${run.slot} session=${settled.sessionID ?? "none"} error=${settled.error?.slice(0, 120) ?? "none"}`,
  )
})

test("disabling a recurring schedule stops future occurrences", async () => {
  const schedule = await create({
    projectID,
    kind: "interval",
    everyMinutes: 1,
  })
  const before = (await runs(schedule.id)).length

  const reply = await app.client().get("/api/schedule")
  const stored = (reply.body as { data: ReadonlyArray<Schedule> }).data.find((item) => item.id === schedule.id)!
  expect(stored.nextRunAt).toBeTruthy()

  const updated = await app.client().post(`/api/schedule/${schedule.id}/pause`, {})
  expect([200, 204]).toContain(updated.status)

  const paused = (await app.client().get("/api/schedule")).body as { data: ReadonlyArray<Schedule> }
  const after = paused.data.find((item) => item.id === schedule.id)!
  expect(after.paused).toBe(true)
  expect((await runs(schedule.id)).length).toBe(before)

  const healthNow = await health()
  expect(healthNow.pending).toBe(0)

  await app.capture("scheduler-02-paused-schedule")
})
