// Measures what orchestrating a plan costs, and what running it in parallel actually buys.
//
//   bun run benchmark:orchestration [--tasks 8] [--turn 250] [--repeat 3] [--json out.json]
//
// The same plan runs through the real TaskScheduler, the real WorkspaceGate and the real
// Concurrency governor; only the agent turn is simulated, at a fixed duration. So the wall times
// here are scheduling and coordination times, not provider latencies: the parallel rows finish
// sooner because turns overlap, never because a turn got faster. `chain` runs the same tasks as a
// dependency chain, which cannot overlap, and it is reported so the parallel figure is not read as
// a general speedup.
import { Deferred, Effect, Fiber, Layer, Ref } from "effect"
import { heapStats } from "bun:jsc"
import os from "node:os"
import { Agent } from "../src/agent"
import { Concurrency } from "../src/concurrency"
import { Project } from "../src/project"
import { Session } from "../src/session"
import { TaskScheduler } from "../src/session/task-scheduler"
import { WorkspaceGate } from "../src/session/workspace-gate"
import { TaskPlan } from "@openbots/schema/task-plan"

const GIB = 1024 ** 3
const MIB = 1024 ** 2

const args = process.argv.slice(2)
const flag = (name: string, fallback: number) => {
  const index = args.indexOf(`--${name}`)
  if (index === -1) return fallback
  const value = Number(args[index + 1])
  if (!Number.isFinite(value) || value <= 0) {
    console.error(`--${name} must be a positive number`)
    process.exit(1)
  }
  return value
}
const taskCount = flag("tasks", 8)
const turnMs = flag("turn", 250)
const repeat = flag("repeat", 3)
const jsonIndex = args.indexOf("--json")
const jsonPath = jsonIndex === -1 ? undefined : args[jsonIndex + 1]

/** Retained conversation state per agent, so memory growth is measured rather than assumed. */
const messageCount = 120

const retained = () => {
  Bun.gc(true)
  Bun.gc(true)
  const usage = process.memoryUsage()
  return { heapUsed: usage.heapUsed, rss: usage.rss, objects: heapStats().objectCount }
}

const conversation = (owner: string) =>
  Array.from({ length: messageCount }, () => `${owner}:${Array.from({ length: 20 }, () => crypto.randomUUID()).join("")}`)

type Mode = {
  readonly name: string
  /** Slots the governor allows. One slot is the single-agent baseline. */
  readonly limit: number
  /** Whether every task waits for the one before it, which cannot overlap at all. */
  readonly chain: boolean
}

const modes: readonly Mode[] = [
  { name: "single-agent", limit: 1, chain: false },
  { name: "parallel", limit: Math.min(taskCount, Concurrency.AUTO_MAX), chain: false },
  { name: "constrained", limit: Concurrency.LOW_MEMORY_LIMIT, chain: false },
  { name: "chain", limit: Concurrency.AUTO_MAX, chain: true },
]

type Row = {
  readonly mode: string
  readonly limit: number
  readonly tasks: number
  /** Sum of the simulated turn durations, i.e. the work if nothing overlapped. */
  readonly workMs: number
  /** The fastest wall time this shape of plan could reach at this limit. */
  readonly idealMs: number
  readonly wallMs: number
  /** Wall time beyond the ideal, which is dispatch, gate and governor cost. */
  readonly overheadMs: number
  readonly overheadPerTaskMs: number
  readonly peakActive: number
  readonly peakQueued: number
  readonly completed: number
  readonly failed: number
  readonly retainedMib: number
  readonly order: readonly string[]
}

