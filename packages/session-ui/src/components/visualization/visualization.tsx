import { GlobalDialog } from "@openbots/ui/global-dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import type { EChartsType } from "echarts"
import { createEffect, createSignal, onCleanup, Show } from "solid-js"
import { renderMermaidSvg } from "../markdown-mermaid"
import { chartBackground, colorScheme, loadEcharts } from "./echarts"
import { downloadDataUrl, downloadText, svgToPng } from "./export"
import { isJsonObject, visualizationFilename, type ChartOption, type Visualization } from "./model"
import "./visualization.css"

/** What the chat renderer hands to a visualization block: an accepted visualization or a refusal. */
export type VisualizationInput =
  | { readonly type: "visualization"; readonly visualization: Visualization }
  | {
      readonly type: "error"
      readonly error: string
      readonly language: "mermaid" | "echarts"
      readonly source: string
    }

const MIN_ZOOM = 0.5

const MAX_ZOOM = 4

const ZOOM_STEP = 0.2

const PALETTE = ["#dc2626", "#f97316", "#0ea5e9", "#22c55e", "#a855f7", "#eab308"]

function clamp(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100))
}

function mermaidOf(visualization: Visualization) {
  return visualization.type === "mermaid" ? visualization : undefined
}

function chartOf(visualization: Visualization) {
  return visualization.type === "echarts" ? visualization : undefined
}

export function VisualizationPanel(props: { input: VisualizationInput }) {
  const [fullscreen, setFullscreen] = createSignal(false)
  const visualization = () => (props.input.type === "visualization" ? props.input.visualization : undefined)

  return (
    <div data-component="visualization" data-kind={visualization()?.type ?? kindOfError(props.input)}>
      <Show when={visualization()} fallback={<ErrorView input={props.input} />}>
        {(value) => <Surface visualization={value()} onExpand={() => setFullscreen(true)} />}
      </Show>
      <Show when={visualization()}>
        {(value) => (
          <GlobalDialog
            open={fullscreen()}
            onOpenChange={setFullscreen}
            variant="information"
            size="x-large"
            title={value().title}
            dataComponent="visualization-fullscreen"
          >
            <div data-slot="visualization-fullscreen-body">
              <Surface visualization={value()} expanded />
            </div>
          </GlobalDialog>
        )}
      </Show>
    </div>
  )
}

function kindOfError(input: VisualizationInput) {
  return input.type === "error" ? input.language : input.visualization.type
}

function ErrorView(props: { input: VisualizationInput }) {
  const message = () => (props.input.type === "error" ? props.input.error : "The visualization could not be read.")
  const source = () => (props.input.type === "error" ? props.input.source : "")

  return (
    <div data-slot="visualization-error" role="alert">
      <div data-slot="visualization-error-head">
        <Icon name="circle-exclamation" />
        <span>{message()}</span>
      </div>
      <Show when={source()}>
        <pre data-slot="visualization-error-source">
          <code>{source()}</code>
        </pre>
      </Show>
    </div>
  )
}

