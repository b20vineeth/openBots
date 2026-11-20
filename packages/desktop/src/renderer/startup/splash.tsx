import { Button } from "@openbots/ui/button"
import { BrandLockup } from "@openbots/ui/brand"
import { LoadingSpinner } from "@openbots/ui/loading-spinner"
import { type Platform, useLanguage } from "@openbots/app/desktop"
import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import "./splash.css"

export type StartupStage = "starting" | "workspace" | "editor"

export type StartupFailure = {
  detail: string
  timeout?: true
}

// A failure watchdog, not a startup delay: slow machines stay on the loading screen. It only trips
// when initialization has made no progress for a minute.
const STARTUP_FAILURE_TIMEOUT_MS = 60_000

const stageKeys = {
  starting: "startup.stage.starting",
  workspace: "startup.stage.workspace",
  editor: "startup.stage.editor",
} as const

// Segments that name the layer which failed without adding any diagnostic detail of their own.
const WRAPPER_FAILURE = /^(Desktop IPC handler failed|An error occurred in Effect\.[A-Za-z0-9_]*)$/

export function LoadingSplash(props: {
  deep: boolean
  firstLaunch: boolean
  platform: Platform
  stage: StartupStage
  failure: StartupFailure | undefined
  ready: boolean
  preview: boolean
  onDrawEnd: () => void
  onRetry: () => void
}) {
  const [drawing, setDrawing] = createStore({ started: false })
  const [timedOut, setTimedOut] = createSignal(false)
  let watchdog: ReturnType<typeof setTimeout> | undefined

  onMount(() => {
    if (!props.preview || !props.firstLaunch) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const start = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return
      setDrawing("started", true)

      if (motion.matches) props.onDrawEnd()
    }

    window.addEventListener("focus", start)
    document.addEventListener("visibilitychange", start)
    motion.addEventListener("change", start)
    start()
    onCleanup(() => {
      window.removeEventListener("focus", start)
      document.removeEventListener("visibilitychange", start)
      motion.removeEventListener("change", start)
    })
  })

  createEffect(() => {
    if (props.firstLaunch || props.ready || props.failure) {
      clearTimeout(watchdog)
      watchdog = undefined

      return
    }

    if (watchdog) return
    watchdog = setTimeout(() => {
      watchdog = undefined
      setTimedOut(true)
    }, STARTUP_FAILURE_TIMEOUT_MS)
  })
  onCleanup(() => clearTimeout(watchdog))

  const failure = () => props.failure ?? (timedOut() ? ({ detail: "", timeout: true } as const) : undefined)

  const titlebarHeight = () => {
    const zoom = props.platform.webviewZoom?.() ?? 1

    if (props.platform.os === "macos") return `max(36px, ${36 / zoom}px)`

    if (props.platform.os === "windows")
      return `max(36px, env(titlebar-area-height, ${44 / Math.min(Math.max(zoom, 0.25), 1)}px))`

    return "36px"
  }

  return (
    <Show
      when={failure()}
      keyed
      fallback={
        <Show
          when={props.firstLaunch}
          fallback={
            <div
              data-component="startup-splash"
              data-stage={props.stage}
              class="h-dvh w-screen flex flex-col items-center justify-center bg-v2-background-bg-base px-8"
            >
              <div class="flex w-full max-w-[300px] flex-col items-center text-center">
                <BrandLockup variant="splash" />
                <h1 class="mt-6 text-[17px] font-semibold tracking-[-0.01em] text-v2-text-text-base">
                  <StartupTitle />
                </h1>
                <p data-slot="startup-tagline" class="mt-1.5 text-[12px] leading-4 text-v2-text-text-muted">
                  <StartupTagline />
                </p>
                <div
                  data-slot="startup-status"
                  class="mt-7 flex min-h-10 items-center justify-center gap-2.5"
                  role="status"
                  aria-live="polite"
                >
                  {/* The same symbol the application uses for page waits: the startup screen carries
                      the wait visually, and the live stage names it on the same row. */}
                  <LoadingSpinner />
                  <span data-slot="startup-stage" class="text-[12px] leading-4 text-v2-text-text-muted">
                    <StageLabel stage={props.stage} />
                  </span>
                </div>
              </div>
            </div>
          }
        >
          <div
            data-component="first-launch-splash"
            data-animation={props.preview && !drawing.started ? "pending" : "running"}
            class="h-dvh w-screen bg-v2-background-bg-base"
            style={{
              // Match the default session's titlebar and panel insets.
              "padding-block-start": `calc(${titlebarHeight()} + ${props.platform.os === "windows" ? 1 : 8}px)`,
              "padding-block-end": "8px",
              "padding-inline": "32px",
            }}
            onAnimationEnd={(event) => {
              if (event.animationName === "startup-brand-fade-in") props.onDrawEnd()
            }}
          >
            <div data-slot="brand-reveal" class="flex size-full items-center justify-center">
              <BrandSplash />
            </div>
          </div>
        </Show>
      }
    >
      {(current) => (
        <StartupFailure
          failure={current}
          platform={props.platform}
          onRetry={props.onRetry}
          onDiagnostics={() => {
            console.error("[desktop-startup] startup failed", current.detail)
            void props.platform.recordFatalRendererError?.({
              error: current.detail,
              url: location.href,
              version: props.platform.version,
              platform: props.platform.platform,
              os: props.platform.os,
            })
          }}
        />
      )}
    </Show>
  )
}

