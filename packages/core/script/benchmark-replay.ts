/**
 * Real measurements for the OB-69 replay read model.
 *
 * The projection is pure, so these numbers cover the CPU and memory a reader pays after the store
 * has loaded rows. Database latency is measured by the store's own tests, not invented here.
 */
import type { Evidence, Plan, TaskState, TimelineEntry } from "../src/session/replay.js"
import { compare, events, frame, integrity, lineage, windowOf } from "../src/session/replay-timeline.js"
import type { TimelineInput } from "../src/session/replay-timeline.js"

const sizes = [100, 1_000, 10_000, 100_000]

function build(size: number): TimelineInput {
  const taskCount = Math.max(1, Math.floor(size / 3))
  const tasks: TaskState[] = Array.from({ length: taskCount }, (_, index) => ({
    taskID: `t${index}`,
    status: index % 11 === 0 ? "failed" : "completed",
    attempt: 1,
    agent: "builder",
    startedAt: index * 10,
    completedAt: index * 10 + 5,
    ...(index % 11 === 0 ? { error: `task ${index} failed` } : {}),
  }))
  const plan: Plan = {
    id: "plan-bench",
    tasks: tasks.map((task) => task.taskID),
    entries: tasks.map((task) => ({ id: task.taskID })),
  }
  const evidence: Evidence[] = Array.from({ length: size }, (_, index) => ({
    planID: "plan-bench",
    taskID: `t${index % taskCount}`,
    attempt: 1,
    type: index % 2 === 0 ? "command" : "unit_test",
    source: "shell",
    reference: `recorded-${index}`,
    status: index % 9 === 0 ? "failed" : "verified",
    timeCreated: index,
  }))
  const timeline: TimelineEntry[] = Array.from({ length: Math.floor(size / 3) }, (_, index) => ({
    id: String(index + 1),
    taskID: `t${index % taskCount}`,
    attempt: 1,
    kind: "task_started",
    at: index,
    initiator: "scheduler",
  }))
  return { sessionID: "ses-bench", projectID: "proj-bench", plan, tasks, evidence, timeline }
}

function median(values: readonly number[]) {
  const ordered = [...values].sort((left, right) => left - right)
  return ordered[Math.floor(ordered.length / 2)]!
}

function measure(run: () => void) {
  const samples: number[] = []
  for (let index = 0; index < 3; index += 1) {
    const start = performance.now()
    run()
    samples.push(performance.now() - start)
  }
  return median(samples)
}

const rows: {
  size: number
  events: number
  build: number
  window: number
  frame: number
  compare: number
  bytesPerEvent: number
}[] = []

for (const size of sizes) {
  const input = build(size)
  Bun.gc(true)
  const before = process.memoryUsage().heapUsed
  const projected = events(input)
  const bytesPerEvent = Math.round(JSON.stringify(projected).length / Math.max(1, projected.length))
  const selected = projected[Math.floor(projected.length / 2)]?.id ?? ""
  const buildTime = measure(() => void events(input))
  const windowTime = measure(() => void windowOf(projected, { cursor: selected, direction: "jump", limit: 50 }))
  const frameTime = measure(() => void frame(projected, projected.length - 1))
  const compareTime = measure(() =>
    void compare(projected, input.plan.id, projected[0]!.id, projected.at(-1)!.id),
  )
  Bun.gc(true)
  const heap = process.memoryUsage().heapUsed - before
  const report = integrity(projected, { projectID: "proj-bench", sessionID: "ses-bench", planID: "plan-bench" })
  const attempts = lineage({
    planID: input.plan.id,
    attempts: [{ attempt: 0, status: "completed", startedAt: 0 }],
  })
  rows.push({
    size,
    events: projected.length,
    build: buildTime,
    window: windowTime,
    frame: frameTime,
    compare: compareTime,
    bytesPerEvent,
  })
  console.log(
    `${String(size).padStart(7)} rows | ${String(projected.length).padStart(7)} events | ` +
      `build ${buildTime.toFixed(1).padStart(8)} ms | window ${windowTime.toFixed(2).padStart(6)} ms | ` +
      `frame ${frameTime.toFixed(2).padStart(6)} ms | compare ${compareTime.toFixed(1).padStart(7)} ms | ` +
      `heap ${(heap / 1024 / 1024).toFixed(1).padStart(7)} MiB | ~${bytesPerEvent} B/event | ` +
      `integrity ${report.corrupt ? "CORRUPT" : "ok"} | lineage ${attempts.length}`,
  )
  if (projected.length !== windowOf(projected).window.total)
    throw new Error("window total disagrees with the projected timeline")
}

const at = (size: number) => rows.find((row) => row.size === size)!
const thresholds = [
  { name: "build 1,000 events < 100 ms", actual: at(1_000).build, limit: 100 },
  { name: "build 10,000 events < 500 ms", actual: at(10_000).build, limit: 500 },
  { name: "build 100,000 events < 5,000 ms", actual: at(100_000).build, limit: 5_000 },
  { name: "navigation window < 10 ms", actual: Math.max(...rows.map((row) => row.window)), limit: 10 },
  { name: "state comparison at 100,000 < 250 ms", actual: at(100_000).compare, limit: 250 },
]
console.log("\nThresholds")
for (const entry of thresholds)
  console.log(
    `${entry.actual <= entry.limit ? "PASS" : "FAIL"}  ${entry.name} — ${entry.actual.toFixed(1)} ms (limit ${entry.limit} ms)`,
  )
if (thresholds.some((entry) => entry.actual > entry.limit)) process.exitCode = 1
