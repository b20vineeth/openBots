import { createMemoryHistory, MemoryRouter, type BaseRouterProps } from "@solidjs/router"
import { onCleanup } from "solid-js"
import { getLastActiveWorkspaceUrl, setLastActiveWorkspaceUrl } from "./route-storage"

export function DesktopMemoryRouter(props: BaseRouterProps & { windowID: string }) {
  const history = createMemoryHistory()
  const initialUrl = getLastActiveWorkspaceUrl(props.windowID)

  if (initialUrl !== "/") history.set({ value: initialUrl, replace: true, scroll: false })
  // Utility routes such as Settings are dropped here, so the saved workspace survives them.
  onCleanup(history.listen((value) => setLastActiveWorkspaceUrl(props.windowID, value)))

  return <MemoryRouter {...props} history={history} />
}
