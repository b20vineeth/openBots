export * as SearchTargets from "./search-targets.js"

import type { Tool } from "../tool.js"
import { Context, Deferred, Effect, Exit, Fiber } from "effect"
import { FileAccess } from "../file-access.js"
import { ProjectRoots } from "../project-roots.js"

export const Scope = ["location", "project"] as const
export type Scope = (typeof Scope)[number]

/** Root searches that may run at once; each is one ripgrep process that already parallelizes internally. */
export const ROOT_CONCURRENCY = 4

const RootConcurrency = Context.Reference<number>("@openbots/SearchTargets/RootConcurrency", {
  defaultValue: () => ROOT_CONCURRENCY,
})

/** Overrides root concurrency only within an effect, primarily for product-path benchmarks. */
export const withConcurrency =
  (concurrency: number) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, RootConcurrency, concurrency)

export interface CollectOptions {
  /** Maximum roots searched at once. Production uses `ROOT_CONCURRENCY`; benchmarks vary it explicitly. */
  readonly concurrency?: number
}

type CollectState = "complete" | "truncated" | "failed"

/**
 * Searches independent roots concurrently and merges them in root order. Each root is bounded to
 * `limit + 1` items, so the merged result and truncation flag equal those of searching the roots one
 * after another, while a slow or large root no longer delays the others.
 *
 * Outcomes are recorded per root index and evaluated only in root order. A later root's failure is
 * therefore speculative: once the finished prefix already holds more than `limit` items it cannot
 * contribute, so its failure is discarded and the valid truncated result stands. Conversely, a failure
 * in the required prefix fails the search, because the root's matches are unknown and sequential
 * search would have stopped there. Unneeded roots are interrupted and their cleanup is awaited before
 * returning, while caller interruption still propagates.
 */
export const collect = <T, A, E, R>(
  roots: readonly T[],
  limit: number,
  search: (root: T, limit: number, index: number) => Effect.Effect<readonly A[], E, R>,
  options?: CollectOptions,
) =>
  Effect.gen(function* () {
    if (roots.length === 0) return { items: [] as readonly A[], truncated: false }

    const concurrency = options?.concurrency ?? (yield* RootConcurrency)
    const outcomes: Array<Exit.Exit<readonly A[], E> | undefined> = roots.map(() => undefined)
    const decided = yield* Deferred.make<CollectState>()

    const evaluate = (): CollectState | undefined => {
      let total = 0
      for (const outcome of outcomes) {
        if (outcome === undefined) return undefined
        if (Exit.isFailure(outcome)) return "failed"
        total += outcome.value.length
        if (total > limit) return "truncated"
      }
      return "complete"
    }

    const record = (index: number, outcome: Exit.Exit<readonly A[], E>) =>
      Effect.sync(() => {
        if (Deferred.isDoneUnsafe(decided)) return
        outcomes[index] = outcome
        const state = evaluate()
        if (state !== undefined) Deferred.doneUnsafe(decided, Exit.succeed(state))
      })

    const state = yield* Effect.scoped(
      Effect.gen(function* () {
        const worker = yield* Effect.forkScoped(
          Effect.forEach(
            roots,
            (root, index) =>
              search(root, limit + 1, index).pipe(
                Effect.exit,
                Effect.flatMap((outcome) => record(index, outcome)),
              ),
            { concurrency, discard: true },
          ),
        )
        const state = yield* Deferred.await(decided)
        // Interruption waits for every root fiber and its finalizers, so no search outlives this call.
        yield* Fiber.interrupt(worker)
        return state
      }),
    )

    if (state === "failed") {
      for (const outcome of outcomes) {
        if (outcome !== undefined && Exit.isFailure(outcome)) return yield* Effect.failCause(outcome.cause)
      }
    }

    // Only the contiguous settled prefix can contribute; later roots were interrupted once this
    // result was established.
    const end = outcomes.indexOf(undefined)
    const settled = end === -1 ? outcomes : outcomes.slice(0, end)
    const items = settled.flatMap((outcome) => (outcome === undefined || Exit.isFailure(outcome) ? [] : outcome.value))
    return { items: items.slice(0, limit), truncated: items.length > limit }
  })

/** Bounded model-facing note for paths ripgrep could not read, so partial results are not mistaken for complete ones. */
export const incompleteNote = (errors: readonly string[]) => {
  const lines = errors
    .flatMap((error) => error.split(/\r?\n/))
    .filter((line) => line.length > 0)
    // Roots report in root order, but the same unreadable path can appear in more than one root.
    .filter((line, index, all) => all.indexOf(line) === index)
  const shown = lines.slice(0, 3).map((line) => (line.length > 300 ? line.slice(0, 300) + "..." : line))
  return [
    `(Results may be incomplete: some paths could not be searched${lines.length > 3 ? ` (${lines.length} errors, first 3 shown)` : ""}.)`,
    ...shown.map((line) => `  ${line}`),
  ].join("\n")
}

/**
 * Directories one search covers. An explicit path always wins, so `scope: "project"` can never widen a
 * request that named its own folder. Otherwise "project" adds the session project's associated folders,
 * taken from stored state and reduced to the outermost ones so a nested folder is not reported twice.
 *
 * Services arrive as arguments because a tool's per-call effect may not require an environment; the
 * plugin captures them once when it registers.
 */
export const resolve = (input: {
  readonly requested: FileAccess.Target
  readonly explicit: boolean
  readonly scope: Scope
  readonly context: Tool.Context
  readonly access: FileAccess.Interface
  readonly roots: ProjectRoots.Interface
}) =>
  Effect.gen(function* () {
    if (input.explicit || input.scope === "location") return [input.requested]
    const session = yield* input.roots.forSession(input.context.sessionID)
    if (session.folders.length === 0) return [input.requested]
    return yield* Effect.forEach(ProjectRoots.outermost(session.folders), (folder) =>
      input.access.resolve({ path: folder.directory, kind: "directory" }, input.context),
    )
  })
