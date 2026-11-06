/// <reference path="./env.d.ts" />

// Load the complete preload contract before App's optional browser bridge declaration.
import {
  AppBaseProviders,
  AppInterface,
  currentRoute,
  PlatformProvider,
  preloadRoute,
  parseRestoreTarget,
  restoreStartupRoute,
  ServerConnection,
  StartupRestoreNotice,
  type RestoreOutcome,
  useCommand,
  useCurrentRoute,
  useLanguage,
  useExtensionServers,
  useTabs,
  type LayoutRoute,
} from "@openbots/app/desktop"
import { useTheme } from "@openbots/ui/theme/context"
import type { BaseRouterProps } from "@solidjs/router"
import { createEffect, createMemo, createResource, createSignal, lazy, Show, Suspense } from "solid-js"
import { createStore } from "solid-js/store"
import type { ElectronAPI } from "./api-types"
import { DesktopFirstLaunchOnboarding } from "./onboarding"
import { createDesktopPlatform } from "./platform"
import { bindDesktopMenu } from "./platform/menu"
import { createSidecarResolver, initializationData, sidecarHttp } from "./startup/initialization"
import { preloadStoredLocale } from "./startup/locale"
import { canTransition, type StartupPhase } from "./startup/phase"
import { LoadingSplash, type StartupFailure, type StartupStage } from "./startup/splash"
import { getLastActiveWorkspaceUrl } from "./window/route-storage"
import { DesktopMemoryRouter } from "./window/router"

const MigrationStatus = lazy(() => import("./migration-status").then((module) => ({ default: module.MigrationStatus })))

type StartupState = {
  ready: boolean
  visible: boolean
  themeReady: boolean
  onboardingReady: boolean
  drawingReady: boolean
  phase: StartupPhase
  route: LayoutRoute
}