function Surface(props: { visualization: Visualization; expanded?: boolean; onExpand?: () => void }) {
  const [sourceOpen, setSourceOpen] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [zoom, setZoom] = createSignal(1)
  const [offset, setOffset] = createSignal({ x: 0, y: 0 })
  const [svg, setSvg] = createSignal<string>()

  let instance: EChartsType | undefined
  let viewport!: HTMLDivElement

  const diagram = () => mermaidOf(props.visualization)
  const chart = () => chartOf(props.visualization)
  const source = () => diagram()?.source ?? ""
  const optionText = () => JSON.stringify(chart()?.option ?? {}, undefined, 2)

  const copy = () => {
    void navigator.clipboard
      ?.writeText(diagram() ? source() : optionText())
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1_500)
      })
      .catch(() => setCopied(false))
  }

  const fit = () => {
    const element = viewport.querySelector("svg")

    if (!element) return

    const box = element.getBoundingClientRect()
    const view = viewport.getBoundingClientRect()

    if (box.width === 0 || box.height === 0) return

    setZoom(clamp(Math.min(view.width / box.width, view.height / box.height)))
    setOffset({ x: 0, y: 0 })
  }

  const exportSvg = () => {
    const filename = visualizationFilename(props.visualization.title, "svg")

    if (chart()) {
      const element = viewport.querySelector("svg")

      if (!element) {
        setError("The chart is not ready to export yet.")

        return
      }

      downloadText(element.outerHTML, filename, "image/svg+xml")

      return
    }

    const content = svg()

    if (!content) {
      setError("The diagram is not ready to export yet.")

      return
    }

    downloadText(content, filename, "image/svg+xml")
  }

  const exportPng = () => {
    const filename = visualizationFilename(props.visualization.title, "png")

    if (instance) {
      downloadDataUrl(instance.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: chartBackground() }), filename)

      return
    }

    const content = svg()

    if (!content) {
      setError("The diagram is not ready to export yet.")

      return
    }

    void svgToPng(content, { scale: 2, background: chartBackground() })
      .then((url) => downloadDataUrl(url, filename))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "The export failed."))
  }

  return (
    <section data-slot="visualization-surface" data-expanded={props.expanded ? "true" : undefined}>
      <header data-slot="visualization-header">
        <span data-slot="visualization-icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4">
            <Show
              when={diagram()}
              fallback={
                <>
                  <path d="M2 13V3M2 13h12" stroke-linecap="round" />
                  <path d="M4.5 10.5v-3M7 10.5v-6M9.5 10.5v-2M12 10.5v-4.5" stroke-linecap="round" />
                </>
              }
            >
              <rect x="1.5" y="1.5" width="5" height="4" rx="1" />
              <rect x="9.5" y="10.5" width="5" height="4" rx="1" />
              <path d="M4 5.5v5h5.5" stroke-linecap="round" />
            </Show>
          </svg>
        </span>
        <h4 data-slot="visualization-title">{props.visualization.title}</h4>
        <span data-slot="visualization-badge">{diagram() ? "Mermaid" : "ECharts"}</span>
        <Show when={error()}>
          <span data-slot="visualization-status" role="status">
            {error()}
          </span>
        </Show>
        <div data-slot="visualization-toolbar">
          <Show when={diagram()}>
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              aria-label="Zoom out"
              title="Zoom out"
              icon={
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M4 8h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                </svg>
              }
              onClick={() => setZoom(clamp(zoom() - ZOOM_STEP))}
            />
            <span data-slot="visualization-zoom" aria-live="polite">
              {Math.round(zoom() * 100)}%
            </span>
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              aria-label="Zoom in"
              title="Zoom in"
              icon={
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M8 4v8M4 8h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                </svg>
              }
              onClick={() => setZoom(clamp(zoom() + ZOOM_STEP))}
            />
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              aria-label="Reset zoom"
              title="Reset zoom"
              icon={<Icon name="outline-reset" />}
              onClick={() => {
                setZoom(1)
                setOffset({ x: 0, y: 0 })
              }}
            />
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              aria-label="Fit to view"
              title="Fit to view"
              icon={<Icon name="fit-panel" />}
              onClick={fit}
            />
          </Show>
          <Show when={!props.expanded}>
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              aria-label="Open fullscreen preview"
              title="Fullscreen"
              icon={
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path
                    d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    fill="none"
                  />
                </svg>
              }
              onClick={() => props.onExpand?.()}
            />
          </Show>
          <IconButton
            type="button"
            size="small"
            variant="ghost-muted"
            aria-label={sourceOpen() ? "Hide source" : "View source"}
            aria-pressed={sourceOpen()}
            title="View source"
            icon={<Icon name="code-slash" />}
            onClick={() => setSourceOpen(!sourceOpen())}
          />
          <IconButton
            type="button"
            size="small"
            variant="ghost-muted"
            aria-label={copied() ? "Source copied" : "Copy source"}
            title={copied() ? "Copied" : "Copy source"}
            icon={<Icon name="outline-copy" />}
            onClick={copy}
          />
          <IconButton
            type="button"
            size="small"
            variant="ghost-muted"
            aria-label="Export SVG"
            title="Export SVG"
            icon={
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M8 2v7m0 0 2.5-2.5M8 9 5.5 6.5M3 11.5V13h10v-1.5"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  fill="none"
                />
              </svg>
            }
            onClick={exportSvg}
          />
          <IconButton
            type="button"
            size="small"
            variant="ghost-muted"
            aria-label="Export PNG"
            title="Export PNG"
            icon={
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3" fill="none" />
                <circle cx="6" cy="6.5" r="1" fill="currentColor" />
                <path d="m3.5 11.5 3-3 2 2 1.5-1.5 2.5 2.5" stroke="currentColor" stroke-width="1.3" fill="none" />
              </svg>
            }
            onClick={exportPng}
          />
        </div>
      </header>

      <div
        data-slot="visualization-body"
        ref={viewport}
        data-pannable={zoom() > 1 && diagram() ? "true" : undefined}
        onPointerDown={(event) => {
          if (zoom() <= 1 || !diagram()) return

          const start = { x: event.clientX - offset().x, y: event.clientY - offset().y }

          event.currentTarget.setPointerCapture(event.pointerId)

          const move = (next: PointerEvent) => setOffset({ x: next.clientX - start.x, y: next.clientY - start.y })

          const stop = () => {
            event.currentTarget.removeEventListener("pointermove", move)
            event.currentTarget.removeEventListener("pointerup", stop)
            event.currentTarget.removeEventListener("pointercancel", stop)
          }

          event.currentTarget.addEventListener("pointermove", move)
          event.currentTarget.addEventListener("pointerup", stop)
          event.currentTarget.addEventListener("pointercancel", stop)
        }}
        onWheel={(event) => {
          if (!diagram() || (!event.ctrlKey && !event.metaKey)) return

          event.preventDefault()
          setZoom(clamp(zoom() + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)))
        }}
      >
        <Show
          when={diagram()}
          fallback={
            <ChartBody
              option={chart()?.option ?? {}}
              onReady={(value) => {
                instance = value
              }}
              onError={setError}
            />
          }
        >
          <div
            data-slot="visualization-canvas"
            style={{ transform: `translate(${offset().x}px, ${offset().y}px) scale(${zoom()})` }}
          >
            <MermaidBody
              source={source()}
              onSvg={setSvg}
              onError={() => setError("Mermaid could not render this diagram.")}
            />
          </div>
        </Show>
      </div>

      <Show when={sourceOpen()}>
        <pre data-slot="visualization-source" tabindex="0" aria-label="Visualization source">
          <code>{diagram() ? source() : optionText()}</code>
        </pre>
      </Show>
    </section>
  )
}

