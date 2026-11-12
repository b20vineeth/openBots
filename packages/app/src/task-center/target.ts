import type { ServerConnection } from "@/runtime/server/registry"
import type { LayoutRoute } from "@/shell/state/layout"

/**
 * Which server the Task Center opens for (M-9). A server-scoped screen already knows its server, so the
 * route wins; elsewhere the home selection is the user's last explicit choice, then the first visible
 * server — the same order the titlebar uses when it needs a server outside a session.
 */
export function taskCenterServerKey(input: {
  route: LayoutRoute
  selection: ServerConnection.Key | undefined
  visible: ReadonlyArray<ServerConnection.Key>
}): ServerConnection.Key | undefined {
  if (
    input.route.type === "session" ||
    input.route.type === "project" ||
    input.route.type === "tasks" ||
    input.route.type === "scheduler" ||
    input.route.type === "knowledge"
  ) {
    return input.route.server
  }

  return input.selection ?? input.visible[0]
}