function StartupTitle() {
  const language = useLanguage()

  return <>{language.t("startup.title")}</>
}

function StartupTagline() {
  const language = useLanguage()

  return <>{language.t("startup.tagline")}</>
}

function BrandSplash() {
  const language = useLanguage()

  return (
    <div class="flex flex-col items-center gap-1.5">
      <BrandLockup variant="splash" text={language.t("startup.title")} class="text-v2-text-text-base" />
      <p class="text-[12px] leading-4 text-v2-text-text-muted">{language.t("startup.tagline")}</p>
    </div>
  )
}

function StageLabel(props: { stage: StartupStage }) {
  const language = useLanguage()

  return <>{language.t(stageKeys[props.stage])}</>
}

function StartupFailure(props: {
  failure: StartupFailure
  platform: Platform
  onRetry: () => void
  onDiagnostics: () => void
}) {
  const language = useLanguage()
  const [exporting, setExporting] = createSignal(false)
  const [detailsOpen, setDetailsOpen] = createSignal(false)
  // The failure detail is a cause chain from the wrapper inwards. Wrapper segments name the failing
  // layer without saying anything actionable, so the summary is the first segment that carries a real
  // cause and only falls back to the innermost one when every segment is a wrapper.
  const summary = () => {
    if (props.failure.timeout) return language.t("startup.error.timeout")
    const chain = props.failure.detail.split("\n\n")
    return chain.find((segment) => !WRAPPER_FAILURE.test(segment.trim())) ?? chain.at(-1) ?? ""
  }

  createEffect(() => props.onDiagnostics())

  async function exportLogs() {
    const run = props.platform.exportDebugLogs

    if (!run) return
    setExporting(true)
    await run()
      .catch((error) => console.error("[desktop-startup] failed to export logs", error))
      .finally(() => setExporting(false))
  }

  return (
    <div
      data-component="startup-failure"
      class="h-dvh w-screen flex flex-col items-center justify-center bg-v2-background-bg-base px-8"
    >
      <div class="flex w-full max-w-[420px] flex-col items-center text-center" role="alert">
        <BrandLockup variant="error" />
        <h1 class="mt-6 text-[17px] font-semibold tracking-[-0.01em] text-v2-text-text-base">
          {language.t("startup.error.title")}
        </h1>
        <p class="mt-2 text-[13px] leading-5 text-v2-text-text-muted">{language.t("startup.error.description")}</p>
        <p data-slot="failure-summary" class="mt-3 w-full break-words text-[12px] leading-4 text-v2-text-text-muted">
          {summary()}
        </p>
        <Show when={!props.failure.timeout && props.failure.detail}>
          <button
            type="button"
            aria-expanded={detailsOpen()}
            aria-controls="startup-failure-details"
            class="mt-2 text-[12px] text-v2-text-text-muted underline hover:text-v2-text-text-base"
            onClick={() => setDetailsOpen(!detailsOpen())}
          >
            {language.t(detailsOpen() ? "startup.error.hideDetails" : "startup.error.showDetails")}
          </button>
          <Show when={detailsOpen()}>
            <pre
              id="startup-failure-details"
              data-slot="failure-details"
              class="mt-2 max-h-40 w-full select-text overflow-y-auto rounded-md border border-v2-border-border-base bg-v2-background-bg-deep px-3 py-2 text-left font-mono text-[11px] leading-4 break-words whitespace-pre-wrap text-v2-text-text-faint"
            >
              {props.failure.detail}
            </pre>
          </Show>
        </Show>
        <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button size="large" onClick={props.onRetry}>
            {language.t("startup.error.retry")}
          </Button>
          <Show when={props.platform.exportDebugLogs}>
            <Button size="large" variant="ghost" disabled={exporting()} onClick={() => void exportLogs()}>
              {language.t("startup.error.exportLogs")}
            </Button>
          </Show>
        </div>
      </div>
    </div>
  )
}
