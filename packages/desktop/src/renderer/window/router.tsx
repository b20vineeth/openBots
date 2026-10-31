import { createMemoryHistory, MemoryRouter, type BaseRouterProps } from "@solidjs/router"
import { onCleanup } from "solid-js"
import { getLastActiveWorkspaceUrl, setLastActiveWorkspaceUrl } from "./route-storage"

/**
 * Restores the window's destination once. `initialUrl` is the URL startup validation approved; when
 * it is absent the saved value is read directly, which is only the case for a router that mounted
 * before validation had a server list to check against.
 */
export function DesktopMemoryRouter(props: BaseRouterProps & { windowID: string; initialUrl?: string }) {
  const history = createMemoryHistory()
  const initialUrl = props.initialUrl ?? getLastActiveWorkspaceUrl(props.windowID)

  if (initialUrl !== "/") history.set({ value: initialUrl, replace: true, scroll: false })
  // Utility routes such as Settings are dropped here, so the saved workspace survives them.
  onCleanup(history.listen((value) => setLastActiveWorkspaceUrl(props.windowID, value)))

  return <MemoryRouter {...props} history={history} />
}
