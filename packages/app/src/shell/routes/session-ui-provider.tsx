import {
  DataProvider,
  type BrowserControl,
  type BrowserOwnership,
} from "@openbots/session-ui/context"
import { MarkdownProvider, type ReadMarkdownImage } from "@openbots/session-ui/context/markdown"
import { useNavigate, useParams } from "@solidjs/router"
import { createMemo, type ParentProps } from "solid-js"
import { useProviders } from "@/providers/catalog/providers"
import { LocalProvider } from "@/providers/models/selection"
import type { ServerConnection } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import { useData } from "@/runtime/server/current"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useTabs, type Tab } from "@/shell/tabs/tabs"
import { panelKey } from "@/runtime/extension/panel-keys"
import { useExtensionHost } from "@/runtime/extension/host"
import { useSessionLayout } from "@/session/session-layout"
import { responseChanges } from "@/session/response-changes"
import { readLocalImage } from "@/runtime/server/image"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { createTurnDiffCache } from "@/session/timeline/turn-diffs"

export function SessionUIProvider(
  props: ParentProps<{
    directory: string
    server: ServerConnection.Key
  }>,
) {
  const navigate = useNavigate()
  const params = useParams()
  const data = useData()
  const serverSDK = useServerSDK()
  const tabs = useTabs()
  const language = useLanguage()
  const directory = () => props.directory
  const extensions = usePlatform().extensions
  const extensionHost = useExtensionHost()
  const sessionLayout = useSessionLayout()

  // The browser pane owns this session's Chromium and knows which desktop shows it, so a handoff
  // goes through it rather than straight to the server.
  const browser: BrowserControl | undefined = extensions
    ? {
        async transition(sessionID, state, tabID) {
          const reply = await extensions.call({
            ipc: "browser.pane",
            method: "ownership",
            // Omitted tab means the session's own record, as for an embed lookup.
            input: tabID ? { session: sessionID, state, tabID } : { session: sessionID, state },
          })
          // SAFETY: the pane's `ownership` method answers with the control state it just enforced.
          return (reply as { ownership: BrowserOwnership }).ownership
        },
        async embedFor(sessionID, tabID) {
          const reply = await extensions.call({
            ipc: "browser.pane",
            method: "embed",
            // An omitted tab means the pane's focused tab, which is where an opened page lands. A card
            // presents a tab its conversation names, so a restored tab gets its page here.
            input: tabID ? { session: sessionID, tabID, load: true } : { session: sessionID, load: true },
          })
          // SAFETY: the pane resolves the tab against that session's own inventory before answering.
          const page = reply as { tabID: string; embed: string | null }

          return { tabID: page.tabID, embed: page.embed ?? undefined }
        },
        // Shows the page the pane already owns in the side panel; the panel is the only presentation.
        async open(sessionID, tabID) {
          const reply = await extensions.call({
            ipc: "browser.pane",
            method: "embed",
            // An omitted tab means the pane's focused tab. The page is created here so a restored tab
            // has something to show once the panel selects it.
            input: tabID ? { session: sessionID, tabID, load: true } : { session: sessionID, load: true },
          })
          // SAFETY: the pane resolves the tab against that session's own inventory before answering.
          const page = reply as { tabID: string }
          const view = sessionLayout.view()

          if (!view.side.opened()) view.side.toggle()
          void sessionLayout.tabs().open(panelKey("browser", page.tabID))
        },
        // The legacy chat card hands the page's box back to the extension pane.
        present: (embedID, layout) => extensions.embed(embedID, { ...layout, presenter: "chat" }),
        release: (embedID) => extensions.release(embedID),
        capture: (embedID) => extensions.capture(embedID),
        async history(sessionID, tabID, action) {
          const reply = await extensions.call({
            ipc: "browser.pane",
            method: "history",
            // An omitted tab means the pane's focused page, as for an embed lookup.
            input: tabID ? { session: sessionID, tabID, action } : { session: sessionID, action },
          })
          // SAFETY: the pane resolves the page against that session's own inventory before moving it.
          return reply as { tabID: string; canGoBack: boolean; canGoForward: boolean }
        },
        async zoom(sessionID, tabID, action) {
          const reply = await extensions.call({
            ipc: "browser.pane",
            method: "zoomTab",
            input: tabID ? { session: sessionID, tabID, action } : { session: sessionID, action },
          })
          // SAFETY: the pane resolves the page against that session's own inventory before zooming it.
          return reply as { tabID: string; zoom: number; auto: boolean }
        },
      }
    : undefined

  const readImage = createMemo<ReadMarkdownImage>(() => {
    const dir = directory()

    return (path, signal) => readLocalImage(serverSDK.api, dir, path, signal)
  })

  const href = (sessionID: string) => sessionHref(props.server, sessionID)

  const navigateToSession = async (sessionID: string) => {
    const tab = tabs.store.find(
      (item) =>
        item.type === "session" &&
        item.server === props.server &&
        (item.sessionId === params.id || item.routeSessionId === params.id),
    )

    if (tab?.type === "session") tabs.rememberSessionRoute(tab, sessionID, params.id)
    await data.session.sync(sessionID).catch(() => undefined)
    navigate(href(sessionID))
  }

  const openReferencedSession = async (sessionID: string) => {
    // The transcript may mention a session from another server (or one that was deleted).
    // Resolve it on this server before touching tabs or the current route.
    const session = await serverSDK.api.session.get({ sessionID }).catch(() => undefined)

    if (!session || session.time.archived) {
      showToast({ title: language.t("session.error.notFound") })

      return
    }

    data.session.remember(session)
    tabs.select(tabs.addSessionTab({ server: props.server, sessionId: session.id }))
  }

  const providers = useProviders(directory)

  // Turn diffs live in the tab's in-memory state, so they outlast timeline remounts and go when the tab closes.
  const turnDiffs = () => {
    const id = params.id

    if (!id) return

    const tab =
      tabs.store.find(
        (item) =>
          item.type === "session" &&
          item.server === props.server &&
          (item.sessionId === id || item.routeSessionId === id),
      ) ?? ({ type: "session", server: props.server, sessionId: id } satisfies Tab)

    return tabs.state(tab, "turnDiffs", createTurnDiffCache)
  }

  const sessionUIData = createMemo(() => ({
    provider: providers.ready()
      ? { all: providers.all(), default: providers.default(), connected: providers.connected().map((item) => item.id) }
      : undefined,
    session: data.session.list(),
    session_status: Object.fromEntries(
      data.session
        .list()
        .map((session) => [
          session.id,
          data.session.status(session.id) === "running" ? ({ type: "busy" } as const) : ({ type: "idle" } as const),
        ]),
    ),
    session_diff: {},
  }))

  return (
    <DataProvider
      data={sessionUIData()}
      directory={directory()}
      sessionID={params.id}
      shellRunning={(id) => !!data.shell.get(id)}
      shellOutput={(input) => serverSDK.api.shell.output(input)}
      turnDiff={{
        get: (input) => turnDiffs()?.get(input),
        load: (input) => turnDiffs()?.load(input, () => serverSDK.api.session.diff(input)),
      }}
      fileActivity={{
        // The same link handlers a file link in the transcript uses: review opens the diff, the file panel the preview.
        openDiff: (file) => void extensionHost.links.open({ href: file, origin: "review" }),
        openFile: (file) => void extensionHost.links.open({ href: file, origin: "file", exact: true }),
        // The response-scoped panel is app state, not an extension panel: it holds a snapshot of one response.
        openChanges: (input) => {
          const id = params.id

          if (id) responseChanges.open({ sessionID: id, ...input })
        },
      }}
      browser={browser}
      onNavigateToSession={navigateToSession}
      onSessionHref={href}
    >
      <MarkdownProvider readImage={readImage()} openSession={openReferencedSession}>
        <LocalProvider>{props.children}</LocalProvider>
      </MarkdownProvider>
    </DataProvider>
  )
}
