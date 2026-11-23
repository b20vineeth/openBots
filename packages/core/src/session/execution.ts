export * as SessionExecution from "./execution.js"

import { Cause, Context, Effect, Exit, Layer } from "effect"
import { Bus } from "../bus.js"
import { Concurrency } from "../concurrency.js"
import { Config } from "../config.js"
import { Database } from "../database/database.js"
import { Job } from "../job.js"
import { Instance } from "../instance/service.js"
import { ProjectV2 } from "../project-v2.js"
import { Shell } from "../shell.js"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { SessionEvent } from "./event.js"
import { SessionRunCoordinator } from "./run-coordinator.js"
import { SessionRunner } from "./runner/index.js"
import { SessionSchema } from "./schema.js"
import { SessionStore } from "./store.js"
import { toSessionError } from "./to-session-error.js"
import { SessionInbox, type Promotable } from "./inbox.js"

export interface Interface {
  /** Snapshots active execution owned by this process. */
  readonly active: Effect.Effect<ReadonlySet<SessionSchema.ID>>
  /** Checks process-local ownership, including interruption cleanup and terminal settlement. */
  readonly isActive: (sessionID: SessionSchema.ID) => Effect.Effect<boolean>
  /** Starts execution while idle or joins the active execution. */
  readonly resume: (sessionID: SessionSchema.ID) => Effect.Effect<void, SessionRunner.RunError>
  /** Registers newly recorded work. Repeated wakeups may coalesce. */
  readonly wake: (sessionID: SessionSchema.ID) => Effect.Effect<void>
  /**
   * Interrupt active work owned by this process. Idle interruption is a no-op. Resolves once
   * the interruption is accepted; cleanup settles asynchronously in the execution fiber.
   * Returns whether an active execution was interrupted. Compose with `awaitIdle` when
   * settlement matters.
   */
  readonly interrupt: (
    sessionID: SessionSchema.ID,
    options?: {
      readonly resume?: boolean
    },
  ) => Effect.Effect<boolean>
  /** Resolves once this process owns no active execution for the Session. Returns immediately when idle and never starts work. */
  readonly awaitIdle: (sessionID: SessionSchema.ID) => Effect.Effect<void>
}

/** Routes execution from a Session ID to its selected instance's runner. */
export class Service extends Context.Service<Service, Interface>()("@openbots/SessionExecution") {}

type InterruptReason = "user" | "shutdown"

export function terminal(exit: Exit.Exit<void, SessionRunner.RunError>, reason?: InterruptReason) {
  if (Exit.isSuccess(exit)) return { type: "succeeded" as const }
  if (Cause.hasInterrupts(exit.cause)) return { type: "interrupted" as const, reason: reason ?? "shutdown" }
  return { type: "failed" as const, error: toSessionError(Cause.squash(exit.cause)) }
}