export function DesktopApp(props: { api: ElectronAPI; version: string }) {
  const windowState = { id: props.api.getWindowID(), version: props.version }
  const initialUrl = getLastActiveWorkspaceUrl(windowState.id)
  // A saved value that cannot be parsed never reaches `currentRoute`, which throws on unknown shapes
  // and would take the window down before a loading screen exists to explain it.
  const savedUrl = parseRestoreTarget(initialUrl).type === "invalid" ? "/" : initialUrl
  const url = new URL(savedUrl, "http://localhost")
  const route = currentRoute(url.pathname, url.search)
  const [validating, setValidating] = createSignal(false)

  const [startup, setStartup] = createStore<StartupState>({
    ready: false,
    visible: true,
    themeReady: false,
    onboardingReady: false,
    drawingReady: false,
    phase: "initializing",
    route,
  })

  // The window was created with the answers the shell gate needs; only a fresh install, which has no
  // onboarding decision yet, asks over IPC and waits for the port.
  const bootstrap = props.api.getWindowBootstrap()

  const [firstLaunch] = createResource(() =>
    bootstrap.firstLaunchPending !== undefined
      ? Promise.resolve(bootstrap.firstLaunchPending)
      : props.api.isFirstLaunchOnboardingPending().catch((error) => {
          console.error("[desktop-onboarding] first launch check failed", error)

          return false
        }),
  )

  const platform = createDesktopPlatform(props.api, windowState)
  const [sidecar, { mutate: setSidecar }] = createResource(() => props.api.awaitInitialization())

  const [locale] = createResource(() => preloadStoredLocale(platform))

  const [initialRoute] = createResource(
    () => !firstLaunch.loading && (firstLaunch() && savedUrl === "/" ? "/new-session" : savedUrl),
    preloadRoute,
  )

  // The router is built only after validation resolves, so no navigation can commit ahead of it.
  const routerFor = (validated: string) => (routerProps: BaseRouterProps) => (
    <DesktopMemoryRouter
      {...routerProps}
      windowID={windowState.id}
      initialUrl={firstLaunch() && validated === "/" ? "/new-session" : validated}
    />
  )

  // Only report stages the renderer is actually waiting on. A stage is never invented from a timer.
  const stage = createMemo<StartupStage>(() => {
    if (sidecar.loading || firstLaunch.loading) return "starting"
    if (locale.loading || validating()) return "workspace"
    return "editor"
  })

  const failure = createMemo<StartupFailure | undefined>(() => {
    const error = sidecar.error ?? locale.error ?? initialRoute.error

    if (error === undefined) return undefined

    return { detail: describeStartupFailure(error) }
  })

  const readyToReveal = () =>
    !failure() &&
    startup.ready &&
    (!import.meta.env.openbots_TEST_ONBOARDING || !firstLaunch() || initialUrl !== "/" || startup.drawingReady)

  // One writer per transition: preparation reports initializing/restoring, onboarding reports its own steps, and
  // readiness or a failure settles the machine. An out-of-order callback is ignored instead of regressing a window.
  const setPhase = (phase: StartupPhase) => {
    if (!canTransition(startup.phase, phase)) return
    setStartup("phase", phase)
  }

  createEffect(() => {
    if (failure()) setPhase("recoverable-error")
    else if (startup.ready) setPhase("ready")
  })

  // The native splash hands over as soon as the renderer has mounted and applied its theme. The
  // branded loading screen below covers the remaining initialization instead of a blank window.
  createEffect(() => {
    if (!startup.themeReady) return
    void props.api.themeReady()
  })

  function ReadyApp() {
    const extensions = useExtensionServers()
    const language = useLanguage()

    const servers = createMemo(() => {
      // This memo is created eagerly and stays alive while the startup failure screen is shown. Do
      // not let initializationData throw before the loading overlay can present the recovery UI.
      if (failure()) return []
      const data = initializationData(sidecar)
      const list: ServerConnection.Any[] = []

      if (data) {
        list.push({
          displayName: language.t("desktop.server.local"),
          type: "sidecar",
          variant: "base",
          http: sidecarHttp(data),
          reconnect: createSidecarResolver({ api: props.api, current: sidecar, update: setSidecar }),
        })
      }

      list.push(...extensions.list())

      return list
    })

    // The persisted destination is verified against the servers this window actually has before the
    // router mounts: a session that no longer exists is replaced by the newest conversation the
    // server still lists, and anything else falls back to the workspace home instead of an error
    // screen. The reads are bounded and never create a conversation.
    //
    // This runs once per window. A reconnect or a late server-list update must not re-run validation
    // and navigate a second time, and a stale result must never be applied after the router has
    // mounted: from then on the destination belongs to the user.
    const [restored, setRestored] = createSignal<RestoreOutcome>()
    let started = false

    createEffect(() => {
      const waiting = sidecar.loading || firstLaunch.loading || !extensions.ready()

      if (started || waiting) return
      started = true
      setPhase("restoring")
      setValidating(true)

      void restoreStartupRoute({ url: savedUrl, servers: servers() })
        .catch((): RestoreOutcome => ({ url: "/", source: "home" }))
        .then((outcome) => {
          setRestored(outcome)
          setValidating(false)
        })
    })

    const destination = createMemo(() => restored()?.url ?? savedUrl)
    // A stable router component: `AppInterface` recreates its router when this identity changes, so
    // deriving it per render would remount the router and navigate again.
    const router = createMemo(() => routerFor(destination()))

    const ready = createMemo(
      () =>
        !failure() &&
        !firstLaunch.loading &&
        !sidecar.loading &&
        !locale.loading &&
        extensions.ready() &&
        !validating() &&
        restored() !== undefined,
    )

    return (
      <Show when={ready()}>
        <AppInterface servers={servers()} router={router()}>
          <DesktopStartupReady
            routeReady={!initialRoute.loading && startup.onboardingReady}
            onReady={() => setStartup("ready", true)}
            onRoute={(route) => setStartup("route", route)}
          />
          <DesktopFirstLaunchOnboarding
            api={props.api}
            // Onboarding decides whether a first launch needs its draft from where the window will
            // actually open, not from a saved destination validation may have rejected.
            initialUrl={destination()}
            pending={firstLaunch() ?? false}
            onReady={() => setStartup("onboardingReady", true)}
            onPhase={setPhase}
          />
          <DesktopEffects api={props.api} />
          <StartupRestoreNotice
            outcome={restored()}
            // The saved destination is still stored, so a reload validates it again.
            onRetry={() => window.location.reload()}
          />
          <Suspense fallback={null}>
            <Show when={initializationData(sidecar)} keyed>
              {(server) => <MigrationStatus server={server} />}
            </Show>
          </Suspense>
        </AppInterface>
      </Show>
    )
  }

  return (
    <PlatformProvider value={platform}>
      <AppBaseProviders
        locale={locale.latest}
        onNativeTranslations={(bundle) => void props.api.setNativeTranslations(bundle).catch(() => undefined)}
        onThemeApplied={(mode, scheme) => {
          void props.api.setTitlebar({ mode, scheme })
          setStartup("themeReady", true)
        }}
      >
        <Show when={true}>{(_) => <ReadyApp />}</Show>
        <Show when={!firstLaunch.loading && startup.visible}>
          <div
            data-component="startup-overlay"
            data-phase={startup.phase}
            class="fixed inset-0 z-[100] transition-opacity duration-300 ease-out"
            classList={{ "pointer-events-none opacity-0": readyToReveal() }}
            onTransitionEnd={(event) => {
              if (event.target !== event.currentTarget || !readyToReveal()) return
              setStartup("visible", false)
            }}
          >
            <LoadingSplash
              firstLaunch={!!firstLaunch() && initialUrl === "/"}
              deep={startup.route.type === "draft"}
              platform={platform}
              stage={stage()}
              failure={failure()}
              ready={readyToReveal()}
              preview={import.meta.env.openbots_TEST_ONBOARDING}
              onDrawEnd={() => setStartup("drawingReady", true)}
              onRetry={() => window.location.reload()}
            />
          </div>
        </Show>
      </AppBaseProviders>
    </PlatformProvider>
  )
}