const plan = (mode: Mode): TaskPlan.Plan => ({
  id: TaskPlan.ID.make(`plan_${mode.name}`),
  request: "Analyze the authentication flow, the database, the UI, and the tests.",
  tasks: Array.from({ length: taskCount }, (_, index) => ({
    id: TaskPlan.TaskID.make(`task-${index + 1}`),
    description: `Task ${index + 1}`,
    objective: `Complete task ${index + 1}`,
    type: "other" as const,
    agent: Agent.ID.make("build"),
    capabilities: [],
    dependencies: mode.chain && index > 0 ? [TaskPlan.TaskID.make(`task-${index}`)] : [],
    expectedOutput: "A result",
    status: "pending" as const,
    access: "read" as const,
  })),
})

type Sample = {
  readonly totalMemory: number
  readonly availableMemory: number
  readonly processMemory: number
  readonly cpus: number
  readonly load: number
}

async function measure(mode: Mode, sample: Sample): Promise<Row> {
  const before = retained()
  const program = Effect.gen(function* () {
    const governor = yield* Concurrency.Service
    const gate = yield* WorkspaceGate.Service
    const workspace = `/bench/orchestration/${mode.name}`
    const peakActive = yield* Ref.make(0)
    const peakQueued = yield* Ref.make(0)
    const started = yield* Ref.make<readonly string[]>([])
    const held: string[][] = []

    // One simulated child turn: it holds a governor slot exactly like a real agent execution,
    // presents the same release, and keeps conversation state alive until it finishes.
    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        const sessionID = Session.ID.make(`ses_bench_${mode.name}_${input.task.id}`)
        const done = yield* Deferred.make<TaskScheduler.Outcome>()
        const fiber = yield* governor
          .schedule(
            {
              sessionID,
              projectID: Project.ID.make("prj_bench"),
              machine: mode.limit,
              limit: mode.limit,
            },
            Effect.gen(function* () {
              const status = yield* governor.status
              yield* Ref.update(peakActive, (value) => Math.max(value, status.active.length))
              yield* Ref.update(peakQueued, (value) => Math.max(value, status.queued.length))
              yield* Ref.update(started, (value) => [...value, String(input.task.id)])
              held.push(conversation(String(input.task.id)))
              yield* Effect.sleep(turnMs)
              yield* governor.release(sessionID)
              yield* Deferred.succeed(done, { state: "completed", output: `finished ${input.task.description}` })
            }),
          )
          .pipe(Effect.forkScoped)
        return {
          sessionID,
          outcome: Deferred.await(done),
          cancel: Fiber.interrupt(fiber).pipe(Effect.asVoid),
        }
      })

    const run = yield* TaskScheduler.start({
      plan: plan(mode),
      parentSessionID: Session.ID.make(`ses_bench_parent_${mode.name}`),
      workspace,
      spawn,
    })
    const result = yield* run.awaitAll({ timeout: 120_000 })
    return {
      state: result.state,
      completed: result.tasks.filter((task) => task.status === "completed").length,
      failed: result.tasks.filter((task) => task.status === "failed" || task.status === "skipped").length,
      peakActive: yield* Ref.get(peakActive),
      peakQueued: yield* Ref.get(peakQueued),
      order: yield* Ref.get(started),
      holds: yield* gate.status(workspace),
      held,
    }
  })

  const layer = Layer.merge(
    Layer.effect(
      Concurrency.Service,
      Concurrency.make({ sample: () => ({ ...sample }) }),
    ),
    WorkspaceGate.layer,
  )
  const clock = performance.now()
  const result = await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(layer)))
  const wallMs = performance.now() - clock
  const after = retained()
  const waves = mode.chain ? taskCount : Math.ceil(taskCount / mode.limit)
  const idealMs = waves * turnMs
  // Holds are checked rather than assumed: a leaked one would slow the next plan in that folder.
  if (result.holds.exclusive !== undefined || result.holds.readers.length > 0 || result.holds.queued.length > 0)
    throw new Error(`the ${mode.name} run left a workspace hold behind`)

  return {
    mode: mode.name,
    limit: mode.limit,
    tasks: taskCount,
    workMs: taskCount * turnMs,
    idealMs,
    wallMs,
    overheadMs: Math.max(0, wallMs - idealMs),
    overheadPerTaskMs: Math.max(0, wallMs - idealMs) / taskCount,
    peakActive: result.peakActive,
    peakQueued: result.peakQueued,
    completed: result.completed,
    failed: result.failed,
    retainedMib: Math.max(0, after.heapUsed - before.heapUsed) / MIB,
    order: result.order,
  }
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

