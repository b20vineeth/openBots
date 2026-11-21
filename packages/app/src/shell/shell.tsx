import { useIsRouting } from "@solidjs/router"
import { Show, Suspense, type ParentProps } from "solid-js"
import { createStore } from "solid-js/store"
import { createMediaQuery } from "@solid-primitives/media"
import { ResizeHandle } from "@openbots/ui/resize-handle"
import { Titlebar } from "@/shell/titlebar/titlebar"
import { usePlatform } from "@/runtime/platform/platform"
import { ToastRegion } from "@/shell/notifications/toast"
import { StartupCredentialNotice } from "@/shell/routes/credential-notice"
import { StartupMigrationGate } from "@/shell/migration/startup"
import { UploadToastHost } from "@/composer/attachments/uploads"
import { TitlebarRightProvider } from "@/shell/titlebar/right-slot"
import { useSettingsSurface } from "@/settings/surface"
import { useSettings } from "@/settings/model"
import { ExtensionServerCover } from "@/runtime/extension/server-shell"
import { ExtensionSlot } from "@/runtime/extension/render"
import { ContextualSidebar } from "@/project-first/section-nav"
import { AppNavigationProvider, AppNavigationRail } from "@/project-first/nav-state"
import { SidebarCollapseProvider } from "@/project-first/collapse-context"
import { useTaskCenterCommand } from "@/task-center/command"
import { DelayedPageLoader, GlobalPageLoader } from "@/shell/loading/page-loader"
import { createDelayedLoading } from "@/shell/loading/page-loading"

export default function Layout(props: ParentProps) {
  useTaskCenterCommand()
  const platform = usePlatform()
  const settings = useSettingsSurface()
  const preferences = useSettings()
  const mobile = createMediaQuery("(max-width: 767px)")

  const [state, setState] = createStore<{ tabsWidth: number; tabsMount: HTMLElement | undefined }>({
    tabsWidth: 260,
    tabsMount: undefined,
  })

  const delayedRouting = createDelayedLoading(useIsRouting())

  const verticalTabs = () => false
  const bottomTitlebar = () => mobile() && preferences.general.mobileTitlebarPosition() === "bottom"

  return (
    <SidebarCollapseProvider>
      <TitlebarRightProvider>
        <AppNavigationProvider>
        <div
          class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
        style={{
          // Mobile panels only need clearance for their outer border.
          "--shell-inline-inset": mobile() ? "1px" : "8px",
          // A bottom mobile titlebar leaves main's top edge to the safe area. Native Windows chrome supplies the gap;
          // retain outer-outline clearance.
          "--shell-top-inset": bottomTitlebar()
            ? "0px"
            : platform.platform === "desktop" && platform.os === "windows"
              ? "1px"
              : "8px",
          "--shell-bottom-inset": bottomTitlebar()
            ? "8px"
            : "max(0px, calc(8px - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))))",
        }}
      >
        {/* The titlebar spans the window; the rail, the contextual sidebar and the workspace sit below it. */}
        <Titlebar verticalTabs={verticalTabs() ? { mount: state.tabsMount } : undefined} />
        <div class="flex flex-1 min-h-0 min-w-0 flex-row">
          <Show when={!mobile()}>
            <AppNavigationRail />
          </Show>
          <Show when={!mobile() && !settings.active()}>
            <ContextualSidebar />
          </Show>
          <Show when={verticalTabs()}>
            <aside
              ref={(element) => setState("tabsMount", element)}
              data-slot="vertical-tabs-sidebar"
              class="relative flex h-full min-h-0 shrink-0 flex-col bg-v2-background-bg-deep pe-0.5 ps-2.5 pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]"
              style={{
                width: `${state.tabsWidth}px`,
                "padding-bottom": "max(10px, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
              }}
            >
              <ResizeHandle
                class="-end-2"
                direction="horizontal"
                size={state.tabsWidth}
                min={140}
                max={520}
                onResize={(width) => setState("tabsWidth", width)}
              />
            </aside>
          </Show>
          <div class="flex flex-1 min-h-0 min-w-0 flex-col">
          {/* Size containment collapses percentage-height descendants in WebKit. */}
          <main
            class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content"
            style={{
              "padding-top": bottomTitlebar() ? "env(safe-area-inset-top, 0px)" : "0px",
              "padding-bottom":
                bottomTitlebar() || settings.active()
                  ? "0px"
                  : "var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))",
              "--settings-bottom-inset": bottomTitlebar()
                ? "40px"
                : "var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))",
            }}
          >
            <ExtensionServerCover>
              {/*
                Route content only: the sidebar, titlebar and tabs stay mounted while a page loads.
                A transition keeps the previous page on screen, so the indicator waits for the same
                threshold before replacing it; the Suspense fallback covers an initial load that has
                no previous page to hold.
              */}
              <Show when={!delayedRouting()} fallback={<GlobalPageLoader />}>
                <Suspense fallback={<DelayedPageLoader />}>{props.children}</Suspense>
              </Show>
            </ExtensionServerCover>
          </main>
          </div>
        </div>
        <ExtensionSlot at="window.bottom" input={{}} />
        <StartupCredentialNotice />
        {/* Offers the workspace restore before the empty workspace can be mistaken for the user's data. */}
        <StartupMigrationGate />
        <ToastRegion />
        <UploadToastHost />
      </div>
        </AppNavigationProvider>
    </TitlebarRightProvider>
    </SidebarCollapseProvider>
  )
}
