export * as SearchTargets from "./search-targets.js"

import type { Tool } from "../tool.js"
import { Deferred, Effect } from "effect"
import { FileAccess } from "../file-access.js"
import { ProjectRoots } from "../project-roots.js"

export const Scope = ["location", "project"] as const
export type Scope = (typeof Scope)[number]

/** Root searches that may run at once; each is one ripgrep process that already parallelizes internally. */
export const ROOT_CONCURRENCY = 4

/**
 * Searches independent roots concurrently and merges them in root order. Each root is bounded to
 * `limit + 1` items, so the merged result and truncation flag equal those of searching the roots one
 * after another, while a slow or large root no longer delays the others. Once the finished prefix of
 * roots already holds more than `limit` items, later roots cannot contribute and are interrupted. Any
 * root failure fails the search and interrupts the rest, as the sequential loop did.
 */
export const collect = <T, A, E, R>(
  roots: readonly T[],
  limit: number,
  search: (root: T, limit: number) => Effect.Effect<readonly A[], E, R>,
) =>
  Effect.gen(function* () {
    const found: Array<readonly A[] | undefined> = roots.map(() => undefined)
    const satisfied = yield* Deferred.make<void>()
    const prefixFull = () => {
      const counts = found.map((items) => items?.length)
      const end = counts.indexOf(undefined)
      const total = (end === -1 ? counts : counts.slice(0, end)).reduce<number>((sum, count) => sum + (count ?? 0), 0)
      return total > limit
    }
    yield* Effect.forEach(
      roots,
      (root, index) =>
        search(root, limit + 1).pipe(
          Effect.flatMap((items) => {
            found[index] = items
            return prefixFull() ? Deferred.succeed(satisfied, undefined) : Effect.void
          }),
        ),
      { concurrency: ROOT_CONCURRENCY, discard: true },
    ).pipe(Effect.raceFirst(Deferred.await(satisfied)))
    const end = found.indexOf(undefined)
    const items = (end === -1 ? found : found.slice(0, end)).flatMap((list) => list ?? [])
    return { items: items.slice(0, limit), truncated: items.length > limit }
  })

/** Bounded model-facing note for paths ripgrep could not read, so partial results are not mistaken for complete ones. */
export const incompleteNote = (errors: readonly string[]) => {
  const lines = errors.flatMap((error) => error.split(/\r?\n/)).filter((line) => line.length > 0)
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
