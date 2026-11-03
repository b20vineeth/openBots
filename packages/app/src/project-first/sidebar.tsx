import { OpenBotsDialog } from "@openbots/ui/openbots-dialog"
import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import { BrandLockup } from "@openbots/ui/brand"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { Spinner } from "@openbots/ui/spinner"
import { Tooltip } from "@openbots/ui/tooltip"
import { usePlatform } from "@/runtime/platform/platform"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { useSidebarCollapse } from "./collapse-context"
import { useSettingsDialog } from "@/settings/command"
import { useSettingsSurface } from "@/settings/surface"
import { LucideIcon } from "@/settings/icons"
import { getRelativeTime } from "@/shell/time"
import { sameFolder, isAbsolutePath, revealable, sameRoots, type FolderCheck } from "@/settings/workspaces/project-folders"
import { listingProbe } from "@/settings/workspaces/folder-availability"
import { getFilename } from "@openbots/util/path"
import {
  PAGE_LIMIT,
  PREVIEW_LIMIT,
  PROJECT_EXPANDED_KEY,
  buildNewConversationInput,
  conversationTitle,
  isProjectExpanded,
  matchesConversationFilter,
  projectNameFromDirectory,
  readSidebarMap,
  toggleProjectExpanded,
  writeSidebarMap,
} from "./sidebar-state"

type Preview = { sessions: SessionInfo[]; total: number }
type ProjectEntry = { project: ProjectV2Info; preview: Preview }

type ProjectDialog =
  | { mode: "create" }
  | { mode: "rename"; project: ProjectV2Info }
  | { mode: "edit"; project: ProjectV2Info }
  | { mode: "remove"; project: ProjectV2Info }

const UNASSIGNED = "unassigned"

// Checked in both themes: each accent keeps at least 3:1 contrast on the menu surface.
const CONVERSATION_ICON = {
  open: "#3b82f6",
  rename: "#8b5cf6",
  copy: "#0d9488",
  delete: "#ef4444",
} as const

const REFRESH_INTERVAL_MS = 10_000

const ACTION_BUTTON =
  "flex size-6 shrink-0 items-center justify-center rounded-md text-text-weaker hover:bg-background-base hover:text-text-base"
const ROW_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-border-focus"
const HOVER_REVEAL =
  "opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
const SEE_ALL_BUTTON = `h-8 rounded-md px-2 text-left text-sm font-medium text-v2-text-text-accent hover:bg-v2-background-bg-accent/10 ${ROW_FOCUS}`

