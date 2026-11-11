import { contextBridge, ipcRenderer } from "electron"

/** One page as main reports it: where its native view is, and what it shows. */
type State = {
  bounds: { x: number; y: number; width: number; height: number }
  visible: boolean
  url: string
  title: string
}

/** Whose page it is, and the host embed that presents it. */
type Page = { tabID: string; embed: string }

// SAFETY: each channel's handler in ./main.ts resolves the value the caller names; this preload is
// the harness's stand-in for the app's extension bridge, scoped to the card's needs.
const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

contextBridge.exposeInMainWorld("harness", {
  fixtureURL: () => invoke<string>("harness:fixture"),
  open: (sessionID: string, tabID: string) => invoke<Page>("harness:open", sessionID, tabID),
  lookup: (sessionID: string, tabID?: string) => invoke<Page>("harness:lookup", sessionID, tabID),
  focus: (sessionID: string, tabID: string) => invoke<void>("harness:focus", sessionID, tabID),
  close: (sessionID: string, tabID: string) => invoke<void>("harness:close", sessionID, tabID),
  embed: (id: string, layout: unknown) => invoke<void>("harness:embed", id, layout),
  release: (id: string) => invoke<void>("harness:release", id),
  state: (id: string) => invoke<State | undefined>("harness:state", id),
  text: (id: string) => invoke<string | undefined>("harness:text", id),
  capture: (id: string) => invoke<string | undefined>("harness:capture", id),
  windowShot: () => invoke<string | undefined>("harness:window-shot"),
  resize: (width: number, height: number) => invoke<void>("harness:resize", width, height),
  zoom: (factor: number) => invoke<void>("harness:zoom", factor),
  viewEval: (id: string, script: string) => invoke<unknown>("harness:view-eval", id, script),
  click: (id: string, x: number, y: number) => invoke<void>("harness:click", id, x, y),
  type: (id: string, text: string) => invoke<void>("harness:type", id, text),
  key: (id: string, keyCode: string, modifiers?: string[]) => invoke<void>("harness:key", id, keyCode, modifiers),
  wheel: (id: string, deltaX: number, deltaY: number, x: number, y: number) =>
    invoke<void>("harness:wheel", id, deltaX, deltaY, x, y),
  clipboard: () => invoke<string>("harness:clipboard"),
  history: (sessionID: string, tabID: string | undefined, action: string) =>
    invoke<{ tabID: string; canGoBack: boolean; canGoForward: boolean; url: string }>(
      "harness:history",
      sessionID,
      tabID,
      action,
    ),
  navigate: (id: string, url: string) => invoke<void>("harness:navigate", id, url),
  views: () => invoke<string[]>("harness:views"),
  // A page made by the production browser page, for its own zoom and automatic fit.
  zoomPage: (width: number, url?: string) => invoke<string>("harness:zoom-page", width, url),
  zoomAt: (id: string, width: number) => invoke<void>("harness:zoom-at", id, width),
  zoomOf: (id: string) => invoke<{ zoom: number; url: string; auto: boolean } | undefined>("harness:zoom-of", id),
  zoomDo: (id: string, action: string) => invoke<{ zoom: number; auto: boolean }>("harness:zoom-do", id, action),
  zoomChoices: () => invoke<Record<string, number>>("harness:zoom-choices"),
  popupOpen: (url: string) => invoke<string>("harness:popup-open", url),
  popupInfo: () =>
    invoke<
      Array<{
        id: number
        title: string
        visible: boolean
        url: string
        toolbar: {
          title: string
          address: string
          error: boolean
          loading: boolean
          canGoBack: boolean
          canGoForward: boolean
        }
      }>
    >("harness:popup-info"),
  popupAct: (action: string) => invoke<void>("harness:popup-act", action),
  popupNavigate: (url: string) => invoke<void>("harness:popup-navigate", url),
  popupShot: () => invoke<string | undefined>("harness:popup-shot"),
  popupPageShot: () => invoke<string | undefined>("harness:popup-page-shot"),
  popupCloseAll: () => invoke<void>("harness:popup-close-all"),
})
