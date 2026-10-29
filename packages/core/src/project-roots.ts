export * as ProjectRoots from "./project-roots.js"

import { Context, Effect, Layer } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { containsDirectory, sameDirectory } from "@openbots/util/path"
import { AbsolutePath } from "./schema.js"
import { ProjectV2 } from "./project-v2.js"
import { SessionStore } from "./session/store.js"
import { SessionSchema } from "./session/schema.js"

export interface Folder {
  readonly directory: AbsolutePath
  readonly primary: boolean
}

export interface Scope {
  /** The stored project that owns the session, when it has one. */
  readonly projectID: ProjectV2.ID | undefined
  /** Authorized source folders in stored order. Empty for a session without a project record. */
  readonly folders: readonly Folder[]
}

export interface Interface {
  /**
   * The authorized source folders of a session's project. Both halves come from stored state — the
   * session row's project id and that project's row — so a request, a tool argument or a model answer
   * can never add a folder to the set.
   */
  readonly forSession: (sessionID: SessionSchema.ID) => Effect.Effect<Scope>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/ProjectRoots") {}

/**
 * The folder that owns `absolute`, choosing the most specific match so a nested folder keeps its own
 * identity, or the primary folder when two configured folders are the same directory.
 */
export const folderOf = (folders: readonly Folder[], absolute: string) => {
  const matches = folders.filter((folder) => containsDirectory(folder.directory, absolute))
  if (matches.length === 0) return undefined
  return matches.reduce((best, folder) =>
    folder.directory.length > best.directory.length ? folder : best,
  )
}

/** Folders not already covered by an earlier folder, so one search does not report a subtree twice. */
export const outermost = (folders: readonly Folder[]) =>
  folders.reduce<Folder[]>((kept, folder) => {
    const covered = kept.some((other) => containsDirectory(other.directory, folder.directory))
    return covered ? kept : [...kept, folder]
  }, [])

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
  const sessions = yield* SessionStore.Service
  const projects = yield* ProjectV2.Service

  const forSession = Effect.fn("ProjectRoots.forSession")(function* (sessionID: SessionSchema.ID) {
    const session = yield* sessions.get(sessionID)
    if (session?.projectV2ID === undefined) return { projectID: undefined, folders: [] } satisfies Scope
    const project = yield* projects.get(session.projectV2ID).pipe(Effect.orElseSucceed(() => undefined))
    if (project === undefined) return { projectID: undefined, folders: [] } satisfies Scope
    return {
      projectID: project.id,
      folders: project.roots.map((directory) => ({
        directory,
        primary: project.defaultRoot !== null && sameDirectory(project.defaultRoot, directory),
      })),
    } satisfies Scope
  })

    return Service.of({ forSession })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [SessionStore.node, ProjectV2.node] })