export function ProjectFirstSidebar() {
  const global = useGlobal()
  const servers = useServers()
  const location = useLocation()
  const navigate = useNavigate()
  const language = useLanguage()
  const platform = usePlatform()
  const pickDirectory = useDirectoryPicker()
  const sidebarCollapse = useSidebarCollapse()
  const openSettings = useSettingsDialog()
  const settingsSurface = useSettingsSurface()

  const [entries, setEntries] = createSignal<ProjectEntry[]>([])
  const [unassigned, setUnassigned] = createSignal<Preview>({ sessions: [], total: 0 })
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>(readSidebarMap(PROJECT_EXPANDED_KEY))
  /** Full per-project conversation lists loaded behind "See all", kept until "Show less". */
  const [full, setFull] = createSignal<Record<string, SessionInfo[]>>({})
  const [loadingSeeAll, setLoadingSeeAll] = createSignal<Record<string, boolean>>({})
  const [filterOpen, setFilterOpen] = createSignal(false)
  const [filter, setFilter] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [dialog, setDialog] = createSignal<ProjectDialog>()
  /** The control that opened the dialog, when it outlives the dialog. */
  let dialogReturnFocus: HTMLElement | undefined
  const [name, setName] = createSignal("")
  const [dialogRoots, setDialogRoots] = createSignal<string[]>([])
  const [dialogDefaultRoot, setDialogDefaultRoot] = createSignal<string | null>(null)
  const [dialogChecks, setDialogChecks] = createSignal<FolderCheck[]>([])
  /** The folder addressed as the location for this dialog's probes; never one of the probed roots. */
  const [dialogLocation, setDialogLocation] = createSignal<string>()
  /** Guards against a slower probe for a previous dialog overwriting the current one. */
  let checksRun = 0
  const [dialogError, setDialogError] = createSignal<string>()
  const [projectMenuKey, setProjectMenuKey] = createSignal<string>()
  const [conversationMenuKey, setConversationMenuKey] = createSignal<string>()
  const [editingConversationID, setEditingConversationID] = createSignal<string>()
  const [editingConversationTitle, setEditingConversationTitle] = createSignal<string>("")
  const [deletingSession, setDeletingSession] = createSignal<SessionInfo>()

  const context = () => {
    const current = servers.visible[0]
    return current ? global.ensureServerCtx(current) : undefined
  }
  const serverKey = () => {
    const current = servers.visible[0]
    return current ? ServerConnection.key(current) : undefined
  }

  const search = () => {
    const value = filter().trim()
    return value ? value : undefined
  }

  const activeSessionID = () => (location.pathname.match(/\/session\/([^/]+)$/)?.[1] as string | undefined) ?? null
  const isExpanded = (projectID: string) => isProjectExpanded(expanded(), projectID)
  const matchesFilter = (session: SessionInfo) => matchesConversationFilter(session, filter())
  const relativeTime = (session: SessionInfo) => getRelativeTime(new Date(session.time.updated).toISOString(), language.t)
  const revealLabel = () =>
    language.t(fileManagerApp(platform.platform === "desktop" ? (platform.os ?? "unknown") : "unknown").actionLabel)

  const dialogTitle = (mode: ProjectDialog["mode"]) =>
    language.t(
      mode === "rename"
        ? "sidebar.project.renameTitle"
        : mode === "edit"
          ? "sidebar.project.edit"
          : mode === "remove"
            ? "sidebar.project.removeTitle"
            : "sidebar.project.createTitle",
    )
  const dialogAction = (mode: ProjectDialog["mode"]) =>
    language.t(
      mode === "rename"
        ? "common.save"
        : mode === "edit"
          ? "sidebar.project.saveChanges"
          : mode === "remove"
            ? "sidebar.project.remove"
            : "sidebar.project.create",
    )

  // The preview request carries one extra row beyond the cutoff, so the "See all" decision is exact; trim it for display.
  const list = (key: string, preview: Preview) => full()[key] ?? preview.sessions.slice(0, PREVIEW_LIMIT)

  const loadPage = (projectV2: string | null, cursor: string | undefined, limit: number) => {
    const ctx = context()
    if (!ctx) return undefined
    return ctx.sdk.api.session.list({
      projectV2,
      archived: false,
      order: "desc",
      search: search(),
      limit,
      cursor,
    })
  }

  const loadPreview = (projectV2: string | null) => {
    const page = loadPage(projectV2, undefined, PREVIEW_LIMIT + 1)
    return (
      page ?? Promise.resolve({ data: [] as SessionInfo[], total: 0, cursor: {} as { next?: string; previous?: string } })
    ).then((result) => ({ sessions: result.data, total: result.total }) satisfies Preview)
  }

  const loadAll = async (projectV2: string | null) => {
    const sessions: SessionInfo[] = []
    let cursor: string | undefined
    while (true) {
      const page = await loadPage(projectV2, cursor, PAGE_LIMIT)
      if (!page) break
      sessions.push(...page.data)
      if (page.data.length < PAGE_LIMIT) break
      cursor = page.cursor.next ?? undefined
    }
    return sessions
  }

  const refreshUnassigned = async () => {
    const preview = await loadPreview(null)
    const loaded = full()[UNASSIGNED]
    setUnassigned(loaded ? { sessions: loaded, total: preview.total } : preview)
  }

  const refresh = async () => {
    const ctx = context()
    if (!ctx || ctx.sdk.connection.status() !== "connected") return
    try {
      const projects = await ctx.sdk.api.project.projectV2.list()
      setEntries(
        await Promise.all(
          projects.map(async (project): Promise<ProjectEntry> => {
            const loaded = full()[project.id]
            const preview = await loadPreview(project.id)
            return loaded ? { project, preview: { sessions: loaded, total: preview.total } } : { project, preview }
          }),
        ),
      )
      await refreshUnassigned()
      setError(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    }
  }

  createEffect(() => {
    context()?.sdk.connection.status()
    void refresh()
  })
  const interval = window.setInterval(() => void refresh(), REFRESH_INTERVAL_MS)
  onCleanup(() => window.clearInterval(interval))

  const toggle = (projectID: string) => {
    const next = toggleProjectExpanded(expanded(), projectID)
    setExpanded(next)
    writeSidebarMap(PROJECT_EXPANDED_KEY, next)
  }

  const openConversation = (session: SessionInfo) => {
    const key = serverKey()
    if (!key) return
    navigate(sessionHref(key, session.id))
  }

  const newConversation = async (project: ProjectV2Info) => {
    const ctx = context()
    if (!ctx || busy()) return
    setBusy(true)
    setError(undefined)
    if (!isExpanded(project.id)) {
      toggle(project.id)
    }
    try {
      const session = await ctx.sdk.api.session.create(buildNewConversationInput(project))
      await refresh()
      openConversation(session)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  const toggleSeeAll = async (key: string, projectV2: string | null) => {
    if (full()[key]) {
      setFull((value) => {
        const next = { ...value }
        delete next[key]
        return next
      })
      return
    }
    if (loadingSeeAll()[key]) return
    setLoadingSeeAll((value) => ({ ...value, [key]: true }))
    try {
      const loaded = await loadAll(projectV2)
      setFull((value) => ({ ...value, [key]: loaded }))
      if (projectV2 === null) setUnassigned({ sessions: loaded, total: loaded.length })
      else
        setEntries((value) =>
          value.map((item) =>
            item.project.id === key ? { project: item.project, preview: { sessions: loaded, total: loaded.length } } : item,
          ),
        )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setLoadingSeeAll((value) => ({ ...value, [key]: false }))
    }
  }

  const closeDialog = () => {
    const open = dialog()
    const project = open && "project" in open ? open.project : undefined

    setDialog(undefined)
    setName("")
    setDialogRoots([])
    setDialogDefaultRoot(null)
    setDialogChecks([])
    setDialogLocation(undefined)
    setDialogError(undefined)

    // A menu-opened dialog has no live opener, so fall back to the project row that started it.
    if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus()
    else document.querySelector<HTMLElement>(`[data-project-row="${CSS.escape(project?.id ?? "")}"] button`)?.focus()
    dialogReturnFocus = undefined
  }

  // The menu hands focus back to its trigger after the dialog mounts, so claim it on the next frame.
  createEffect(() => {
    const open = dialog()

    if (!open) return

    requestAnimationFrame(() =>
      document.getElementById(open.mode === "edit" ? "edit-project-name" : "project-name")?.focus(),
    )
  })

  // Escape closes from anywhere, because focus often rests on the menu trigger that opened the dialog.
  createEffect(() => {
    if (!dialog()) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy()) return

      event.preventDefault()
      closeDialog()
    }

    document.addEventListener("keydown", onKeyDown)
    onCleanup(() => document.removeEventListener("keydown", onKeyDown))
  })

  const folderState = (directory: string) =>
    dialogChecks().find((check) => sameFolder(check.directory, directory))?.state

  /**
   * Availability is asked for once per opened dialog, in parallel, and against the project's own
   * location: probing must never boot a location for a folder the project does not own.
   */
  const checkFolders = async (directories: readonly string[]) => {
    const ctx = context()
    const locationDirectory = dialogLocation()
    if (!ctx || ctx.sdk.connection.status() !== "connected" || locationDirectory === undefined) return
    if (directories.length === 0) return
    const run = ++checksRun
    const probe = listingProbe((directory) =>
      ctx.sdk.api.file.list({ location: { directory: locationDirectory }, path: directory }),
    )
    const checks = await Promise.all(
      directories.map(async (directory): Promise<FolderCheck> => ({ directory, state: await probe(directory) })),
    )
    // Another project's dialog may have opened while these probes were running.
    if (run !== checksRun) return
    setDialogChecks(checks)
  }

  const openEditDialog = (project: ProjectV2Info) => {
    dialogReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    setName(project.name)
    setDialogRoots([...project.roots])
    setDialogDefaultRoot(project.defaultRoot ?? null)
    setDialogChecks([])
    setDialogLocation(project.roots[0])
    setDialogError(undefined)
    setDialog({ mode: "edit", project })
    void checkFolders(project.roots)
  }

  const handleReconnectFolder = (directory: string) => {
    const current = servers.visible[0]
    if (!current) return
    pickDirectory({
      server: current,
      title: language.t("project.folders.reconnect"),
      multiple: false,
      onSelect: (result) => {
        const chosen = ((Array.isArray(result) ? result[0] : result) ?? "").trim()
        if (!chosen) return
        if (!isAbsolutePath(chosen)) {
          setDialogError(language.t("project.folders.error.invalid"))
          return
        }
        if (dialogRoots().some((root) => !sameFolder(root, directory) && sameFolder(root, chosen))) {
          setDialogError(language.t("project.folders.error.duplicate"))
          return
        }
        // The row keeps its position and its primary marking, and the old path stays untouched on disk.
        const primary = dialogDefaultRoot() !== null && sameFolder(dialogDefaultRoot()!, directory)
        setDialogRoots((roots) => roots.map((root) => (sameFolder(root, directory) ? chosen : root)))
        if (primary) setDialogDefaultRoot(chosen)
        setDialogError(undefined)
        // The old answer described the old path, so the reconnected row stays unlabelled until the
        // next dialog open probes it against the saved project.
        setDialogChecks((checks) => checks.filter((check) => !sameFolder(check.directory, directory)))
      },
    })
  }

  const handleAddFolder = () => {
    const current = servers.visible[0]
    if (!current) return
    setDialogError(undefined)
    pickDirectory({
      server: current,
      title: language.t("project.folders.add"),
      multiple: false,
      onSelect: (result) => {
        if (!result) return
        const paths = (Array.isArray(result) ? result : [result]).map((v) => v.trim()).filter(Boolean)
        for (const dir of paths) {
          if (!isAbsolutePath(dir)) {
            setDialogError(language.t("project.folders.error.invalid"))
            return
          }
          if (dialogRoots().some((r) => sameFolder(r, dir))) {
            setDialogError(language.t("project.folders.error.duplicate"))
            return
          }
        }
        if (paths.length > 0) {
          setDialogRoots((prev) => [...prev, ...paths])
        }
      },
    })
  }

  const handleRemoveFolder = (directory: string) => {
    const target = dialogRoots().find((r) => sameFolder(r, directory))
    if (!target) return
    if (dialogDefaultRoot() !== null && sameFolder(dialogDefaultRoot()!, target)) {
      setDialogError(language.t("project.folders.error.primary"))
      return
    }
    setDialogError(undefined)
    setDialogRoots((prev) => prev.filter((r) => !sameFolder(r, directory)))
  }

  const savedDialogRoots = () => {
    const current = dialog()
    return current?.mode === "edit" ? current.project.roots : []
  }

  const handleRevealFolder = (directory: string) => {
    const reveal = platform.revealPath

    if (!reveal) return

    // A pending folder is a local path choice, not a saved association, so there is nothing authoritative to reveal.
    if (!revealable(directory, savedDialogRoots())) {
      setDialogError(language.t("project.folders.revealUnsaved"))

      return
    }

    void reveal(directory).then((revealed) => {
      if (revealed) return
      setDialogError(language.t("sidebar.project.revealFailed"))
    })
  }

  const submitDialog = async (event: SubmitEvent) => {
    event.preventDefault()
    const ctx = context()
    if (!ctx) return
    if (dialog()?.mode === "create") {
      const value = name().trim()
      if (!value) return
      setBusy(true)
      setError(undefined)
      try {
        const project = await ctx.sdk.api.project.projectV2.create({ name: value, roots: [], defaultRoot: null })
        closeDialog()
        await refresh()
        toggle(project.id)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
      } finally {
        setBusy(false)
      }
      return
    }
    const current = dialog()
    if (!current) return
    setBusy(true)
    setError(undefined)
    try {
      if (current.mode === "rename") {
        const value = name().trim()
        if (value && value !== current.project.name)
          await ctx.sdk.api.project.projectV2.update({ projectID: current.project.id, name: value })
      }
      if (current.mode === "edit") {
        const value = name().trim()
        if (!value) {
          setDialogError(language.t("project.folders.error.name"))
          setBusy(false)
          return
        }
        await ctx.sdk.api.project.projectV2.update({
          projectID: current.project.id,
          name: value,
          roots: [...dialogRoots()],
          defaultRoot: dialogDefaultRoot(),
        })
      }
      if (current.mode === "remove") {
        // Archiving unregisters the project without touching its files on disk.
        await ctx.sdk.api.project.projectV2.archive({ projectID: current.project.id })
      }
      closeDialog()
      await refresh()
      if (current.mode === "remove" && location.pathname.includes(current.project.id)) navigate("/")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  const copyText = (value: string) => {
    const write = platform.writeClipboardText
    if (write) return void write(value)
    void navigator.clipboard.writeText(value)
  }

  const openFolder = () => {
    const current = servers.visible[0]
    if (!current) return
    pickDirectory({
      server: current,
      title: language.t("sidebar.project.openFolder"),
      multiple: false,
      onSelect: (result) => void registerOpenedFolder((Array.isArray(result) ? result[0] : result) ?? undefined),
    })
  }

  const registerOpenedFolder = async (directory: string | undefined) => {
    if (!directory) return
    // An already-registered project only needs its conversations visible.
    const existing = entries().find(
      (item) => item.project.defaultRoot === directory || item.project.roots.includes(directory),
    )
    if (existing) {
      if (!isExpanded(existing.project.id)) toggle(existing.project.id)
      return
    }
    const ctx = context()
    if (!ctx) return
    setBusy(true)
    setError(undefined)
    try {
      const project = await ctx.sdk.api.project.projectV2.create({
        name: projectNameFromDirectory(directory),
        roots: [directory],
        defaultRoot: directory,
      })
      await refresh()
      toggle(project.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  const updateProject = (project: ProjectV2Info, input: { name?: string; isPinned?: boolean }) => {
    const ctx = context()
    if (!input.name && input.isPinned === undefined) return
    if (!ctx) return
    setBusy(true)
    setError(undefined)
    ctx.sdk.api.project.projectV2
      .update({ projectID: project.id, ...input })
      .then(refresh)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : language.t("common.requestFailed")))
      .finally(() => setBusy(false))
  }

  // The projects list and this menu share the settings project screen, so both use its surface.
  const openProjectSettings = (project: ProjectV2Info) => {
    const current = servers.visible[0]
    if (!current) return
    const directory = project.defaultRoot ?? project.roots[0]
    // A project with no folder has no project screen to address, so open the settings page its row's
    // preferences live on instead of swallowing the selection.
    if (!directory) {
      settingsSurface.open("general")
      return
    }
    settingsSurface.openProject({
      server: ServerConnection.key(current),
      project: directory,
      tab: "general",
    })
  }

  const startRenamingConversation = (session: SessionInfo) => {
    setEditingConversationID(session.id)
    setEditingConversationTitle(conversationTitle(session))
  }

  const saveRenamingConversation = async () => {
    const sessionID = editingConversationID()
    const newTitle = editingConversationTitle().trim()
    setEditingConversationID(undefined)
    if (!sessionID || !newTitle) return
    const ctx = context()
    if (!ctx) return
    try {
      await ctx.sdk.api.session.update({ sessionID, title: newTitle })
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    }
  }

  const deleteConversationConfirmed = async () => {
    const session = deletingSession()
    setDeletingSession(undefined)
    if (!session) return
    const ctx = context()
    if (!ctx) return
    setBusy(true)
    setError(undefined)
    try {
      await ctx.sdk.api.session.remove({ sessionID: session.id })
      await refresh()
      if (activeSessionID() === session.id) {
        navigate("/")
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  const conversationRow = (session: SessionInfo): JSX.Element => {
    const active = activeSessionID() === session.id
    const isEditing = () => editingConversationID() === session.id

    return (
      <div
        class={`group relative flex h-7 items-center rounded-md pe-1 ps-2 transition-colors duration-150 ${
          active ? "bg-v2-background-bg-accent/10 text-text-strong font-medium" : "text-text-base hover:bg-background-base"
        }`}
      >
        <Show when={active}>
          <span
            class="absolute inset-y-1 left-0 w-[3px] rounded-r bg-v2-background-bg-accent"
            aria-hidden="true"
          />
        </Show>
        <Show
          when={isEditing()}
          fallback={
            <button
              type="button"
              class={`flex min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-md text-left ${ROW_FOCUS}`}
              title={conversationTitle(session)}
              onClick={() => openConversation(session)}
            >
              <span class="flex size-3.5 shrink-0 items-center justify-center">
                <Icon
                  name="speech-bubble"
                  size="small"
                  class={active ? "text-v2-text-text-accent" : "text-icon-weak-base group-hover:text-text-muted"}
                />
              </span>
              <span
                class={`min-w-0 flex-1 truncate text-[13px] leading-tight ${
                  active ? "text-text-strong font-medium" : "text-text-base"
                }`}
              >
                {conversationTitle(session)}
              </span>
              <span
                class={`shrink-0 text-[11px] font-medium ${
                  active ? "text-v2-text-text-accent/80" : "text-text-muted/80"
                }`}
              >
                {relativeTime(session)}
              </span>
            </button>
          }
        >
          <div class="flex min-w-0 flex-1 items-center gap-1.5">
            <span class="size-2 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <input
              type="text"
              autofocus
              value={editingConversationTitle()}
              onInput={(e) => setEditingConversationTitle(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void saveRenamingConversation()
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  setEditingConversationID(undefined)
                }
              }}
              onBlur={() => void saveRenamingConversation()}
              class="h-6 min-w-0 flex-1 rounded border border-border-focus bg-background-base px-1.5 text-xs text-text-base outline-none"
            />
          </div>
        </Show>

        <Menu
          gutter={6}
          modal={false}
          placement="bottom-end"
          open={conversationMenuKey() === session.id}
          onOpenChange={(open) => setConversationMenuKey(open ? session.id : undefined)}
        >
          <Menu.Trigger
            class={`${ACTION_BUTTON} ${HOVER_REVEAL}`}
            aria-label={language.t("common.moreOptions")}
          >
            <Icon name="outline-dots" size="small" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content aria-label={conversationTitle(session)}>
              <Menu.Item onSelect={() => openConversation(session)}>
                <LucideIcon name="message-circle" style={{ color: CONVERSATION_ICON.open }} />
                <span>{language.t("sidebar.project.openConversation")}</span>
              </Menu.Item>
              <Menu.Item onSelect={() => startRenamingConversation(session)}>
                <LucideIcon name="pencil" style={{ color: CONVERSATION_ICON.rename }} />
                <span>{language.t("sidebar.project.renameConversation")}</span>
              </Menu.Item>
              <Menu.Item onSelect={() => copyText(conversationTitle(session))}>
                <LucideIcon name="copy" style={{ color: CONVERSATION_ICON.copy }} />
                <span>{language.t("sidebar.project.copyTitle")}</span>
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item
                onSelect={() => setDeletingSession(session)}
                class="text-text-feedback-error data-[highlighted]:bg-background-feedback-error"
              >
                <LucideIcon name="trash-2" style={{ color: CONVERSATION_ICON.delete }} />
                <span>{language.t("sidebar.project.deleteConversation")}</span>
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      </div>
    )
  }

  const seeAllToggle = (key: string, preview: Preview): JSX.Element => {
    const loaded = !!full()[key]
    return (
      <button
        type="button"
        class={SEE_ALL_BUTTON}
        aria-expanded={loaded}
        onClick={() => void toggleSeeAll(key, key === UNASSIGNED ? null : key)}
      >
        <Show when={loaded} fallback={language.t("sidebar.project.seeAll", { count: preview.total })}>
          {language.t("sidebar.project.showLess")}
        </Show>
      </button>
    )
  }

  const conversationListRows = (key: string, preview: Preview): JSX.Element => {
    const visible = list(key, preview).filter(matchesFilter)
    // The toggle carries "See all (N)" in the compact view and "Show less" once fully loaded.
    const expandable = !!full()[key] || preview.total > PREVIEW_LIMIT
    return (
      <>
        <For each={visible} fallback={<div class="px-2 py-1.5 text-xs text-text-weaker">{language.t("sidebar.project.noConversations")}</div>}>
          {(session) => conversationRow(session)}
        </For>
        <Show when={expandable}>{seeAllToggle(key, preview)}</Show>
      </>
    )
  }

  const projectRow = (entry: ProjectEntry): JSX.Element => {
    const project = entry.project
    const menuOpen = () => projectMenuKey() === project.id
    return (
      <div class="mb-1">
        <div
          data-project-row={project.id}
          class={`group flex h-8 items-center gap-0.5 rounded-md pe-1 ps-1.5 transition-all duration-150 ${
            location.pathname.includes(project.id)
              ? "bg-accent-soft/70 dark:bg-accent-soft/20 border-l-2 border-accent text-text-strong font-semibold shadow-2xs"
              : "border-l-2 border-transparent hover:bg-background-base text-text-strong"
          }`}
          onContextMenu={(event) => {
            event.preventDefault()
            setProjectMenuKey(project.id)
          }}
        >
          <button
            type="button"
            class={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md text-left ${ROW_FOCUS}`}
            aria-expanded={isExpanded(project.id)}
            aria-label={language.t(isExpanded(project.id) ? "sidebar.project.collapse" : "sidebar.project.expand", {
              project: project.name,
            })}
            title={project.name}
            onClick={() => toggle(project.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" && !isExpanded(project.id)) toggle(project.id)
              if (event.key === "ArrowLeft" && isExpanded(project.id)) toggle(project.id)
            }}
          >
            <Icon
              name="chevron-down"
              size="small"
              class={`shrink-0 text-text-muted transition-transform duration-150 ${isExpanded(project.id) ? "" : "-rotate-90"}`}
              aria-hidden="true"
            />
            <Icon name="folder" size="small" class="shrink-0 text-accent" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-[13px] font-semibold text-text-strong tracking-tight">{project.name}</span>
          </button>
          <Menu gutter={6} modal={false} placement="bottom-end" open={menuOpen()} onOpenChange={(open) => setProjectMenuKey(open ? project.id : undefined)}>
            <Menu.Trigger class={`${ACTION_BUTTON} ${HOVER_REVEAL}`} aria-label={language.t("common.moreOptions")}>
              <Icon name="outline-dots" size="small" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content aria-label={project.name}>
                <Menu.Item onSelect={() => void newConversation(project)}>
                  <span class="flex items-center gap-2">
                    <LucideIcon name="message-square-plus" size={14} class="shrink-0 text-text-weaker" />
                    <span>{language.t("sidebar.project.newConversation")}</span>
                  </span>
                </Menu.Item>
                <Menu.Item onSelect={() => openEditDialog(project)}>
                  <span class="flex items-center gap-2">
                    <LucideIcon name="folder-pen" size={14} class="shrink-0 text-text-weaker" />
                    <span>{language.t("sidebar.project.edit")}</span>
                  </span>
                </Menu.Item>
                <Menu.Item onSelect={() => openProjectSettings(project)}>
                  <span class="flex items-center gap-2">
                    <LucideIcon name="settings" size={14} class="shrink-0 text-text-weaker" />
                    <span>{language.t("sidebar.project.settings")}</span>
                  </span>
                </Menu.Item>
                <Menu.Item onSelect={() => updateProject(project, { isPinned: !project.isPinned })}>
                  <span class="flex items-center gap-2">
                    <LucideIcon name={project.isPinned ? "pin-off" : "pin"} size={14} class="shrink-0 text-text-weaker" />
                    <span>{project.isPinned ? language.t("sidebar.project.unpin") : language.t("sidebar.project.pin")}</span>
                  </span>
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item
                  onSelect={() => (setName(project.name), setDialog({ mode: "remove", project }))}
                  class="data-[highlighted]:bg-background-feedback-error data-[highlighted]:text-text-feedback-error"
                >
                  <span class="flex items-center gap-2">
                    <LucideIcon name="trash-2" size={14} class="shrink-0" />
                    <span>{language.t("sidebar.project.remove")}</span>
                  </span>
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
          <Tooltip placement="bottom" value={language.t("sidebar.project.newConversationIn", { project: project.name })}>
            <IconButton
              variant="ghost-muted"
              size="small"
              icon={<Icon name="plus" />}
              class={HOVER_REVEAL}
              aria-label={language.t("sidebar.project.newConversationIn", { project: project.name })}
              disabled={busy()}
              onClick={() => void newConversation(project)}
            />
          </Tooltip>
        </div>
        <Show when={isExpanded(project.id)}>
          <div class="ms-5 flex flex-col gap-0.5 border-l border-border-weak-base/40 ps-1.5 pt-0.5">{conversationListRows(project.id, entry.preview)}</div>
        </Show>
      </div>
    )
  }

  const pinnedFirst = createMemo(() => {
    const values = entries()
    return [...values].sort((a, b) => Number(b.project.isPinned) - Number(a.project.isPinned))
  })

  const createProject = () => {
    sidebarCollapse.set(false)
    dialogReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    setName("")
    setDialog({ mode: "create" })
  }

  const rail = (
    <div class="flex h-full min-h-0 flex-col items-center gap-1 px-2 py-2">
      <Tooltip placement="right" value={language.t("sidebar.toggle")}>
        <button
          type="button"
          class="flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-background-base focus-visible:outline-2 focus-visible:outline-border-focus"
          aria-label={language.t("sidebar.toggle")}
          onClick={() => sidebarCollapse.set(false)}
        >
          <BrandLockup variant="icon" imageClass="size-7" label="" />
        </button>
      </Tooltip>

      <Tooltip placement="right" value={language.t("sidebar.project.createTitle")}>
        <IconButton
          variant="ghost-muted"
          size="small"
          icon={<Icon name="plus" />}
          aria-label={language.t("sidebar.project.createTitle")}
          onClick={createProject}
        />
      </Tooltip>

      <div class="my-1 h-px w-6 shrink-0 bg-border-weak-base" aria-hidden="true" />

      <div class="flex w-full min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto">
        <For each={pinnedFirst()}>
          {(entry) => (
            <Tooltip placement="right" value={entry.project.name}>
              <button
                type="button"
                class="flex size-9 shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-background-base hover:text-text-strong focus-visible:outline-2 focus-visible:outline-border-focus"
                classList={{ "bg-accent-soft/70 text-accent": location.pathname.includes(entry.project.id) }}
                aria-label={entry.project.name}
                onClick={() => {
                  sidebarCollapse.set(false)
                  if (!isExpanded(entry.project.id)) toggle(entry.project.id)
                }}
              >
                <Icon name="folder" class="size-4" />
              </button>
            </Tooltip>
          )}
        </For>
      </div>

      <div class="my-1 h-px w-6 shrink-0 bg-border-weak-base" aria-hidden="true" />

      <Tooltip placement="right" value={language.t("sidebar.settings")}>
        <IconButton
          variant="ghost-muted"
          size="small"
          icon={<Icon name="settings-gear" />}
          aria-label={language.t("sidebar.settings")}
          onClick={() => openSettings()}
        />
      </Tooltip>
    </div>
  )

  return (
    <aside
      data-component="projects-sidebar"
      class={`flex h-full shrink-0 flex-col border-r border-border-weak-base bg-background-stronger transition-all duration-200 ease-in-out text-text-base ${
        sidebarCollapse.collapsed() ? "w-[68px] p-0" : "w-[308px] px-2.5 pb-2 pt-1"
      }`}
    >
      <Show when={!sidebarCollapse.collapsed()} fallback={rail}>
      <div class="flex h-12 shrink-0 items-center gap-2.5 px-2 select-none">
        <BrandLockup variant="icon" imageClass="size-7" label="" />
        <span class="text-base font-bold tracking-tight text-text-strong">OpenBots</span>
      </div>
      <div class="flex h-8 shrink-0 items-center justify-between gap-1 px-2">
        <span class="text-[13px] font-semibold tracking-tight text-text-strong">
          {language.t("sidebar.project.title")}
        </span>
        <Menu gutter={6} modal={false} placement="bottom-end">
          <Menu.Trigger
            as={IconButton}
            variant="ghost-muted"
            size="small"
            icon={<Icon name="plus" />}
            aria-label={language.t("sidebar.project.createTitle")}
          />
          <Menu.Portal>
            <Menu.Content aria-label={language.t("sidebar.project.createTitle")}>
              <Menu.Item onSelect={createProject}>{language.t("sidebar.project.newProject")}</Menu.Item>
              <Menu.Item onSelect={openFolder}>{language.t("sidebar.project.openFolder")}</Menu.Item>
              <Menu.Item onSelect={() => navigate("/new-session")}>{language.t("command.session.new")}</Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      </div>
      <Show when={filterOpen()}>
        <div class="px-1 pb-1">
          <input
            type="search"
            autofocus
            value={filter()}
            onInput={(event) => setFilter(event.currentTarget.value)}
            onKeyDown={(event) => event.key === "Escape" && setFilterOpen(false)}
            placeholder={language.t("sidebar.project.filterPlaceholder")}
            aria-label={language.t("sidebar.project.filterPlaceholder")}
            class="h-7 w-full rounded-md border border-border-base bg-background-base px-2 text-sm text-text-base outline-none placeholder:text-text-weaker focus:border-border-focus"
          />
        </div>
      </Show>
      <nav class="min-h-0 flex-1 overflow-y-auto" aria-label={language.t("sidebar.project.title")}>
        <For each={pinnedFirst()}>{(entry: ProjectEntry) => projectRow(entry)}</For>
        <Show when={unassigned().sessions.length > 0}>
          <div class="mt-4 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            {language.t("sidebar.project.unassigned")}
          </div>
          <div class="flex flex-col gap-0.5">{conversationListRows(UNASSIGNED, unassigned())}</div>
        </Show>
        <Show when={entries().length === 0 && unassigned().sessions.length === 0}>
          <div class="px-2 py-4 text-xs text-text-weaker">{language.t("sidebar.project.empty")}</div>
        </Show>
      </nav>
      <Show when={error()}>{(message) => <div class="mt-1 rounded-md bg-background-feedback-error px-2 py-1.5 text-xs text-text-feedback-error">{message()}</div>}</Show>
      <Show when={dialog()}>
        {(currentAccessor) => {
          const current = currentAccessor()
          const isEdit = () => current.mode === "edit"
          const isClean = () => {
            if (current.mode !== "edit") return false
            const originalProject = current.project
            return (
              name().trim() === originalProject.name.trim() &&
              sameRoots(dialogRoots(), originalProject.roots) &&
              ((dialogDefaultRoot() === null && originalProject.defaultRoot === null) ||
                (dialogDefaultRoot() !== null &&
                  originalProject.defaultRoot !== null &&
                  sameFolder(dialogDefaultRoot()!, originalProject.defaultRoot!)))
            )
          }

          return (
            <Portal>
              <div
                class="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs"
                role="presentation"
                onMouseDown={(event) => event.currentTarget === event.target && closeDialog()}
              >
                <form
                  class={`rounded-xl border border-border-base bg-background-strong p-6 shadow-xl ${
                    isEdit() ? "w-[430px] max-w-[calc(100vw-32px)] max-h-[85vh] flex flex-col" : "w-[420px]"
                  }`}
                  onSubmit={submitDialog}
                  role="dialog"
                  aria-modal="true"
                  aria-label={dialogTitle(current.mode)}
                >
                  <div class="flex items-center justify-between gap-3">
                    <div class="flex items-center gap-2">
                      <Show when={isEdit()}>
                        <div class="flex size-5 shrink-0 items-center justify-center">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" class="shrink-0">
                            <path
                              d="M2.5 5.5C2.5 4.39543 3.39543 3.5 4.5 3.5H9.17157C9.70201 3.5 10.2107 3.71071 10.5858 4.08579L12.4142 5.91421C12.7893 6.28929 13.298 6.5 13.8284 6.5H19.5C20.6046 6.5 21.5 7.39543 21.5 8.5V11"
                              stroke="#3B82F6"
                              stroke-width="1.75"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                            <path
                              d="M2.5 9.5V18.5C2.5 19.6046 3.39543 20.5 4.5 20.5H11"
                              stroke="#3B82F6"
                              stroke-width="1.75"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                            <path
                              d="M13.5 20.5L21.5 12.5L18.5 9.5L10.5 17.5V20.5H13.5Z"
                              fill="#8B5CF6"
                              stroke="#7C3AED"
                              stroke-width="1.5"
                              stroke-linejoin="round"
                            />
                            <path
                              d="M17 11L20 14"
                              stroke="#DDD6FE"
                              stroke-width="1.25"
                              stroke-linecap="round"
                            />
                          </svg>
                        </div>
                      </Show>
                      <h2 class="text-base font-semibold leading-tight text-text-strong">{dialogTitle(current.mode)}</h2>
                    </div>
                    <button
                      type="button"
                      class="flex size-8 shrink-0 items-center justify-center rounded-md text-text-base transition-colors hover:bg-surface-base hover:text-text-strong focus-visible:outline-2 focus-visible:outline-border-focus"
                      aria-label={language.t("common.close")}
                      onClick={closeDialog}
                    >
                      <Icon name="close" size="small" class="size-4" />
                    </button>
                  </div>

                  <Show when={current.mode === "remove" ? current : undefined}>
                    {(removeAccessor) => (
                      <p class="mt-2 text-sm text-text-weak">
                        {language.t("sidebar.project.removeHint", { project: removeAccessor().project.name })}
                      </p>
                    )}
                  </Show>

                  <Show when={current.mode === "create" || current.mode === "rename" ? current : undefined}>
                    {(editableAccessor) => (
                      <>
                        <Show when={editableAccessor().mode === "create"}>
                          <p class="mt-1 text-sm text-text-weak">{language.t("sidebar.project.createHint")}</p>
                        </Show>
                        <label class="mt-4 block text-[13px] font-medium text-text-weak mb-1.5" for="project-name">
                          {language.t("sidebar.project.nameLabel")}
                        </label>
                        <input
                          id="project-name"
                          autofocus
                          value={name()}
                          onInput={(event) => setName(event.currentTarget.value)}
                          class="h-10 w-full rounded-lg border border-border-base bg-background-base px-3 text-sm text-text-strong placeholder:text-text-weaker outline-none transition-colors focus:border-border-focus focus:ring-1 focus:ring-border-focus"
                        />
                      </>
                    )}
                  </Show>

                  <Show when={current.mode === "edit" ? current : undefined}>
                    {(_) => (
                      <div class="mt-5 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
                        <div class="flex flex-col gap-2">
                          <label class="text-xs font-medium text-text-base" for="edit-project-name">
                            {language.t("sidebar.project.nameLabel")}
                          </label>
                          <input
                            id="edit-project-name"
                            autofocus
                            value={name()}
                            onInput={(event) => setName(event.currentTarget.value)}
                            class="h-10 w-full rounded-lg border border-border-base bg-surface-raised-stronger px-3 text-sm text-text-strong outline-none transition-colors placeholder:text-text-weaker focus:border-border-focus focus:ring-2 focus:ring-border-focus/30"
                          />
                        </div>

                        <div class="flex flex-col gap-1.5">
                          <div class="flex items-center justify-between gap-3">
                            <span class="text-[13px] font-medium text-text-base">
                              {language.t("project.folders.title")}
                            </span>
                            <button
                              type="button"
                              class="flex h-7 items-center gap-1.5 rounded-md border border-border-base px-2.5 text-xs font-medium text-text-base transition-colors hover:bg-surface-base hover:text-text-strong focus-visible:outline-2 focus-visible:outline-border-focus"
                              onClick={handleAddFolder}
                            >
                              <Icon name="plus" size="small" class="size-3" />
                              <span>{language.t("project.folders.add")}</span>
                            </button>
                          </div>

                          <ul role="list" class="flex max-h-48 flex-col overflow-y-auto">
                            <For each={dialogRoots()}>
                              {(directory) => {
                                const isPrimary = () =>
                                  dialogDefaultRoot() !== null && sameFolder(dialogDefaultRoot()!, directory)
                                const folderName = () => getFilename(directory) || directory
                                const canReveal = () => revealable(directory, savedDialogRoots())
                                const revealText = () => (canReveal() ? revealLabel() : language.t("project.folders.revealUnsaved"))

                                return (
                                  <li class="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs transition-colors hover:bg-surface-base">
                                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" class="shrink-0 size-4" aria-hidden="true">
                                      <path
                                        d="M2.5 5C2.5 3.89543 3.39543 3 4.5 3H8.17157C8.70201 3 9.21071 3.21071 9.58579 3.58579L10.9142 4.91421C11.2893 5.28929 11.798 5.5 12.3284 5.5H15.5C16.6046 5.5 17.5 6.39543 17.5 7.5V14.5C17.5 15.6046 16.6046 16.5 15.5 16.5H4.5C3.39543 16.5 2.5 15.6046 2.5 14.5V5Z"
                                        fill="#F59E0B"
                                      />
                                    </svg>
                                    <div class="flex min-w-0 flex-1 flex-col">
                                      <span class="truncate text-[13px] font-medium text-text-strong">{folderName()}</span>
                                      <span class="truncate font-mono text-[11px] text-text-base" title={directory}>
                                        {directory}
                                      </span>
                                    </div>
                                    <Show when={folderState(directory) === "missing" || folderState(directory) === "unavailable"}>
                                      <span class="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--v2-state-fg-warning)]">
                                        <Icon name="outline-hexagonal-warning" size="small" class="size-3" />
                                        <span>{language.t("project.folders.folderUnavailable")}</span>
                                      </span>
                                      <Tooltip placement="bottom" value={language.t("project.folders.reconnect")}>
                                        <IconButton
                                          variant="ghost-muted"
                                          size="small"
                                          icon={<Icon name="refresh" />}
                                          aria-label={language.t("project.folders.reconnect")}
                                          onClick={() => handleReconnectFolder(directory)}
                                        />
                                      </Tooltip>
                                    </Show>
                                    <Show when={isPrimary()}>
                                      <span class="flex items-center gap-1 rounded bg-background-selected px-1.5 py-0.5 text-[10px] font-semibold text-text-strong uppercase tracking-wider shrink-0">
                                        <Icon name="lock" size="small" class="size-3" />
                                        <span>{language.t("project.folders.primary")}</span>
                                      </span>
                                    </Show>
                                    <Tooltip placement="bottom" value={revealText()}>
                                      <IconButton
                                        variant="ghost-muted"
                                        size="small"
                                        icon={<Icon name="open-file" />}
                                        aria-label={revealText()}
                                        disabled={!canReveal()}
                                        onClick={() => handleRevealFolder(directory)}
                                      />
                                    </Tooltip>
                                    <Show when={!isPrimary()}>
                                      <Tooltip
                                        placement="bottom"
                                        value={language.t("project.folders.remove", { name: folderName() })}
                                      >
                                        <IconButton
                                          variant="ghost"
                                          size="small"
                                          icon={<Icon name="close" />}
                                          aria-label={language.t("project.folders.remove", { name: folderName() })}
                                          onClick={() => handleRemoveFolder(directory)}
                                        />
                                      </Tooltip>
                                    </Show>
                                  </li>
                                )
                              }}
                            </For>
                            <Show when={dialogRoots().length === 0}>
                              <li class="flex items-center gap-2 px-1.5 py-2.5 text-[13px] text-text-base">
                                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" class="size-4 shrink-0" aria-hidden="true">
                                  <path
                                    d="M2.5 5C2.5 3.89543 3.39543 3 4.5 3H8.17157C8.70201 3 9.21071 3.21071 9.58579 3.58579L10.9142 4.91421C11.2893 5.28929 11.798 5.5 12.3284 5.5H15.5C16.6046 5.5 17.5 6.39543 17.5 7.5V14.5C17.5 15.6046 16.6046 16.5 15.5 16.5H4.5C3.39543 16.5 2.5 15.6046 2.5 14.5V5Z"
                                    fill="#F59E0B"
                                  />
                                </svg>
                                <span>{language.t("project.folders.empty")}</span>
                              </li>
                            </Show>
                          </ul>
                        </div>

                        <Show when={dialogError()}>
                          {(msg) => (
                            <div role="alert" class="rounded-md bg-background-feedback-error px-2.5 py-1.5 text-xs text-text-feedback-error">
                              {msg()}
                            </div>
                          )}
                        </Show>
                      </div>
                    )}
                  </Show>

                  <div class="mt-5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      class="h-10 rounded-lg px-4 text-sm font-medium text-text-base transition-colors hover:bg-surface-base hover:text-text-strong focus-visible:outline-2 focus-visible:outline-border-focus"
                      onClick={closeDialog}
                    >
                      {language.t("common.cancel")}
                    </button>
                    <button
                      type="submit"
                      disabled={busy() || (current.mode !== "remove" && !name().trim()) || isClean()}
                      class={`flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-border-focus disabled:pointer-events-none disabled:bg-surface-base disabled:text-text-base ${
                        current.mode === "remove"
                          ? "bg-background-feedback-error text-text-feedback-error enabled:hover:opacity-90"
                          : "bg-v2-background-bg-accent text-[var(--ob-primary-text)] enabled:hover:bg-[var(--ob-primary-hover)]"
                      }`}
                    >
                      <Show when={busy()}>
                        <Spinner class="size-3.5" />
                      </Show>
                      {dialogAction(current.mode)}
                    </button>
                  </div>
                </form>
              </div>
            </Portal>
          )
        }}
      </Show>
      {/* Settings Navigation Footer */}
      <div class="mt-auto shrink-0 border-t border-border-weak-base/60 pt-2 px-1">
        <button
          type="button"
          onClick={() => openSettings()}
          class="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-text-muted hover:bg-background-base hover:text-text-strong transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-border-focus"
          aria-label={language.t("sidebar.settings")}
        >
          <Icon name="settings-gear" size="small" class="size-4 shrink-0" />
          <span class="font-medium text-[13px]">{language.t("sidebar.settings")}</span>
        </button>
      </div>
      </Show>

      {/* Delete Conversation Confirmation Dialog */}
      <Show when={deletingSession()} keyed>
        {(session) => (
          <div
            class="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs"
            role="presentation"
            onMouseDown={(e) => e.currentTarget === e.target && setDeletingSession(undefined)}
          >
            <OpenBotsDialog
              type="delete"
              title={language.t("sidebar.project.deleteConfirm", { title: conversationTitle(session) })}
              description="This will permanently delete this conversation and its entire history. This action cannot be undone."
              details="All messages, attachments, and related data will be permanently removed."
              confirmLabel={language.t("sidebar.project.deleteConversation")}
              cancelLabel={language.t("common.cancel")}
              isLoading={busy()}
              onConfirm={() => void deleteConversationConfirmed()}
              onCancel={() => setDeletingSession(undefined)}
            />
          </div>
        )}
      </Show>
    </aside>
  )
}
