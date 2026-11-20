import type {
  FileDiffInfo,
  SessionInfo,
  SessionStatus,
  ShellOutputInput,
  ShellOutputOutput,
} from "@openbots/client/promise"
import { createSimpleContext } from "@openbots/ui/context"
import { PreloadMultiFileDiffResult } from "@pierre/diffs/ssr"
import type { ResponseChanges } from "../timeline/response-changes-model"

export type SessionSummary = Pick<SessionInfo, "id" | "parentID" | "title" | "time">

type ProviderCatalog = {
  all: Map<string, { models: Record<string, { name: string }> }>
  default: {
    [key: string]: string
  }
  connected: Array<string>
}

type Data = {
  agent?: {
    name: string
    color?: string
  }[]
  provider?: ProviderCatalog
  session: SessionSummary[]
  session_status: {
    [sessionID: string]: SessionStatus
  }
  session_diff: {
    [sessionID: string]: FileDiffInfo[]
  }
  session_diff_preload?: {
    [sessionID: string]: PreloadMultiFileDiffResult<unknown, undefined>[]
  }
}

/** Names a finished turn by its Session and the user message that opened it. */
export type TurnDiffInput = { sessionID: string; from: string }

/** A line range the host can reveal in its file preview, 1-based and inclusive. */
export type FileActivityRange = { start: number; end?: number }

/** What a turn's file activity asks the host to show; all of these open existing side panels. */
export type FileActivityActions = {
  /** Opens the changed file's diff in the review panel. */
  openDiff: (file: string) => void
  /** Opens the analyzed file's preview, revealing the first inspected range. */
  openFile: (file: string, range?: FileActivityRange) => void
  /** Opens the response-scoped changes panel with the changes recorded for one response. */
  openChanges?: (input: { turnID: string; changes: ResponseChanges }) => void
}

/** The host's cache of the files each finished turn changed. */
export type TurnDiffSource = {
  /** The turn's diffs, or undefined until they load. */
  get: (input: TurnDiffInput) => readonly FileDiffInfo[] | undefined
  /** Starts loading the turn's diffs unless they are cached or already loading. */
  load: (input: TurnDiffInput) => void
}

/** Who may drive a session's browser. */
export type BrowserOwnership = "AI_CONTROL" | "USER_CONTROL" | "STOPPED"

/** What the card's own controls can ask a page to do; the agent has the same actions as tools. */
export type BrowserHistoryAction = "back" | "forward" | "reload"

/** What a user's zoom control asks for: a step, 100%, or the automatic fit. */
export type BrowserZoomAction = "in" | "out" | "reset" | "auto"

/** Where a native page goes over the card's viewport, in window pixels. */
export type BrowserEmbedLayout = {
  visible: boolean
  bounds?: { x: number; y: number; width: number; height: number }
  clip?: { x: number; y: number; width: number; height: number }
  viewport?: { width: number; height: number }
  background?: readonly [number, number, number, number]
  radius?: number
  border?: { color: readonly [number, number, number, number]; width: number }
}

/** A tab's page in the host, as the pane authorizes it for one chat. */
export type BrowserPage = {
  /** The tab the pane resolved, which is the page's tab even when the caller named none. */
  tabID: string
  /** Its host embed; absent until the pane creates the page. */
  embed?: string
}

/** The host's channel to the browser ownership the backend enforces. */
export type BrowserControl = {
  /**
   * The page of a tab this session owns, creating it when the tab is a restored one the pane has not
   * shown yet, so a card in a reopened conversation presents the page that conversation names.
   *
   * @param sessionID - The session whose tab it is.
   * @param tabID - A tab ID from that session's browser tools.
   */
  embedFor(sessionID: string, tabID?: string): Promise<BrowserPage>
  /**
   * Shows one of the session's pages to the user in the right-side browser panel.
   *
   * The panel is the only place the live page is presented, and only the user opens it: the agent's
   * tools never do. Closing the panel hides it without touching the page's session.
   *
   * @param sessionID - The session whose page to show.
   * @param tabID - A tab ID from that session's browser tools; omitted means the pane's focused page.
   */
  open(sessionID: string, tabID?: string): Promise<void>
  /** Presents the page over the card's viewport, taking the box from the extension pane. */
  present(embedID: string, layout: BrowserEmbedLayout): void
  /** Gives the box back to the extension pane, or hides the page when the pane shows none. */
  release(embedID: string): void
  /** A JPEG still of the page, undefined while it cannot be captured. */
  capture(embedID: string): Promise<Uint8Array | undefined>
  /**
   * Moves one of the session's pages through its history, or reloads it, on the user's behalf.
   *
   * @param sessionID - The session whose tab it is.
   * @param tabID - A tab ID from that session's browser tools; omitted means the focused page.
   * @param action - Which way to move, or to reload the current document.
   * @returns The tab that moved, and where its history now stands.
   */
  history(
    sessionID: string,
    tabID: string | undefined,
    action: BrowserHistoryAction,
  ): Promise<{ tabID: string; canGoBack: boolean; canGoForward: boolean }>
  /**
   * Zooms one of the session's pages, or hands it back to the automatic fit.
   *
   * @param sessionID - The session whose tab it is.
   * @param tabID - A tab ID from that session's browser tools; omitted means the focused page.
   * @param action - Which way to zoom, 100%, or the automatic fit.
   * @returns The factor the page now uses, and whether the automatic fit owns it.
   */
  zoom(
    sessionID: string,
    tabID: string | undefined,
    action: BrowserZoomAction,
  ): Promise<{ tabID: string; zoom: number; auto: boolean }>
  /**
   * Hands one page of a session's browser, or the session's browser, to the user or back to the AI.
   *
   * @param sessionID - The session whose browser changes hands.
   * @param state - Who should own it now.
   * @param tabID - The page being handed over; omitted means the session's own record.
   * @returns The owner the backend enforces after the call.
   */
  transition(sessionID: string, state: BrowserOwnership, tabID?: string): Promise<BrowserOwnership>
}

export type NavigateToSessionFn = (sessionID: string) => void

export type SessionHrefFn = (sessionID: string) => string

export const { use: useData, provider: DataProvider } = createSimpleContext({
  name: "Data",
  init: (props: {
    data: Data
    directory: string
    sessionID?: string
    shellRunning?: (id: string) => boolean
    shellOutput?: (input: ShellOutputInput) => Promise<ShellOutputOutput>
    turnDiff?: TurnDiffSource
    /** The side panels that show a turn's changed and analyzed files. */
    fileActivity?: FileActivityActions
    /** Absent on web, where no desktop browser exists to hand over. */
    browser?: BrowserControl
    onNavigateToSession?: NavigateToSessionFn
    onSessionHref?: SessionHrefFn
  }) => {
    return {
      get store() {
        return props.data
      },
      get directory() {
        return props.directory
      },
      get sessionID() {
        return props.sessionID
      },
      navigateToSession: props.onNavigateToSession,
      sessionHref: props.onSessionHref,
      shellRunning: props.shellRunning,
      shellOutput: props.shellOutput,
      turnDiff: props.turnDiff,
      fileActivity: props.fileActivity,
      browser: props.browser,
    }
  },
})
