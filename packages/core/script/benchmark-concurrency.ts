// Measures the bounded-concurrency governor: how many agents a machine may run at once, and
// how much memory their retained conversation state costs while they run.
//
//   bun run benchmark:concurrency [--machine 4] [--agents 12] [--messages 120] [--json out.json]
//
// `--machine` pins the simulated machine in GiB; the real machine is measured only for the
// default row when the flag is absent. Retention is heapUsed after two forced GCs, so the
// per-agent figure is a lower bound: it holds decoded conversation state, not provider
// stream buffers, which is why the governor reserves headroom above it.
import { heapStats } from "bun:jsc"
import os from "node:os"
import { Deferred, Effect, Layer, Ref } from "effect"
import { Concurrency } from "../src/concurrency"
import { Project } from "../src/project"
import { Session } from "../src/session"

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
const machine = flag("machine", Math.max(2, Math.round(os.totalmem() / GIB)))
const agentCount = flag("agents", 12)
const messageCount = flag("messages", 200)
const jsonIndex = args.indexOf("--json")
const jsonPath = jsonIndex === -1 ? undefined : args[jsonIndex + 1]

const gib = (value: number) => (value / GIB).toFixed(2).padStart(6)
const mib = (value: number) => (value / MIB).toFixed(1).padStart(7)

const retained = () => {
  Bun.gc(true)
  Bun.gc(true)
  const usage = process.memoryUsage()
  return { heapUsed: usage.heapUsed, rss: usage.rss, objects: heapStats().objectCount }
}

/** One conversation message with a tool result, sized like a real turn's payload. */
function conversation(size: number, owner: string) {
  return Array.from({ length: size }, (_, index) => {
    // Unique text per agent and message, so the measurement sees real retention rather than
    // ropes or strings shared with another agent's history.
    const body = Array.from({ length: 60 }, () => crypto.randomUUID()).join("")
    return {
      id: `${owner}_msg_${index}`,
      role: index % 2 === 0 ? "assistant" : "user",
      text: body,
      parts: [
        { type: "text", text: body },
        {
          type: "tool",
          tool: "read",
          state: { status: "completed", input: { filePath: `/project/${owner}.ts` }, output: body },
        },
      ],
    }
  })
}

type Row = {
  machine: number
  cpus: number
  machineLimit: number
  limit: number
  lowMemoryLimit: number
  peakActive: number
  completed: number
  order: string[]
  retainedPerAgent?: number
  wallMs: number
}

/** `deep` also measures retained heap; one row per process is enough, so keep it to that row. */
async function measure(memory: number, cpus: number, deep: boolean): Promise<Row> {
  const sample = {
    totalMemory: memory,
    availableMemory: memory * 0.6,
    processMemory: process.memoryUsage().rss,
    cpus,
    load: 0,
  }
  const lowMemory = memory <= Concurrency.LOW_MEMORY_TOTAL
  const machineLimit = Concurrency.autoLimit(sample, 0)
  const limit = Concurrency.projectLimit({ machine: machineLimit, lowMemory })
  const before = retained()

  const program = Effect.gen(function* () {
    const governor = yield* Concurrency.Service
    const peak = yield* Ref.make(0)
    const started = yield* Ref.make<Session.ID[]>([])
    const done = yield* Deferred.make<void>()
    const held: unknown[] = []

    yield* Effect.forEach(
      Array.from({ length: agentCount }, (_, index) => Session.ID.make(`ses_bench_${index}`)),
      (sessionID) =>
        governor
          .enqueue(
            {
              sessionID,
              projectID: Project.ID.make("prj_bench"),
              machine: limit,
              limit,
            },
            Effect.gen(function* () {
              yield* Ref.update(started, (ids) => [...ids, sessionID])
              const status = yield* governor.status
              yield* Ref.update(peak, (value) => Math.max(value, status.active.length))
              // Hold this agent's conversation while it "runs", then free its slot.
              held.push(conversation(messageCount, sessionID))
              yield* Effect.yieldNow
              yield* governor.release(sessionID)
              if ((yield* Ref.get(started)).length === agentCount) yield* Deferred.succeed(done, undefined)
            }),
          )
          .pipe(Effect.forkScoped),
      { discard: true },
    )

    yield* Deferred.await(done)
    return { peak: yield* Ref.get(peak), order: yield* Ref.get(started), held }
  })

  const layer = Layer.effect(Concurrency.Service, Concurrency.make({ sample: () => sample }))
  const clock = performance.now()
  const result = await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(layer)))
  const wallMs = performance.now() - clock
  const after = retained()
  const retainedPerAgent = deep
    ? Math.max(0, after.heapUsed - before.heapUsed) / Math.max(1, result.held.length)
    : undefined

  return {
    machine: memory,
    cpus,
    machineLimit,
    limit,
    lowMemoryLimit: Concurrency.projectLimit({ machine: machineLimit, lowMemory: true }),
    peakActive: result.peak,
    completed: result.order.length,
    order: result.order,
    retainedPerAgent,
    wallMs,
  }
}

const rows = [
  await measure(4 * GIB, 2, true),
  await measure(8 * GIB, 4, false),
  await measure(16 * GIB, 8, false),
  await measure(32 * GIB, 16, false),
  ...([4, 8, 16, 32].includes(machine)
    ? []
    : [await measure(machine * GIB, Math.max(2, Math.round(machine / 2)), false)]),
]

console.log(
  [
    "machine    cpus  auto  limit  low-mem  peak  completed  retained/agent  wall",
    ...rows.map(
      (row) =>
        `${gib(row.machine)} GiB ${String(row.cpus).padStart(5)} ${String(row.machineLimit).padStart(5)} ` +
        `${String(row.limit).padStart(6)} ${String(row.lowMemoryLimit).padStart(8)} ` +
        `${String(row.peakActive).padStart(5)} ${String(row.completed).padStart(10)} ` +
        `${row.retainedPerAgent === undefined ? "      -" : mib(row.retainedPerAgent)} MiB ` +
        `${String(Math.round(row.wallMs)).padStart(8)} ms`,
    ),
  ].join("\n"),
)
console.log(`\nreserved per agent: ${mib(Concurrency.PER_AGENT_MEMORY)} MiB; agents requested: ${agentCount}`)

const oversubscribed = rows.filter((row) => row.peakActive > row.limit)
if (oversubscribed.length > 0) {
  console.error(`\npeak concurrency exceeded the advertised limit for ${oversubscribed.length} machine row(s)`)
  process.exitCode = 1
}
const starved = rows.filter((row) => row.completed !== agentCount)
if (starved.length > 0) {
  console.error(`\nqueued agents did not all run for ${starved.length} machine row(s)`)
  process.exitCode = 1
}

if (jsonPath) {
  await Bun.write(
    jsonPath,
    JSON.stringify(
      { machine, agentCount, messageCount, perAgentMemory: Concurrency.PER_AGENT_MEMORY, rows },
      undefined,
      2,
    ),
  )
}
