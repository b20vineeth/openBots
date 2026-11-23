export * as Projects from "./projects.js"

/**
 * Trusted project resolution for extension authorization.
 *
 * The renderer can ask about a project, but it cannot decide that one exists. Every project identity
 * used by a grant or an invocation is confirmed against the server's own project list, using the
 * credential the desktop already holds for that server. An unknown project, an unreachable server or
 * a session that belongs to a different project resolves to nothing, and nothing is denied as a
 * missing project rather than trusted.
 */

import { Option, Schema } from "effect"
import { Project } from "@openbots/schema/project"
import { Session } from "@openbots/schema/session"

export type Endpoint = {
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
}

export type Resolved = {
  readonly id: string
  readonly root: string
  readonly name?: string
}

export type Request = {
  readonly projectID: string
  /** When present, the session must exist and belong to the same project. */
  readonly sessionID?: string
}

export type Resolver = ReturnType<typeof createResolver>

const Projects = Schema.Array(Project.Info)

/**
 * Creates a resolver over one server. The endpoint is read on every call, so a restarted server's
 * new URL or credential is used without restarting the app.
 */
export function createResolver(endpoint: () => Endpoint | undefined, fetcher: typeof fetch = fetch) {
  const list = async (): Promise<ReadonlyArray<Resolved>> => {
    const target = endpoint()

    if (!target) return []
    const response = await fetcher(`${trim(target.url)}/api/project`, {
      headers: target.headers,
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined)

    if (!response?.ok) return []
    const json = await response.json().catch(() => undefined)

    return Option.match(Schema.decodeUnknownOption(Projects)(json), {
      onNone: () => [],
      onSome: (items) =>
        items.map((item) => ({
          id: item.id,
          root: item.canonical,
          ...(item.name === undefined ? {} : { name: item.name }),
        })),
    })
  }

  return {
    list,
    /**
     * Resolves the requested project, and its session when one is named. A session that does not
     * exist, or that belongs to another project, refuses the whole resolution.
     */
    async resolve(request: Request): Promise<Resolved | undefined> {
      const target = endpoint()

      if (!target) return undefined
      const project = (await list()).find((item) => item.id === request.projectID)

      if (!project) return undefined
      if (request.sessionID === undefined) return project

      const response = await fetcher(`${trim(target.url)}/api/session/${encodeURIComponent(request.sessionID)}`, {
        headers: target.headers,
        signal: AbortSignal.timeout(5_000),
      }).catch(() => undefined)

      if (!response?.ok) return undefined
      const json = await response.json().catch(() => undefined)
      const session = Option.getOrUndefined(Schema.decodeUnknownOption(Session.Info)(json))

      if (!session || String(session.projectID) !== request.projectID) return undefined

      return project
    },
  }
}

function trim(url: string) {
  return url.endsWith("/") ? url.slice(0, -1) : url
}