/** Process-local execution: drains run in this process using the selected instance. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* SessionStore.Service
    const instances = yield* Instance.Service
    const bus = yield* Bus.Service
    const jobs = yield* Job.Service
    const concurrency = yield* Concurrency.Service
    const db = (yield* Database.Service).db
    // Subagent child sessions are bounded: one slot is one running agent, whatever it
    // does inside its turn. The session the user is talking to is never queued.
    const governed = (session: SessionSchema.Info | undefined): session is SessionSchema.Info =>
      session !== undefined && session.parentID !== undefined
    // Capacity inputs are read from the project the session belongs to, and any failure
    // falls back to the resource sample's own safe default.
    const admission = Effect.fnUntraced(function* (session: SessionSchema.Info) {
      const sampled = yield* concurrency.resources
      const local = yield* Effect.gen(function* () {
        const config = yield* Config.Service
        const shell = yield* Shell.Service
        return {
          settings: Config.latest(yield* config.entries(), "concurrency"),
          shells: (yield* shell.list()).length,
        }
      }).pipe(
        instances.provide(session),
        // A project that cannot be loaded (missing directory, incomplete location graph)
        // contributes no settings; the machine sample alone still yields a safe limit.
        Effect.catchCause(() => Effect.succeed(undefined)),
      )
      const machine = Concurrency.autoLimit(sampled, local?.shells ?? 0)
      const settings = local?.settings
      const lowMemory = settings?.low_memory ?? sampled.totalMemory <= Concurrency.LOW_MEMORY_TOTAL
      const providerID = session.model?.providerID
      return {
        sessionID: session.id,
        projectID: session.projectID,
        ...(providerID === undefined ? {} : { providerID }),
        ...(session.parentID === undefined ? {} : { parentID: session.parentID }),
        machine,
        limit: Concurrency.projectLimit({ configured: settings?.max_agents, lowMemory, machine }),
        ...(providerID === undefined || settings?.providers?.[providerID] === undefined
          ? {}
          : { providerLimit: settings.providers[providerID] }),
      } satisfies Concurrency.Admission
    })
    const reportLifecycle = <A>(sessionID: SessionSchema.ID, effect: Effect.Effect<A>) =>
      effect.pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError("Failed to publish Session execution lifecycle", cause).pipe(
                Effect.annotateLogs({ sessionID }),
              ),
        ),
        Effect.asVoid,
      )
    // Write-ahead claim: starting records the durable intent that a turn is in flight, in the same
    // transaction as the started event. Terminals release it — except shutdown interruption, which
    // preserves the claim so the next server start resumes the turn. A claim that survives with no
    // terminal is the signature of a process that died without teardown (crash, SIGKILL, eviction);
    // recovery is a property of the database, never of a shutdown hook that may not run.
    const claimOnCommit = (sessionID: SessionSchema.ID) => ({
      commit: () => store.claim(sessionID),
    })
    const releaseOnCommit = (sessionID: SessionSchema.ID) => ({
      commit: () => store.release(sessionID),
    })
    /**
     * A project removed while its conversation still had queued work must not start another step, so the
     * check runs at every drain: the recursion below is the step boundary. Pending inbox items stay
     * durable, so reopening the project can still run them instead of the work being lost.
     */
    const projectStillRegistered = Effect.fnUntraced(function* (session: SessionSchema.Info) {
      if (session.projectV2ID === undefined) return true
      if (!(yield* ProjectV2.archivedState(db, session.projectV2ID))) return true
      yield* Effect.logWarning("Skipped Session execution for a removed project").pipe(
        Effect.annotateLogs({ sessionID: session.id, projectID: session.projectV2ID }),
      )
      return false
    })
    /**
     * A turn is only complete when every tool call it started reached a terminal state. A process
     * can otherwise leave a `running` tool behind (a lost dispatch, a stale restart, an approval
     * path that returned without settling) and still drain cleanly, which used to publish
     * `Execution.Succeeded` and release the claim while the mandatory tool had never executed.
     * This is the last line of defence: the tool is terminalized as an execution error and the
     * turn is reported as failed, never as a successful idle turn with unfinished work.
     */
    const settleUnfinishedTools = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const messages = yield* store.context(sessionID).pipe(Effect.orElseSucceed(() => []))
      let unfinished = 0
      for (const message of messages) {
        if (message.type !== "assistant") continue
        for (const tool of message.content) {
          if (tool.type !== "tool") continue
          if (tool.state.status !== "running" && tool.state.status !== "streaming") continue
          unfinished += 1
          const metadata = tool.state.status === "running" ? tool.state.metadata : undefined
          yield* bus.publish(SessionEvent.Tool.Failed, {
            sessionID,
            assistantMessageID: message.id,
            id: tool.id,
            error: {
              type: "tool.unsettled",
              message: `Tool execution did not settle: ${tool.name}`,
            },
            executed: tool.executed === true,
            ...(metadata === undefined || Object.keys(metadata).length === 0 ? {} : { metadata }),
          })
        }
      }
      return unfinished
    })
    const drain = Effect.fnUntraced(function* (
      sessionID: SessionSchema.ID,
      force: boolean,
      continuation?: SessionRunner.Continuation,
      promotable: SessionInbox.Promotable = "input",
    ): Effect.fn.Return<void, SessionRunner.RunError> {
      const session = yield* store.get(sessionID)
      if (!session) return yield* Effect.die(new Error(`Session not found: ${sessionID}`))
      if (!(yield* projectStillRegistered(session))) return
      // A held conversation accepts no queued work. The gate sits at every drain because a step
      // boundary is exactly where the next queued item would be promoted, and it reads the durable
      // hold rather than any in-memory flag.
      if (yield* store.queueHeld(sessionID)) {
        yield* Effect.logInfo("Skipped Session execution while the queue is held").pipe(
          Effect.annotateLogs({ sessionID }),
        )
        return
      }
      const result = yield* SessionRunner.Service.use((runner) =>
        runner.drain({ sessionID, force, continuation, promotable }),
      ).pipe(
        instances.provide(session),
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError("Failed to drain Session", cause).pipe(Effect.annotateLogs({ sessionID })),
        ),
      )
      return yield* SessionRunner.DrainResult.$match(result, {
        Complete: () => Effect.void,
        Moved: (result) => drain(sessionID, false, result.continuation, promotable),
        Reloaded: (result) => drain(sessionID, result.force, result.continuation, promotable),
      })
    })
    const coordinator = yield* SessionRunCoordinator.make<SessionSchema.ID, SessionRunner.RunError, InterruptReason>({
      started: (sessionID) =>
        reportLifecycle(
          sessionID,
          bus.publish(SessionEvent.Execution.Started, { sessionID }, claimOnCommit(sessionID)),
        ),
      drain: (sessionID, force, promotable) =>
        drain(sessionID, force, undefined, promotable).pipe(
          Effect.withSpan("SessionExecution.drain", { attributes: { "session.id": sessionID } }),
        ),
      // One terminal observation per busy period, covering every coalesced drain.
      settled: (sessionID, exit, reason) =>
        reportLifecycle(
          sessionID,
          Effect.gen(function* () {
            const outcome = terminal(exit, reason)
            if (outcome.type === "succeeded") {
              const unfinished = yield* settleUnfinishedTools(sessionID)
              if (unfinished === 0) {
                yield* bus.publish(SessionEvent.Execution.Succeeded, { sessionID }, releaseOnCommit(sessionID))
                return
              }
              // The tool errors above are already durable; fail the turn so the Session cannot
              // report success (or become idle) while a mandatory call never executed.
              yield* bus.publish(
                SessionEvent.Execution.Failed,
                {
                  sessionID,
                  error: {
                    type: "tool.unsettled",
                    message: `${unfinished} tool call${unfinished === 1 ? "" : "s"} did not settle`,
                  },
                },
                releaseOnCommit(sessionID),
              )
              return
            }
            if (outcome.type === "interrupted") {
              // Deliberate stops release the claim; shutdown keeps it for restart continuity.
              if (outcome.reason !== "shutdown") yield* jobs.cancel(sessionID)
              yield* bus.publish(
                SessionEvent.Execution.Interrupted,
                { sessionID, reason: outcome.reason },
                outcome.reason === "shutdown" ? undefined : releaseOnCommit(sessionID),
              )
              return
            }
            yield* bus.publish(
              SessionEvent.Execution.Failed,
              {
                sessionID,
                error: outcome.error,
              },
              releaseOnCommit(sessionID),
            )
          }).pipe(
            // The slot is freed whichever way the busy period ended, including a failure while
            // publishing the terminal event, so capacity can never leak.
            Effect.ensuring(concurrency.release(sessionID)),
          ),
        ),
    })

    /**
     * Subagent children go through the governor; the primary Session keeps the old path so
     * a plan never leaves the user waiting behind their own agents. The slot is released by
     * the coordinator's `settled` hook, whichever way the busy period ends.
     */
    const wake = (sessionID: SessionSchema.ID, promotable: Promotable = "input") =>
      Effect.gen(function* () {
        const session = yield* store.get(sessionID)
        // Queued requests stay durable while held; they are simply not dispatched.
        if (yield* store.queueHeld(sessionID)) return
        const advisory = coordinator.wake(sessionID, promotable)
        if (!governed(session)) return yield* advisory
        yield* concurrency.enqueue(yield* admission(session), advisory)
      })

    return Service.of({
      // Queued agents count as busy: their project stays loaded and a move or an interrupt
      // must treat them as work in flight rather than idle Sessions.
      active: Effect.gen(function* () {
        const running = yield* coordinator.active
        const governor = yield* concurrency.status
        const admitted = [...governor.active, ...governor.queued]
        if (admitted.length === 0) return running
        return new Set([...running, ...admitted.map((agent) => agent.sessionID)])
      }),
      isActive: (sessionID) =>
        Effect.gen(function* () {
          if (yield* coordinator.isActive(sessionID)) return true
          return yield* concurrency.isActive(sessionID)
        }),
      interrupt: (sessionID, options) =>
        Effect.gen(function* () {
          // Work still waiting for a slot is cancelled before it can start; a slot it was
          // granted in the same instant is freed by the coordinator's `settled` hook.
          const abandoned = yield* concurrency.abandon(sessionID)
          const interrupted = yield* coordinator.interrupt(sessionID, "user")
          if (!options?.resume) return interrupted || abandoned
          // Resume steering input and between-turn control work from the interrupted
          // intent. Queued next-turn prompts stay parked: a steer-scoped drain never
          // promotes them, and a control item behind a queued prompt waits its turn.
          // Interruption acknowledges before cleanup settles, so this wake usually lands
          // on the stopping execution's doorbell and starts the successor at settle.
          // Reading the inbox concurrently with the dying drain is safe: delivery consumes
          // rows inside uninterruptible publications, so a steer row is either still
          // promotable here or was fully delivered and needs no resumption.
          const next = yield* SessionInbox.nextPromotable(db, sessionID, "input")
          if (next === undefined) return interrupted || abandoned
          if (next.delivery === "steer" || next.type === "compaction" || next.type === "move")
            yield* wake(sessionID, "steer")
          return interrupted || abandoned
        }),
      resume: (sessionID) =>
        Effect.gen(function* () {
          const session = yield* store.get(sessionID)
          if (!governed(session)) return yield* coordinator.run(sessionID)
          // Waits in the queue rather than joining: a resumed child holds no slot until it runs.
          yield* concurrency.schedule(yield* admission(session), coordinator.run(sessionID))
        }).pipe(Effect.withSpan("SessionExecution.resume", { attributes: { "session.id": sessionID } })),
      wake,
      awaitIdle: coordinator.awaitIdle,
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionStore.node, Instance.node, Bus.node, Database.node, Job.node, Concurrency.node],
})

/** Low-level compatibility layer for callers that only need durable Session recording. */
export const noopLayer = Layer.succeed(
  Service,
  Service.of({
    active: Effect.succeed(new Set()),
    isActive: () => Effect.succeed(false),
    resume: () => Effect.void,
    wake: () => Effect.void,
    interrupt: () => Effect.succeed(false),
    awaitIdle: () => Effect.void,
  }),
)