/** Every mode runs on the same declared machine, so a fast host cannot flatter one of them. */
const machines = Math.max(4, Math.round(os.totalmem() / GIB))
const sample: Sample = {
  totalMemory: machines * GIB,
  availableMemory: machines * GIB * 0.6,
  processMemory: process.memoryUsage().rss,
  cpus: os.availableParallelism(),
  load: 0,
}

const rows: Row[] = []
for (const mode of modes) {
  const runs: Row[] = []
  for (let attempt = 0; attempt < repeat; attempt++) runs.push(await measure(mode, sample))
  const [first] = runs
  rows.push({ ...first!, wallMs: median(runs.map((row) => row.wallMs)) })
}

const pad = (value: number, width: number) => String(Math.round(value)).padStart(width)
console.log(
  [
    `tasks ${taskCount} · simulated turn ${turnMs} ms · repeats ${repeat} · median wall`,
    "",
    "mode            slots  work    ideal    wall   overhead  /task   peak  queued  done  failed  heap",
    ...rows.map(
      (row) =>
        `${row.mode.padEnd(15)} ${String(row.limit).padStart(5)} ${pad(row.workMs, 6)} ${pad(row.idealMs, 7)} ` +
        `${pad(row.wallMs, 7)} ${pad(row.overheadMs, 9)} ${pad(row.overheadPerTaskMs, 6)} ${String(row.peakActive).padStart(5)} ` +
        `${String(row.peakQueued).padStart(7)} ${String(row.completed).padStart(5)} ${String(row.failed).padStart(7)} ` +
        `${row.retainedMib.toFixed(1).padStart(5)} MiB`,
    ),
  ].join("\n"),
)

const single = rows.find((row) => row.mode === "single-agent")!
const parallel = rows.find((row) => row.mode === "parallel")!
const constrained = rows.find((row) => row.mode === "constrained")!
const chain = rows.find((row) => row.mode === "chain")!
console.log(
  `\nparallel is ${(single.wallMs / parallel.wallMs).toFixed(2)}× the single-agent wall time; ` +
    `constrained is ${(single.wallMs / constrained.wallMs).toFixed(2)}×; ` +
    `the dependency chain is ${(chain.wallMs / single.wallMs).toFixed(2)}×.`,
)

const problems = [
  ...rows
    .filter((row) => row.completed !== taskCount)
    .map((row) => `${row.mode}: only ${row.completed} of ${taskCount} tasks completed`),
  ...rows
    .filter((row) => row.peakActive > row.limit)
    .map((row) => `${row.mode}: ${row.peakActive} agents ran with a limit of ${row.limit}`),
  ...rows.filter((row) => row.failed > 0).map((row) => `${row.mode}: ${row.failed} tasks did not complete`),
  ...rows.filter((row) => row.order.length !== taskCount).map((row) => `${row.mode}: not every task started`),
]
// A chain cannot overlap, so it must take at least its full work; independent work must not.
if (chain.wallMs < chain.workMs * 0.9) problems.push(`chain: ${Math.round(chain.wallMs)} ms is faster than its own work`)
if (parallel.wallMs >= single.wallMs) problems.push("parallel: no wall-time gain over one agent at a time")
if (constrained.wallMs >= single.wallMs)
  problems.push("constrained: no wall-time gain over one agent at a time")

if (problems.length > 0) {
  console.error(`\n${problems.join("\n")}`)
  process.exitCode = 1
}

if (jsonPath) {
  await Bun.write(jsonPath, JSON.stringify({ taskCount, turnMs, repeat, sample, rows }, undefined, 2))
}
