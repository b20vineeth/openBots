import { base64Encode } from "@openbots/util/encode"
import { ServerConnection } from "@/runtime/server/registry"
import { decode64 } from "@/runtime/persistence/base64"

export function sessionHref(server: ServerConnection.Key, sessionID: string) {
  return `/server/${base64Encode(server)}/session/${sessionID}`
}

export function tasksHref(server: ServerConnection.Key) {
  return `/server/${base64Encode(server)}/tasks`
}

export function schedulerHref(server: ServerConnection.Key) {
  return `/server/${base64Encode(server)}/scheduler`
}

export function knowledgeHref(server: ServerConnection.Key) {
  return `/server/${base64Encode(server)}/knowledge`
}

export function projectHref(server: ServerConnection.Key, projectID: string) {
  return `/server/${base64Encode(server)}/project/${projectID}`
}

export function requireServerKey(segment: string | undefined) {
  const key = decode64(segment)

  if (!key || base64Encode(key) !== segment) throw new Error("Invalid server route")

  return ServerConnection.Key.make(key)
}

type SessionParent = { id: string; parentID?: string }

export async function rootSession<T extends SessionParent>(session: T, get: (sessionID: string) => Promise<T>) {
  const seen = new Set([session.id])
  let current = session

  while (current.parentID) {
    if (seen.has(current.parentID)) throw new Error(`Session parent cycle: ${current.parentID}`)
    seen.add(current.parentID)
    current = await get(current.parentID)
  }

  return current
}
