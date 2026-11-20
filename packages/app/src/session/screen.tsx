import {
  ErrorBoundary,
  Show,
  Match,
  Switch,
  createMemo,
  createEffect,
  createSignal,
  on,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js"
import { createStore } from "solid-js/store"
import { ResizeHandle } from "@openbots/ui/resize-handle"
import { Slot, type BackgroundTask, type MountedSession, type SessionScreen } from "@openbots/gui-extensions/sdk"
import { MessageTimeline } from "@/session/timeline/message-timeline"
import { ComposerDropzone } from "@/composer/dropzone"
import { useSettings } from "@/settings/model"
import type { SessionModel } from "@/session/model"
import { SESSION_PANEL_WIDTH_MIN } from "@/session/session-panel-width"
import { SessionPanelFrame } from "@/session/session-frame"
import { useExtensionHost } from "@/runtime/extension/host"
import { ExtensionLinks } from "@/runtime/extension/render"
import { createPanelSidebar, createRegion, DockRegion, MobilePanel } from "@/runtime/extension/panels"
import { createMobileViews, MobileViewTabs } from "@/runtime/extension/mobile"
import { useExtensionAttachment } from "@/runtime/extension/host-apis"
import { createMountedSession } from "@/runtime/extension/mounted-session"
import { useUsageExceededDialogs } from "./usage-exceeded-dialogs"
import { SessionErrorFallback } from "./route-error"
import { createSessionScreenLayout } from "./screen-layout"
import { SideRegion } from "@/runtime/extension/side-region"
import { createSessionTimelineInteraction } from "./timeline/interaction"
import { createTimelineSearchController } from "./timeline/search-controller"
import { TimelineSearchBar } from "./timeline/search-bar"
import { ApprovalPendingProvider, ToolCardProvider } from "@openbots/session-ui/context"
import { InlinePermissionCard } from "./requests/inline-permission-card"
import { ActiveSessionComposerRegion, createActiveSessionRegion } from "./composer/region"
import { SessionIdentityHeader } from "./session-identity-header"
import { SessionReviewToggle } from "./header/session-header-actions"
import { SessionRunningMenu } from "./header/session-running-menu"
import { createAnimatedPresence } from "@/runtime/animated-presence"
import { createTimelineCache } from "./timeline/cache"
import { ResponseChangesPanel } from "@openbots/session-ui/response-changes"
import { responseChanges } from "./response-changes"

export function SessionScreenView(props: { session: SessionModel }) {
  // The timeline cache captures its owner when created, so link handling must be provided above it.
  const mounted = createMountedSession(props.session)

  return (
    <ExtensionLinks session={mounted.view()}>
      <SessionScreenContent
        session={props.session}
        screen={mounted.screen}
        view={mounted.view}
        bindBackground={mounted.bindBackground}
      />
    </ExtensionLinks>
  )
}

function SessionScreenContent(props: {
  session: SessionModel
  /** One object per routed session; renders receive each through a reactive prop instead of remounting. */
  view: Accessor<MountedSession>
  screen: SessionScreen
  bindBackground: (tasks: () => readonly BackgroundTask[]) => void
}) {
  const session = props.session
  const host = useExtensionHost()
  const attachment = useExtensionAttachment()
  const settings = useSettings()
  const isDesktop = session.isDesktop
  const bottomMobileTabs = () => settings.general.mobileTitlebarPosition() === "bottom"
  const sidebar = createPanelSidebar()

  const region = createRegion({
    region: "side",
    view: props.view,
    screen: props.screen,
    tabs: session.layout.tabs,
  })

  onCleanup(attachment.region(region))
  const mobile = createMobileViews()

  const screen = createSessionScreenLayout(session, {
    wide: region.wide,
    sidebar: () => host.items(Slot).some((item) => item.value.at === "session.panel.sidebar"),
  })

  const timeline = createSessionTimelineInteraction(session)

  const timelineSearch = createTimelineSearchController({
    sessionID: session.identity.sessionID,
    scrollRef: timeline.scroller,
    revealMessage: timeline.actions.revealMessage,
    pauseAutoScroll: timeline.view.unpin,
  })

  const messagesReady = timeline.ready

  const [store, setStore] = createStore({
    bottomDockCached: false,
    sideWidthMotion: false,
    timelineScrollbarHidden: false,
    sideHeightMotion: false,
    sideRegionPresent: false,
    sideTabsPresent: false,
    sideDockPresent: false,
    mobileDockCached: false,
  })

  const [elements, setElements] = createStore<{
    side?: HTMLDivElement
    bottomDock?: HTMLDivElement
  }>({})

  const sideVisible = createMemo(() => isDesktop() && screen.side.layout().visible)
  const sideDockVisible = createMemo(() => isDesktop() && screen.dock.side() && screen.dock.open())
  const bottomDockVisible = createMemo(() => isDesktop() && screen.dock.open() && screen.dock.bottom())

  const sidePresence = createAnimatedPresence(
    () => sideVisible() || undefined,
    () => elements.side ?? null,
    session.layout.tabKey,
  )

  const bottomDockPresence = createAnimatedPresence(
    () => bottomDockVisible() || undefined,
    () => elements.bottomDock ?? null,
    session.layout.tabKey,
  )

  const sideMotion = createMemo<{
    key?: string
    region: boolean
    dock: boolean
    animateRegion: boolean
    animateDock: boolean
  }>((previous) => {
    const key = session.layout.tabKey()
    const region = screen.side.region.open()
    const dock = sideDockVisible()
    const sameTab = previous?.key === key

    return {
      key,
      region,
      dock,
      animateRegion: !!previous && sameTab && previous.region !== region,
      animateDock: !!previous && sameTab && previous.dock !== dock,
    }
  })

  const regionAnimating = () =>
    sidePresence.animate() || sideMotion().animateRegion || sideMotion().animateDock || bottomDockPresence.animate()

  const trackSideWidthMotion = (event: TransitionEvent) => {
    if (event.currentTarget !== event.target || event.propertyName !== "width") return
    setStore("sideWidthMotion", event.type === "transitionrun")
  }

  const hideTimelineScrollbar = () => setStore("timelineScrollbarHidden", true)

  const revealTimelineScrollbar = (event: Event) => {
    if (!store.timelineScrollbarHidden || store.sideWidthMotion) return

    if (!(event.target instanceof Element) || !event.target.closest('[data-slot="session-timeline-scroll"]')) return
    setStore("timelineScrollbarHidden", false)
  }

  createEffect(() => {
    if (sideDockVisible()) setStore("sideDockPresent", true)

    if (bottomDockVisible()) setStore("bottomDockCached", true)

    if (!sideVisible()) setStore("sideHeightMotion", false)

    // A side panel restored without its entrance animation never fires the animationend that enables height motion.
    if (sideVisible() && !sidePresence.animate()) setStore("sideHeightMotion", true)
  })
  createEffect(() => {
    if (!isDesktop() || screen.dock.bottom()) setStore("sideDockPresent", false)

    if (isDesktop() && screen.dock.side()) setStore("bottomDockCached", false)
  })
  createEffect(() => {
    if (screen.side.region.open()) setStore("sideRegionPresent", true)

    if (screen.side.tabs.open()) setStore("sideTabsPresent", true)
  })

  // The dock's narrow-screen view follows the dock's open state; other views are a selection.
  const dockView = createMemo(() => mobile.entries().find((entry) => entry.provider.region === "dock"))

  const mobileView = createMemo(() =>
    screen.dock.open() ? (dockView()?.key ?? "session") : attachment.mobile.current(),
  )

  const mobileEntry = createMemo(() => {
    const key = mobileView()

    return key === "session" ? undefined : mobile.find(key)
  })

  const conversationVisible = createMemo(() => isDesktop() || mobileView() === "session")
  createEffect(() => {
    if (!isDesktop() && screen.dock.open()) setStore("mobileDockCached", true)
  })

  const selectMobile = (key: string) => {
    if (key === dockView()?.key) {
      session.layout.view().dock.open()

      return
    }

    attachment.mobile.select(key)
    session.layout.view().dock.close()
  }

  const composer = createActiveSessionRegion({
    session,
    screen,
    timeline,
    region,
    visible: conversationVisible,
  })

  props.bindBackground(composer.requests.background.tasks)
  useUsageExceededDialogs()

  const sessionErrorFallback = (cause: unknown, reset: () => void) => {
    createEffect(on(session.identity.sessionKey, reset, { defer: true }))

    return <SessionErrorFallback error={cause} sessionID={session.identity.params.id} />
  }

  const timelineView = createTimelineCache(
    session,
    (source, active) => {
      // A cached timeline keeps its own session's latest object while another session is routed.
      const own = createMemo<MountedSession>((previous) => {
        const view = props.view()

        return view.id === source.identity.sessionID() ? view : previous
      }, untrack(props.view))

      // The provider sits here because the timeline runs in its own root, under this owner: a
      // provider in the returned panel would not be an ancestor of the tool cards it serves.
      return (
        <ApprovalPendingProvider value={composer.requests.inlinePending}>
          <ToolCardProvider
            value={(card) =>
              active() ? (
                <InlinePermissionCard card={card} session={session} requests={composer.requests} />
              ) : undefined
            }
          >
            <MessageTimeline
          active={active()}
          hideHeader={!isDesktop()}
          session={source}
          view={own()}
          screen={props.screen}
          background={composer.requests.background}
          actions={composer.actions.timeline}
          scroll={timeline.scroll}
          onResumeScroll={timeline.actions.resume}
          setScrollRef={timeline.view.setScrollRef}
          onScheduleScrollState={timeline.view.scheduleScrollState}
          onPin={timeline.view.pin}
          onUnpin={timeline.view.unpin}
          onUserScroll={timeline.view.markUserScroll}
          onHistoryScroll={timeline.view.onHistoryScroll}
          onSelectionInteraction={timeline.view.selectionInteraction}
          pinned={timeline.view.pinned()}
          centered={screen.centered()}
          reserveReviewToggle={!sideVisible()}
          setContentRef={timeline.view.setContentRef}
          anchor={timeline.view.anchor}
          setRevealMessage={timeline.view.setRevealMessage}
          reveal={timeline.view.reveal}
          setScrollToEnd={timeline.view.setScrollToEnd}
          search={
            <Show when={active()}>
              <TimelineSearchBar controller={timelineSearch} />
            </Show>
          }
            />
          </ToolCardProvider>
        </ApprovalPendingProvider>
      )
    },
    () => conversationVisible() && messagesReady(),
  )

  const mobileTabs = () => (
    <Show when={session.identity.sessionKey()} keyed>
      {(_key) => (
        <MobileViewTabs
          bottom={bottomMobileTabs()}
          screen={props.screen}
          views={mobile}
          region={region}
          current={mobileView()}
          session={props.view()}
          sidebar={sidebar}
          onSelect={selectMobile}
        />
      )}
    </Show>
  )

  // The changes panel is docked beside the transcript on wide panes; narrower ones show it over the
  // chat with a scrim, so the timeline keeps a usable width instead of being squeezed.
  const changes = createMemo(() => {
    const open = responseChanges.state()

    if (!open || !session.identity.params.id || open.sessionID !== session.identity.params.id) return

    return open
  })
  const [dockWidth, setDockWidth] = createSignal(420)
  const [layoutWidth, setLayoutWidth] = createSignal(0)
  const overlayChanges = () => layoutWidth() > 0 && layoutWidth() < 880
  const dockedWidth = () => Math.max(320, Math.min(dockWidth(), Math.max(320, layoutWidth() - 420)))

  const changesPanel = () => (
    <Show when={changes()}>
      {(open) => (
        <ResponseChangesPanel
          changes={open().changes}
          onClose={() => responseChanges.close()}
          onOpenFile={(path) => void host.links.open({ href: path, origin: "file", exact: true })}
        />
      )}
    </Show>
  )

  const sessionPanelContent = () => (
    <div
      ref={(element) => {
        const observer = new ResizeObserver(() => setLayoutWidth(element.clientWidth))
        observer.observe(element)
        setLayoutWidth(element.clientWidth)
        onCleanup(() => observer.disconnect())
      }}
      data-slot="session-response-changes-layout"
      class="relative flex-1 min-h-0 flex"
    >
      <div class="relative flex-1 min-w-0 flex flex-col min-h-0">
      <ComposerDropzone
        active={composer.drop.active()}
        input={composer.drop.input()}
        identity={session.layout.tabKey}
      />
      <Show when={!isDesktop() && !!session.identity.params.id && !bottomMobileTabs()}>{mobileTabs()}</Show>
      {/* Surface query errors without suspending session metadata while messages load. */}
      <Show when={timeline.resource.error}>
        {(error) => {
          throw error()
        }}
      </Show>
      <div class="relative flex-1 min-h-0 overflow-hidden">
        <Show when={!isDesktop() && store.mobileDockCached}>
          <div class="absolute inset-0" classList={{ invisible: mobileView() !== dockView()?.key }}>
            <DockRegion
              view={props.view()}
              screen={props.screen}
              sidebar={sidebar}
              fill
              embedded
              present
              contentHeight="100%"
            />
          </div>
        </Show>
        <Switch>
          <Match when={!isDesktop() && mobileEntry()?.provider.region === "dock"}>
            <></>
          </Match>
          <Match when={!isDesktop() && session.identity.params.id ? mobileEntry() : undefined}>
            {(entry) => (
              <MobilePanel
                screen={props.screen}
                entry={entry()}
                view={props.view()}
                sidebar={sidebar}
                visible
                open={() => region.openFor(entry().extension)}
              />
            )}
          </Match>
          <Match when={session.identity.params.id}>
            <Show when={isDesktop() && !messagesReady()}>
              <SessionIdentityHeader sessionID={session.identity.params.id ?? ""} session={session.data.info()}>
                <SessionRunningMenu
                  sessionID={session.identity.params.id}
                  owner={composer.requests.background.running.sessionID()}
                  blocking={composer.requests.background.running.blocking()}
                  tasks={composer.requests.background.running.tasks()}
                  title={session.data.parentID() ? session.data.info()?.title : undefined}
                />
              </SessionIdentityHeader>
            </Show>
            <Show when={messagesReady() && session.identity.params.id}>{timelineView()}</Show>
          </Match>
        </Switch>
      </div>

      <Show when={composer.active()} keyed>
        {(model) => (
          <ActiveSessionComposerRegion session={session} model={model} suggestionBoundary={timeline.scroller} />
        )}
      </Show>
      <Show when={!isDesktop() && !!session.identity.params.id && bottomMobileTabs()}>{mobileTabs()}</Show>
      </div>

      <Show when={changes()}>
        <Show
          when={!overlayChanges()}
          fallback={
            <div data-slot="response-changes-overlay">
              <button
                type="button"
                data-slot="response-changes-scrim"
                aria-label="Close response changes"
                onClick={() => responseChanges.close()}
              />
              <div
                data-slot="response-changes-dock"
                role="dialog"
                aria-modal="true"
                style={{ width: `${Math.max(320, Math.round(layoutWidth() * 0.92))}px` }}
              >
                {changesPanel()}
              </div>
            </div>
          }
        >
          <aside
            data-slot="session-response-changes-dock"
            aria-label="Response changes panel"
            class="relative shrink-0 h-full min-h-0"
            style={{ width: `${dockedWidth()}px` }}
          >
            <div onPointerDown={() => undefined}>
              <ResizeHandle
                direction="horizontal"
                edge="start"
                size={dockedWidth()}
                min={320}
                max={Math.max(320, layoutWidth() - 420)}
                onResize={(width) => setDockWidth(width)}
              />
            </div>
            {changesPanel()}
          </aside>
        </Show>
      </Show>
    </div>
  )

  return (
    <>
      <div class="flex-1 min-h-0 flex flex-col gap-2 px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
        <div ref={screen.panel.ref} class="relative flex-1 min-h-0 flex flex-col md:flex-row gap-2">
          {/* Keep the control outside panel animations. */}
          <Show when={isDesktop() && messagesReady() && session.identity.params.id}>
            <div
              class="absolute end-3 top-0 z-30 h-12 flex items-center"
              data-slot="session-review-toggle"
              onPointerDown={hideTimelineScrollbar}
              onClick={hideTimelineScrollbar}
            >
              <SessionReviewToggle />
            </div>
          </Show>
          <div
            classList={{
              "@container relative z-10 min-w-0 shrink-0 flex flex-col min-h-0 h-full flex-1 md:flex-none transition-[width]": true,
              "duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)] will-change-[width] motion-reduce:transition-none":
                !screen.size.active() && sidePresence.animate(),
              "transition-none": screen.size.active() || !sidePresence.animate(),
            }}
            data-slot="session-chat-panel"
            data-width-animating={store.sideWidthMotion}
            data-scrollbar-hidden={store.timelineScrollbarHidden || store.sideWidthMotion}
            onPointerMove={revealTimelineScrollbar}
            onPointerDown={revealTimelineScrollbar}
            onWheel={revealTimelineScrollbar}
            onKeyDown={revealTimelineScrollbar}
            onTransitionRun={trackSideWidthMotion}
            onTransitionEnd={trackSideWidthMotion}
            onTransitionCancel={trackSideWidthMotion}
            style={{ width: screen.panel.width() }}
          >
            <Show when={!!session.identity.params.id}>
              <SessionPanelFrame raised>
                <ErrorBoundary fallback={sessionErrorFallback}>{sessionPanelContent()}</ErrorBoundary>
              </SessionPanelFrame>
            </Show>

            <Show when={screen.panel.resizable()}>
              <div onPointerDown={() => screen.size.start()}>
                <ResizeHandle
                  class="-end-1"
                  direction="horizontal"
                  size={screen.panel.resizedWidth()}
                  min={SESSION_PANEL_WIDTH_MIN}
                  max={screen.panel.max()}
                  onResize={(width) => {
                    screen.size.touch()
                    session.layout.view().session.resize(width)
                  }}
                />
              </div>
            </Show>
          </div>

          <Show when={sidePresence.present() || store.sideTabsPresent || store.sideDockPresent}>
            <div
              ref={(element) => setElements("side", element)}
              data-slot="session-side-panel-presence"
              data-opened={sidePresence.animate() ? sidePresence.show() : undefined}
              onAnimationEnd={(event) => {
                if (event.currentTarget !== event.target) return

                if (event.animationName !== "side-region-presence-in" || !sideVisible()) return
                setStore("sideHeightMotion", true)
              }}
              classList={{
                "relative z-0 min-w-0 h-full flex-1 overflow-visible": sidePresence.present(),
                "absolute inset-y-0 end-0 z-0 w-0 invisible pointer-events-none overflow-visible":
                  !sidePresence.present(),
              }}
            >
              <div
                data-slot="session-side-panel-content"
                class="absolute inset-y-0 start-0 size-full"
                style={{ "--session-side-content-width": screen.side.contentWidth() }}
              >
                <div
                  data-slot="session-side-region"
                  classList={{
                    "absolute inset-x-0 top-0 min-h-0 overflow-visible transition-[height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none": true,
                    "will-change-[height]": !screen.size.active() && store.sideHeightMotion && regionAnimating(),
                    "transition-none": screen.size.active() || !store.sideHeightMotion || !regionAnimating(),
                  }}
                  style={{ height: sideVisible() ? screen.side.region.height() : "100%" }}
                >
                  <Show when={store.sideRegionPresent}>
                    {/* A closed region stays mounted at zero height while the side dock is open. Once its close
                        animation is over, hide it, or its frame's shadow draws a flat line over the dock's top edge. */}
                    <div
                      data-slot="session-side-region-presence"
                      data-opened={sideMotion().animateRegion ? sideMotion().region : undefined}
                      class="absolute inset-0"
                      classList={{ invisible: !screen.side.region.open() && !sideMotion().animateRegion }}
                      onAnimationEnd={(event) => {
                        if (event.currentTarget !== event.target) return

                        if (event.animationName !== "side-region-presence-out") return

                        if (screen.side.region.open()) return

                        if (sideDockVisible()) return
                        setStore("sideRegionPresent", false)
                        setStore("sideTabsPresent", false)
                      }}
                    >
                      <SideRegion
                        screen={props.screen}
                        view={props.view()}
                        region={region}
                        sidebar={sidebar}
                        fileTree={screen.files.open()}
                        present={store.sideTabsPresent}
                        size={screen.size}
                        stacked={screen.side.layout().stacked}
                      />
                    </div>
                  </Show>
                </div>
                <div class="absolute start-0 bottom-0 flex flex-col" style={{ width: screen.side.contentWidth() }}>
                  {/* The gap moves with both regions, so together they always fill the column and the review's
                      bottom corners are never covered. */}
                  <div
                    data-slot="session-side-panel-gap"
                    classList={{
                      "relative z-0 shrink-0 overflow-visible bg-v2-background-bg-deep transition-[height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none": true,
                      "transition-none": screen.size.active() || !store.sideHeightMotion || !regionAnimating(),
                    }}
                    style={{ height: screen.side.gap.height() }}
                    onPointerDown={() => screen.size.start()}
                  >
                    <Show when={screen.side.layout().stacked}>
                      <ResizeHandle
                        class="!relative !inset-auto !h-full !w-full !transform-none"
                        direction="vertical"
                        size={session.layout.view().dock.height()}
                        min={100}
                        max={typeof window === "undefined" ? 600 : window.innerHeight * 0.6}
                        collapseThreshold={50}
                        onResize={(height) => {
                          screen.size.touch()
                          session.layout.view().dock.resize(height)
                        }}
                        onCollapse={() => session.layout.view().dock.close()}
                      />
                    </Show>
                  </div>
                  <div
                    data-slot="session-side-terminal-region"
                    classList={{
                      "relative z-10 min-h-0 shrink-0 overflow-visible transition-[height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none": true,
                      "will-change-[height]": !screen.size.active() && store.sideHeightMotion && regionAnimating(),
                      "transition-none": screen.size.active() || !store.sideHeightMotion || !regionAnimating(),
                    }}
                    style={{ height: screen.side.dock.height() }}
                  >
                    <Show when={store.sideDockPresent}>
                      <div
                        data-slot="side-terminal-panel-presence"
                        data-opened={sideMotion().animateDock ? sideMotion().dock : undefined}
                        class="absolute inset-0 rounded-[10px] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
                      >
                        <div data-slot="side-terminal-panel-clip" class="size-full overflow-clip rounded-[10px]">
                          <DockRegion
                            screen={props.screen}
                            view={props.view()}
                            sidebar={sidebar}
                            fill
                            framed={false}
                            present={store.sideDockPresent}
                            animate={sidePresence.animate() || sideMotion().animateDock}
                            contentHeight={screen.side.dock.contentHeight()}
                            reserve={!screen.side.region.open()}
                          />
                        </div>
                      </div>
                    </Show>
                  </div>
                </div>
              </div>
            </div>
          </Show>
        </div>

        <Show when={isDesktop() && (bottomDockPresence.present() || store.bottomDockCached)}>
          <div
            ref={(element) => setElements("bottomDock", element)}
            data-slot="terminal-panel-presence"
            data-opened={bottomDockPresence.animate() ? bottomDockPresence.show() : undefined}
            classList={{
              hidden: !bottomDockPresence.present(),
              "relative min-h-0 shrink-0": isDesktop(),
            }}
          >
            <Show when={isDesktop()}>
              <div class="absolute z-10 -top-1 left-0 right-0 h-2" onPointerDown={() => screen.size.start()}>
                <ResizeHandle
                  class="!relative !inset-auto !h-full !w-full !transform-none"
                  direction="vertical"
                  size={session.layout.view().dock.height()}
                  min={100}
                  max={typeof window === "undefined" ? 600 : window.innerHeight * 0.6}
                  collapseThreshold={50}
                  onResize={(height) => {
                    screen.size.touch()
                    session.layout.view().dock.resize(height)
                  }}
                  onCollapse={() => session.layout.view().dock.close()}
                />
              </div>
            </Show>
            <DockRegion
              screen={props.screen}
              view={props.view()}
              sidebar={sidebar}
              stacked={isDesktop()}
              present={store.bottomDockCached}
              animate={bottomDockPresence.animate()}
            />
          </div>
        </Show>
      </div>
    </>
  )
}
