import { showToast, toaster } from "@openbots/ui/toast"
import { createSignal, lazy, onCleanup, Show, Suspense } from "solid-js"
import { createKeyed, Command, onIdle, SettingsPage, Slot, TitlebarItem, type Setup } from "../sdk"
import type Debug from "./index"

const setup: Setup<typeof Debug> = (ctx) => {
  const DebugBar = lazy(() => import("./bar"))
  const channel = ctx.build.channel
  // Window-local; every window starts with the bar hidden.
  const [visible, setVisible] = createSignal(false)

  const toggle = () => {
    setVisible((value) => !value)
  }

  ctx.add(
    Command,
    (): Command => ({
      id: "toggle",
      title: ctx.t("command.toggle"),
      group: ctx.t("command.category.view"),
      run: toggle,
    }),
  )

  const desktop = ctx.desktop

  // Offered only while main answers: never on the web, and not while the extension restarts.
  if (desktop)
    createKeyed(ctx.uses.heap, (heap) =>
      ctx.add(Command, {
        id: "heap",
        get title() {
          return ctx.t("command.heap")
        },
        get description() {
          return ctx.t("command.heap.description")
        },
        get group() {
          return ctx.t("command.category.settings")
        },
        run: async () => {
          const loading = showToast({ variant: "loading", title: ctx.t("heap.loading"), persistent: true })

          const result = await heap.write({ signal: ctx.signal }).catch(() => undefined)

          toaster.dismiss(loading)

          if (ctx.signal.aborted) return

          if (!result) return void showToast({ variant: "error", title: ctx.t("heap.failed") })

          showToast({
            variant: result.complete ? "success" : "error",
            title: ctx.t(result.complete ? "heap.done" : "heap.partial"),
            description: result.directory,
            persistent: true,
            actions: [{ label: ctx.t("heap.reveal"), onClick: () => void desktop.reveal(result.directory) }],
          })
        },
      }),
    )

  const MemoryUsage = lazy(() => import("./memory-page"))
  // The page is small and asks main for nothing until it opens; load it while idle so Settings opens without a blank tab.
  onCleanup(onIdle(() => void MemoryUsage.preload()))

  // Read-only memory accounting (WP-04). Every process row, total and warning comes from the `debug.memory` Ipc.
  ctx.add(SettingsPage, {
    id: "memory",
    icon: "waveform",
    available: "desktop",
    get title() {
      return ctx.t("memory.title")
    },
    get entries() {
      return [
        {
          id: "memory",
          title: ctx.t("memory.title"),
          description: ctx.t("memory.description"),
          keywords: "memory usage ram rss process footprint",
        },
      ]
    },
    render: () => (
      <Suspense>
        <MemoryUsage />
      </Suspense>
    ),
  })

  ctx.add(Slot, {
    at: "window.bottom",
    render: () => (
      <Show when={visible()}>
        <Suspense>
          <DebugBar diagnostics={import.meta.env.DEV} inline />
        </Suspense>
      </Show>
    ),
  })

  if (channel !== "dev" && channel !== "local") return
  ctx.add(
    TitlebarItem,
    (): TitlebarItem => ({
      id: "toggle",
      placement: "channel",
      label: ctx.t("status.toggle"),
      pressed: visible(),
      run: toggle,
    }),
  )
}

export default setup
