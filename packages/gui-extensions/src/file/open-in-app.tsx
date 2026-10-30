import { createMemo, createSignal, For, Show, type JSX, type ParentProps } from "solid-js"
import { createStore } from "solid-js/store"
import { AppIcon } from "@openbots/ui/app-icon"
import { Icon } from "@openbots/ui/icon"
import { Menu } from "@openbots/ui/menu"
import { Spinner } from "@openbots/ui/spinner"
import { SplitButton, SplitButtonAction, SplitButtonMenuTrigger } from "@openbots/ui/split-button"
import { showToast } from "@openbots/ui/toast"
import { Tooltip } from "@openbots/ui/tooltip"
import { createLatest, useExtension, type Context, type MountedSession, type SessionScreen } from "../sdk"
import type { OpenApp } from "./apps"
import { useShared, type OpenRequest } from "./context"
import { acceptsTarget, fileManagerApp, openAppsForOS } from "./open-in-spec"
import { openInAppParentPath } from "./path"

// A rejection's reason: usually an Error, else whatever the platform rejected with.
const showRequestError = (ctx: Context, err: Error | string) => {
  showToast({
    variant: "error",
    title: ctx.t("common.requestFailed"),
    description: err instanceof Error ? err.message : String(err),
  })
}

export function useOpenInApp(input: {
  session: MountedSession
  path: () => string
  request?: OpenRequest
  /** Set to "directory" to hide apps that only accept a file, such as Notepad. */
  target?: () => "file" | "directory"
}) {
  const ctx = useExtension()
  const desktop = ctx.desktop
  const shared = useShared()

  const os = () => desktop?.os ?? "linux"
  const apps = createMemo(() => openAppsForOS(os()))
  const fileManager = createMemo(() => fileManagerApp(os()))

  const checkAppExists = (app: string) => {
    const cached = shared.installed.get(app)

    if (cached) return cached

    const request = Promise.resolve(desktop?.installed(app))
      .then(Boolean)
      .catch(() => false)

    shared.installed.set(app, request)

    return request
  }

  // Query dynamically discovered installed applications when desktop supports it,
  // falling back to legacy single checkAppExists queries.
  const discovered = createLatest(
    () => desktop,
    (d) => (d?.discoverApps ? d.discoverApps().catch(() => []) : Promise.resolve([])),
  )

  // Discovery also reports what each app can open, so a directory menu can drop
  // file-only editors instead of launching them at a folder.
  const discoveredById = createMemo(() => {
    const entries = discovered.latest as { id?: string; supportedTargets?: string[] }[] | undefined

    return new Map((entries ?? []).flatMap((entry) => (entry.id ? [[entry.id, entry] as const] : [])))
  })

  // Which of the OS's apps are installed; none are listed until the check answers.
  const installed = createLatest(
    () => desktop && apps(),
    (list) => {
      const disc = discovered.latest
      if (disc && disc.length > 0) {
        const set = new Set(disc.map((a: any) => a.id))
        const entries = list.map((app) => [app.id, set.has(app.id)] as const)
        return Promise.resolve(new Map<OpenApp, boolean>(entries))
      }
      return Promise.all(list.map((app) => checkAppExists(app.openWith).then((ok) => [app.id, ok] as const))).then(
        (entries) => new Map<OpenApp, boolean>(entries),
      )
    },
  )

  const options = createMemo(() => {
    const directory = input.target?.() === "directory"
    const byId = discoveredById()

    return [
      { id: "finder", label: ctx.t(fileManager().label), icon: fileManager().icon },
      ...apps()
        .filter((app) => installed.latest?.get(app.id))
        .filter((app) => acceptsTarget(byId.get(app.id)?.supportedTargets, directory ? "directory" : "file"))
        .map((app) => ({ ...app, label: ctx.t(app.label) })),
    ] as const
  })

  const [menu, setMenu] = createStore({ open: false })
  const [local, setLocal] = createStore<{ app?: OpenApp }>({})

  const request = input.request ?? { app: () => local.app, set: (app: OpenApp | undefined) => setLocal("app", app) }

  const canOpen = createMemo(() => !!desktop && input.session.server.local)

  const current = createMemo(
    () =>
      options().find((o) => o.id === shared.app?.current()) ??
      options()[0] ??
      ({ id: "finder", label: fileManager().label, icon: fileManager().icon } as const),
  )

  const opening = createMemo(() => request.app() !== undefined)

  const selectApp = (app: OpenApp | "finder") => {
    if (!options().some((item) => item.id === app)) return
    shared.app?.set(app)
  }

  const openPath = (app: OpenApp | "finder", target = input.path(), reveal = false) => {
    if (opening() || !canOpen() || !desktop) return

    if (!target) return

    const item = options().find((o) => o.id === app)
    const openWith = item && "openWith" in item ? item.openWith : undefined
    request.set(app)

    const launched =
      app === "finder" && reveal
        ? desktop
            .reveal(target)
            .then((revealed) => (revealed ? undefined : desktop.launch(openInAppParentPath(target))))
        : desktop.launch(target, openWith)

    launched
      .catch((err) => showRequestError(ctx, err))
      .finally(() => {
        request.set(undefined)
      })
  }

  const copyPath = (target = input.path()) => {
    if (!target) return
    navigator.clipboard
      .writeText(target)
      .then(() => {
        showToast({
          variant: "success",
          // Solid resolves JSX accessors under the toast's render owner, not this imperative call site.
          // SAFETY: the toast inserts `icon` as a child, and Solid's insert renders a function child as an accessor.
          // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
          icon: (() => <Icon name="circle-check" />) as unknown as JSX.Element,
          title: ctx.t("common.copied"),
          description: target,
        })
      })
      .catch((err) => showRequestError(ctx, err))
  }

  return {
    canOpen,
    opening,
    current,
    options,
    menu,
    setMenu,
    openPath,
    selectApp,
    copyPath,
  }
}