function MermaidBody(props: { source: string; onSvg: (svg: string | undefined) => void; onError: () => void }) {
  let host!: HTMLDivElement

  createEffect(() => {
    let disposed = false

    const source = props.source

    void renderMermaidSvg(source)
      .then((svg) => {
        if (disposed) return

        if (!svg) {
          props.onError()

          return
        }

        host.innerHTML = svg
        props.onSvg(svg)
      })
      .catch(() => {
        if (disposed) return

        props.onError()
      })

    onCleanup(() => {
      disposed = true
      host.innerHTML = ""
    })
  })

  return <div data-slot="visualization-diagram" ref={host} />
}

function ChartBody(props: {
  option: ChartOption
  onReady: (chart: EChartsType | undefined) => void
  onError: (message: string) => void
}) {
  let host!: HTMLDivElement

  createEffect(() => {
    let disposed = false
    let chart: EChartsType | undefined
    let observer: ResizeObserver | undefined

    const option = props.option

    void loadEcharts()
      .then((echarts) => {
        if (disposed) return

        chart = echarts.init(host, colorScheme() === "light" ? undefined : "dark", { renderer: "svg" })
        // SAFETY: ECharts accepts a plain option object; the option was parsed from JSON and validated
        // against the renderer's own allowlist, so it is data and never a function.
        chart.setOption({ color: PALETTE, ...withoutDuplicateHeading(option) } as never, { notMerge: true })
        observer = new ResizeObserver(() => chart?.resize())
        observer.observe(host)
        props.onReady(chart)
      })
      .catch(() => props.onError("The chart could not be rendered."))

    onCleanup(() => {
      disposed = true
      observer?.disconnect()
      chart?.dispose()
      props.onReady(undefined)
    })
  })

  return <div data-slot="visualization-chart" ref={host} />
}

/** The panel header already names the chart, so the chart does not repeat that heading inside itself. */
function withoutDuplicateHeading(option: ChartOption) {
  const heading = option.title

  if (!isJsonObject(heading)) return option

  return { ...option, title: { ...heading, show: false } }
}

export type { Visualization }