function DesktopStartupReady(props: {
  routeReady: boolean
  onReady: () => void
  onRoute: (route: LayoutRoute) => void
}) {
  const tabs = useTabs()
  const route = useCurrentRoute()
  createEffect(() => props.onRoute(route()))
  createEffect(() => {
    if (!props.routeReady || !tabs.ready() || !tabs.infoReady()) return
    props.onReady()
  })

  return null
}

function DesktopEffects(props: { api: ElectronAPI }) {
  const command = useCommand()
  bindDesktopMenu((id) => command.trigger(id))
  const theme = useTheme()

  createEffect(() => {
    theme.themeId()
    theme.mode()
    const background = getComputedStyle(document.documentElement).getPropertyValue("--background-base").trim()

    if (background) void props.api.setBackgroundColor(background)
  })

  return null
}

// A startup failure reaches the renderer wrapped, and the actionable cause is usually a link or two
// down the chain: an unspawnable CLI path, a missing directory, a refused port. Errors that cross
// IPC arrive as encoded plain objects rather than Error instances, so both shapes are walked. The
// recovery screen shows the whole chain, with credential material stripped because the text is
// displayed, copied and written to logs.
function describeStartupFailure(error: unknown) {
  const chain: string[] = []
  let current: unknown = error

  for (let depth = 0; current !== undefined && chain.length < 6; depth++) {
    const segment = readFailureSegment(current)

    if (segment.text && chain.at(-1) !== segment.text) chain.push(segment.text)
    if (depth > 8) break
    current = segment.cause
  }

  if (!chain.length) chain.push(describeOpaqueFailure(error))

  return redactSecrets(chain.join("\n\n"))
}

function readFailureSegment(value: unknown): { text?: string; cause?: unknown } {
  if (typeof value === "string") return { text: value }

  if (value instanceof Error)
    return {
      text: value.name === "Error" || !value.name ? value.message : `${value.name}: ${value.message}`,
      cause: value.cause,
    }

  if (!value || typeof value !== "object") return {}

  const record = value as Record<string, unknown>
  const message = [record.message, record.error, record.reason].find((item): item is string => typeof item === "string")
  const tag = typeof record._tag === "string" ? record._tag : undefined
  const text = message && tag && tag !== "Error" && !message.startsWith(tag) ? `${tag}: ${message}` : message

  return { text, cause: record.defect ?? record.cause }
}

function describeOpaqueFailure(value: unknown) {
  if (value === null || typeof value !== "object") return String(value)

  const fields = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")
    .map(([key, item]) => `${key}=${String(item)}`)

  return fields.length ? fields.join(" ") : String(value)
}

const CREDENTIAL = /((?:password|passwd|token|secret|api[_-]?key|authorization)["'\s:=]+)[^\s"',;]+/gi
const CREDENTIAL_URL = /\/\/[^/@\s]+:[^/@\s]+@/g

function redactSecrets(text: string) {
  return text.replace(CREDENTIAL, "$1[redacted]").replace(CREDENTIAL_URL, "//[redacted]@")
}