type OpenInAppState = ReturnType<typeof useOpenInApp>

export default function OpenInAppButton(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = useExtension()
  const directory = () => props.screen.file.root
  const state = useOpenInApp({
    session: props.session,
    path: directory,
    request: useShared().request,
    target: () => "directory",
  })

  return (
    <Show when={directory() && state.canOpen()}>
      <SplitButton class="session-review-v2-open-in-app" onPointerDown={(event) => event.stopPropagation()}>
        <Tooltip
          placement="bottom"
          value={ctx.t("open.ariaLabel", { app: state.current().label })}
          class="flex items-center"
        >
          <SplitButtonAction
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()

              if (state.opening()) return
              state.openPath(state.current().id)
            }}
            disabled={state.opening()}
            aria-label={ctx.t("open.ariaLabel", { app: state.current().label })}
          >
            <Show when={state.opening()} fallback={<AppIcon id={state.current().icon} class="size-[18px]" />}>
              <Spinner class="size-3.5" />
            </Show>
          </SplitButtonAction>
        </Tooltip>
        <Menu
          gutter={4}
          modal={false}
          placement="bottom-end"
          open={state.menu.open}
          onOpenChange={(open) => state.setMenu("open", open)}
        >
          <Menu.Trigger
            as={SplitButtonMenuTrigger}
            disabled={state.opening()}
            aria-label={ctx.t("open.menu")}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <Icon name="chevron-down" size="small" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content class="open-in-app-v2-menu">
              <OpenInAppMenuItemsV2 state={state} close={() => state.setMenu("open", false)} />
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      </SplitButton>
    </Show>
  )
}

function OpenInAppMenuItemsV2(props: {
  state: OpenInAppState
  path?: () => string
  reveal?: boolean
  selection?: boolean
  close?: () => void
}) {
  const ctx = useExtension()
  const path = () => props.path?.()

  return (
    <>
      <Menu.Group>
        <Menu.GroupLabel>{ctx.t("open.in")}</Menu.GroupLabel>
        <Show
          when={props.selection !== false}
          fallback={
            <For each={props.state.options()}>
              {(option) => (
                <Menu.Item
                  disabled={props.state.opening()}
                  onSelect={() => {
                    props.state.selectApp(option.id)
                    props.close?.()
                    props.state.openPath(option.id, path(), props.reveal)
                  }}
                >
                  <AppIcon id={option.icon} />
                  {option.label}
                </Menu.Item>
              )}
            </For>
          }
        >
          <Menu.RadioGroup
            value={props.state.current().id}
            onChange={(value) => {
              const option = props.state.options().find((item) => item.id === value)

              if (option) props.state.selectApp(option.id)
            }}
          >
            <For each={props.state.options()}>
              {(option) => (
                <Menu.RadioItem
                  value={option.id}
                  closeOnSelect
                  disabled={props.state.opening()}
                  onSelect={() => {
                    props.state.selectApp(option.id)
                    props.close?.()
                    props.state.openPath(option.id, path(), props.reveal)
                  }}
                >
                  <AppIcon id={option.icon} />
                  {option.label}
                </Menu.RadioItem>
              )}
            </For>
          </Menu.RadioGroup>
        </Show>
      </Menu.Group>
      <Menu.Separator />
      <Menu.Item
        onSelect={() => {
          props.close?.()
          props.state.copyPath(path())
        }}
      >
        <Icon name="copy" size="small" class="text-icon-weak" />
        {ctx.t("open.copyPath")}
      </Menu.Item>
    </>
  )
}

export function OpenInAppContextMenuV2(
  props: ParentProps<{
    state?: OpenInAppState
    path: () => string
  }>,
) {
  const state = props.state

  if (!state) return props.children
  const [open, setOpen] = createSignal(false)

  return (
    <Show when={state.canOpen() && props.path()} fallback={props.children}>
      <Menu.Context modal={false} onOpenChange={setOpen}>
        <Menu.Context.Trigger
          as="div"
          class="h-full w-full min-w-max"
          data-slot="file-tree-v2-context-trigger"
          data-context-menu-open={open() ? "" : undefined}
        >
          {props.children}
        </Menu.Context.Trigger>
        <Menu.Context.Portal>
          <Menu.Context.Content class="open-in-app-v2-menu">
            <OpenInAppMenuItemsV2
              state={state}
              path={props.path}
              reveal
              selection={false}
              close={() => setOpen(false)}
            />
          </Menu.Context.Content>
        </Menu.Context.Portal>
      </Menu.Context>
    </Show>
  )
}
