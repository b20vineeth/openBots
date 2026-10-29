export * as SearchTargets from "./search-targets.js"

import type { Tool } from "../tool.js"
import { Effect } from "effect"
import { FileAccess } from "../file-access.js"
import { ProjectRoots } from "../project-roots.js"

export const Scope = ["location", "project"] as const
export type Scope = (typeof Scope)[number]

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
