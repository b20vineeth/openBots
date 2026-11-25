import { Button } from "@openbots/ui/button"
import { ConfirmDialog, GlobalDialog } from "@openbots/ui/global-dialog"
import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { Tooltip } from "@openbots/ui/tooltip"
import { usePlatform } from "@/runtime/platform/platform"
import { ProjectFolderRequiredDialog, useProjectFolderConfiguration } from "./workspace-dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import { showToast } from "@/shell/notifications/toast"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { useSidebarCollapse } from "./collapse-context"
import { useSettingsSurface } from "@/settings/surface"
import { useTabs } from "@/shell/tabs/tabs"
import { LucideIcon } from "@/settings/icons"
import { getRelativeTime } from "@/shell/time"
import { sameFolder, isAbsolutePath, revealable, sameRoots, type FolderCheck } from "@/settings/workspaces/project-folders"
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
import { topLevelSessionQuery } from "./top-level-sessions"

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

const ROW_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-border-focus"
const HOVER_REVEAL =
  "opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"

export function ProjectFirstSidebar() {
  const global = useGlobal()
  const servers = useServers()
  const location = useLocation()
  const navigate = useNavigate()
  const language = useLanguage()
  const platform = usePlatform()
  const pickDirectory = useDirectoryPicker()
  const sidebarCollapse = useSidebarCollapse()
  const settingsSurface = useSettingsSurface()
  const tabs = useTabs()
  const [entries, setEntries] = createSignal<ProjectEntry[]>([])
  const [loading, setLoading] = createSignal(true)
  const [unassigned, setUnassigned] = createSignal<Preview>({ sessions: [], total: 0 })
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>(readSidebarMap(PROJECT_EXPANDED_KEY))
  /** Full per-project conversation lists loaded behind "See all", kept until "Show less". */
  const [full, setFull] = createSignal<Record<string, SessionInfo[]>>({})
  const [loadingSeeAll, setLoadingSeeAll] = createSignal<Record<string, boolean>>({})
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
  // A search that matches nothing says so, instead of leaving a list that looks like it is still loading.
  const noResults = () =>
    filter().trim().length > 0 &&
    entries().every((entry) => list(entry.project.id, entry.preview).filter(matchesFilter).length === 0) &&
    unassigned().sessions.filter(matchesFilter).length === 0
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
    // The sidebar lists conversations, not runtimes: an agent delegation's child session belongs to
    // its parent and must never appear here as its own top-level conversation.
    return ctx.sdk.api.session.list(
      topLevelSessionQuery({
        projectV2,
        archived: false,
        order: "desc" as const,
        search: search(),
        limit,
        cursor,
      }),
    )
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
    } finally {
      setLoading(false)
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

  // A project the user just created or opened should reveal its conversations instead of inheriting
  // a collapsed preference from an earlier project with the same ID.
  const ensureExpanded = (projectID: string) => {
    if (!isExpanded(projectID)) toggle(projectID)
  }

  /** The project that owns the open conversation, from its loaded record or the previews on screen. */
  const activeProjectID = createMemo(() => {
    const sessionID = activeSessionID()
    if (!sessionID) return undefined
    const loaded = context()?.data.session.get(sessionID)?.projectV2ID
    if (loaded) return loaded
    return entries().find((item) => item.preview.sessions.some((session) => session.id === sessionID))?.project.id
  })

  // Opening a conversation reveals the project it belongs to, including from a deep link or after a
  // restart. The result is stored like a manual toggle, so collapsing that project again holds.
  createEffect(
    on(activeProjectID, (projectID) => {
      if (projectID) ensureExpanded(projectID)
    }),
  )

  const openConversation = (session: SessionInfo) => {
    const key = serverKey()
    if (!key) return
    navigate(sessionHref(key, session.id))
  }

  const [folderRequired, setFolderRequired] = createSignal<ProjectV2Info>()

  const send = async (
    project: ProjectV2Info,
    input: { projectV2ID: string; location: { directory: string } },
  ) => {
    const ctx = context()
    if (!ctx || busy()) return
    setBusy(true)
    setError(undefined)
    ensureExpanded(project.id)
    try {
      const session = await ctx.sdk.api.session.create(input)
      await refresh()
      openConversation(session)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  const newConversation = async (project: ProjectV2Info) => {
    const ctx = context()
    if (!ctx || busy()) return
    const input = buildNewConversationInput(project)
    // A chat cannot guess its directory. Without an unambiguous project folder, ask for one before
    // anything is created; the project record stays the only place a folder is stored.
    if (input === undefined) {
      setError(undefined)
      setFolderRequired(project)
      return
    }
    await send(project, input)
  }

  /** Re-reads the project after its folder is saved so the chat uses the resolver's own answer. */
  const resumeConversation = async (projectID: string) => {
    setFolderRequired(undefined)
    const ctx = context()
    if (!ctx) return
    try {
      const updated = await ctx.sdk.api.project.projectV2.get({ projectID })
      const input = buildNewConversationInput(updated)
      if (input === undefined) {
        setError(language.t("project.workspaceRequired.stillMissing"))
        return
      }
      await send(updated, input)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    }
  }

  const folderConfiguration = useProjectFolderConfiguration({
    project: folderRequired,
    server: () => servers.visible[0],
    save: async (update) => {
      const ctx = context()
      if (!ctx) throw new Error(language.t("common.requestFailed"))
      await ctx.sdk.api.project.projectV2.update(update)
    },
    onConfigured: (projectID) => void resumeConversation(projectID),
  })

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
        ensureExpanded(project.id)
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
        await closeRemovedProjectTabs(ctx, current.project.id)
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

  /**
   * Closes the removed project's session tabs. Their conversations stay on disk, but a tab left bound to
   * an unregistered project would keep showing that project and its workspace path in the chat header.
   */
  const closeRemovedProjectTabs = async (
    ctx: NonNullable<ReturnType<typeof context>>,
    projectID: string,
  ) => {
    const key = serverKey()

    if (!key) return

    const open = tabs.store.flatMap((tab) => (tab.type === "session" && tab.server === key ? [tab] : []))

    const owned = await Promise.all(
      [...new Set(open.map((tab) => tab.sessionId))].map(async (sessionID) => {
        const info = await ctx.sdk.api.session.get({ sessionID }).catch(() => undefined)

        return info?.projectV2ID === projectID ? sessionID : undefined
      }),
    )

    owned
      .flatMap((sessionID) => (sessionID ? [sessionID] : []))
      .forEach((sessionID) => tabs.removeSessionTab({ server: key, sessionId: sessionID }))
  }

  const copyText = (value: string) => {
    const copied = platform.writeClipboardText?.(value) ?? navigator.clipboard.writeText(value)
    void copied.then(
      () => showToast(language.t("common.copied")),
      () => showToast(language.t("common.requestFailed")),
    )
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
      ensureExpanded(existing.project.id)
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
      ensureExpanded(project.id)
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
    // The project's own ID addresses its screen, so a project that has no source folder yet opens the
    // screen too instead of landing somewhere else.
    settingsSurface.openProject({
      server: ServerConnection.key(current),
      project: project.defaultRoot ?? project.roots[0] ?? "",
      projectID: project.id,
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
        data-session-id={session.id}
        class={`group relative flex h-8 items-center rounded-[6px] pe-1 ps-2.5 transition-colors duration-150 ${
          active
            ? "bg-[var(--ob-nav-active)] text-[var(--ob-nav-active-text)] font-medium"
            : "text-[var(--ob-nav-text-secondary)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"
        }`}
      >
        <Show when={active}>
          <span
            class="absolute inset-y-[7px] left-0 w-[2px] rounded-r bg-[var(--ob-nav-brand)]"
            aria-hidden="true"
          />
        </Show>
        <Show
          when={isEditing()}
          fallback={
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              class={`flex min-w-0 flex-1 cursor-default items-center gap-2 rounded-[5px] text-left ${ROW_FOCUS}`}
              title={conversationTitle(session)}
              onClick={() => openConversation(session)}
            >
              <span class="flex size-3.5 shrink-0 items-center justify-center">
                <Icon
                  name="speech-bubble"
                  size="small"
                  class={
                    active
                      ? "text-[var(--ob-nav-brand)]"
                      : "text-[var(--ob-nav-icon)] group-hover:text-[var(--ob-nav-text)]"
                  }
                />
              </span>
              <span
                class={`min-w-0 flex-1 truncate text-[length:var(--ob-menu-font-size,13px)] leading-tight ${
                  active ? "text-[var(--ob-nav-active-text)] font-medium" : "text-[var(--ob-nav-text)]"
                }`}
              >
                {conversationTitle(session)}
              </span>
              <span
                class={`shrink-0 text-[10.5px] tabular-nums ${
                  active ? "text-[var(--ob-nav-active-text)] opacity-80" : "text-[var(--ob-nav-text-muted)]"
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
            as={IconButton}
            variant="ghost-muted"
            size="small"
            icon={<Icon name="outline-dots" size="small" />}
            class={HOVER_REVEAL}
            aria-label={language.t("common.moreOptions")}
          />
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
      <Button
        variant="link"
        size="small"
        class="justify-start px-2"
        aria-expanded={loaded}
        onClick={() => void toggleSeeAll(key, key === UNASSIGNED ? null : key)}
      >
        <Show when={loaded} fallback={language.t("sidebar.project.showMore")}>
          {language.t("sidebar.project.showLess")}
        </Show>
      </Button>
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
          class={`group relative flex h-8 items-center gap-0.5 rounded-[6px] pe-1 ps-2 transition-colors duration-150 ${
            location.pathname.includes(project.id)
              ? "bg-[var(--ob-nav-active)] text-[var(--ob-nav-active-text)]"
              : "text-[var(--ob-nav-text-secondary)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"
          }`}
          onContextMenu={(event) => {
            event.preventDefault()
            setProjectMenuKey(project.id)
          }}
        >
          <Show when={location.pathname.includes(project.id)}>
            <span
              class="absolute inset-y-[6px] start-0 w-[2px] rounded-full bg-[var(--ob-nav-brand)]"
              aria-hidden="true"
            />
          </Show>
          <button
            type="button"
            class={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[5px] text-left ${ROW_FOCUS}`}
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
              name={isExpanded(project.id) ? "chevron-down" : "chevron-right"}
              size="small"
              class="shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <Icon
              name={isExpanded(project.id) ? "folder-open" : "folder"}
              size="small"
              class="shrink-0 text-[var(--ob-nav-brand)]"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate text-[13px] leading-[var(--line-height-compact)] text-[var(--ob-nav-text)]">
              {project.name}
            </span>
          </button>
          <Menu gutter={6} modal={false} placement="bottom-end" open={menuOpen()} onOpenChange={(open) => setProjectMenuKey(open ? project.id : undefined)}>
            <Menu.Trigger
              as={IconButton}
              variant="ghost-muted"
              size="small"
              icon={<Icon name="outline-dots" size="small" />}
              class={HOVER_REVEAL}
              aria-label={language.t("common.moreOptions")}
            />
            <Menu.Portal>
              <Menu.Content aria-label={project.name}>
                <Menu.Item onSelect={() => void newConversation(project)}>
                  <span class="flex items-center gap-2">
                    <LucideIcon name="message-square-plus" size={14} class="shrink-0 text-text-weaker" />
                    <span>{language.t("sidebar.project.newConversation")}</span>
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
          <div class="ms-4 flex flex-col gap-px border-l border-border-weak-base/50 ps-2 pt-0.5">{conversationListRows(project.id, entry.preview)}</div>
        </Show>
      </div>
    )
  }

  const pinnedProjects = createMemo(() => entries().filter((entry) => entry.project.isPinned))
  const unpinnedProjects = createMemo(() => entries().filter((entry) => !entry.project.isPinned))


  const createProject = () => {
    sidebarCollapse.set(false)
    dialogReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    setName("")
    setDialog({ mode: "create" })
  }

  const emptyProjects = (): JSX.Element => (
    <div
      data-slot="sidebar-empty"
      class="flex min-h-0 flex-1 flex-col items-center justify-center px-3 pb-6 text-center"
    >
      <div
        class="flex size-[76px] shrink-0 items-center justify-center rounded-full bg-[var(--ob-nav-active)] text-[var(--ob-nav-brand)]"
        aria-hidden="true"
      >
        <LucideIcon name="folder" size={36} />
      </div>
      <h2 class="mt-5 text-[16px] font-semibold leading-6 text-[var(--ob-nav-text)]">
        {language.t("settings.projects.empty.title")}
      </h2>
      <p class="mt-2 max-w-[218px] text-[12.5px] leading-[18px] text-[var(--ob-nav-text-secondary)]">
        {language.t("sidebar.project.empty")}
      </p>
      <div class="mt-6 flex w-full flex-col gap-2">
        <button
          type="button"
          onClick={createProject}
          class="flex h-10 w-full items-center justify-center gap-2 rounded-[9px] bg-[var(--ob-primary)] px-3 text-[13px] font-semibold text-[var(--ob-primary-text)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
        >
          <Icon name="plus" />
          {language.t("sidebar.project.newProject")}
        </button>
        <button
          type="button"
          onClick={openFolder}
          class="flex h-10 w-full items-center justify-center gap-2 rounded-[9px] border border-[var(--ob-nav-divider)] bg-transparent px-3 text-[13px] font-medium text-[var(--ob-nav-text)] transition-colors hover:bg-[var(--ob-nav-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
        >
          <LucideIcon name="folder" size={16} />
          {language.t("sidebar.project.openFolder")}
        </button>
      </div>
    </div>
  )

  const sidebarLoading = (): JSX.Element => (
    <div data-slot="sidebar-loading" class="flex min-h-0 flex-1 flex-col gap-2 px-2 pt-2" aria-hidden="true">
      <div class="h-9 animate-pulse rounded-[8px] bg-[var(--ob-nav-hover)]" />
      <div class="h-7 w-4/5 animate-pulse rounded-[6px] bg-[var(--ob-nav-hover)]" />
      <div class="h-7 w-3/5 animate-pulse rounded-[6px] bg-[var(--ob-nav-hover)]" />
    </div>
  )

  return (
    <aside
      data-component="projects-sidebar"
      data-collapsed={sidebarCollapse.collapsed() ? "" : undefined}
      class="flex h-full min-h-0 shrink-0 text-text-base"
    >
      <Show when={!sidebarCollapse.collapsed()}>
        <div
          data-slot="sidebar-panel"
          class="flex h-full w-[var(--ob-sidebar-panel-width)] min-w-[220px] flex-col border-r border-[var(--ob-nav-divider)] bg-[var(--ob-sidebar-panel)] px-3 pb-2 pt-3"
        >
          <Show when={!loading()} fallback={sidebarLoading()}>
            <Show when={entries().length > 0} fallback={emptyProjects()}>
          <div class="mb-2 flex shrink-0 flex-col gap-2">
            <button
              type="button"
              data-slot="sidebar-create-project"
              class="flex h-8 shrink-0 items-center gap-2 rounded-[6px] bg-[var(--ob-primary)] px-2.5 text-left text-[13px] font-semibold text-[var(--ob-primary-text)] transition-colors duration-150 hover:bg-[var(--ob-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
              onClick={createProject}
            >
              <Icon name="plus" />
              <span class="truncate">{language.t("sidebar.panel.createProject")}</span>
            </button>
            <div class="relative">
              <span
                class="pointer-events-none absolute inset-y-0 start-2 flex items-center text-[var(--ob-nav-icon)]"
                aria-hidden="true"
              >
                <Icon name="magnifying-glass" />
              </span>
              <input
                type="search"
                data-slot="sidebar-search"
                value={filter()}
                onInput={(event) => setFilter(event.currentTarget.value)}
                onKeyDown={(event) => event.key === "Escape" && setFilter("")}
                placeholder={language.t("common.search.placeholder")}
                aria-label={language.t("common.search.placeholder")}
                class="h-8 w-full rounded-[6px] border border-[var(--ob-nav-divider)] bg-transparent pe-7 ps-8 text-[13px] text-[var(--ob-nav-text)] outline-none placeholder:text-[var(--ob-nav-text-muted)] focus:border-[var(--ob-border-focus)] [&::-webkit-search-cancel-button]:appearance-none"
              />
              <Show when={filter()}>
                <button
                  type="button"
                  data-slot="sidebar-search-clear"
                  class="absolute inset-y-0 end-1 my-auto flex size-6 items-center justify-center rounded-[5px] text-[var(--ob-nav-icon)] transition-colors hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
                  aria-label={language.t("sidebar.panel.clearSearch")}
                  onClick={() => setFilter("")}
                >
                  <Icon name="close" />
                </button>
              </Show>
            </div>
          </div>
      <nav class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" aria-label={language.t("sidebar.panel.projects")}>
        <Show when={pinnedProjects().length > 0}>
          <div class="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--ob-nav-text-muted)]">
            {language.t("sidebar.panel.pinned")}
          </div>
          <For each={pinnedProjects()}>{(entry: ProjectEntry) => projectRow(entry)}</For>
        </Show>
        <div class="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--ob-nav-text-muted)]">
          {language.t("sidebar.panel.recentChats")}
        </div>
        <For each={unpinnedProjects()}>{(entry: ProjectEntry) => projectRow(entry)}</For>
        <Show when={noResults()}>
          <p data-slot="sidebar-search-empty" class="px-2 pt-3 text-[12px] leading-5 text-[var(--ob-nav-text-muted)]">
            {language.t("sidebar.panel.noResults", { query: filter().trim() })}
          </p>
        </Show>
        <Show when={unassigned().sessions.length > 0}>
          <div class="mt-5 px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--ob-nav-text-muted)]">
            {language.t("sidebar.project.unassigned")}
          </div>
          <div class="flex flex-col gap-0.5">{conversationListRows(UNASSIGNED, unassigned())}</div>
        </Show>
      </nav>
            </Show>
          </Show>
      <Show when={error()}>{(message) => <div class="mt-1 rounded-md bg-background-feedback-error px-2 py-1.5 text-xs text-text-feedback-error">{message()}</div>}</Show>
      <Show when={dialog()}>
        {(currentAccessor) => {
          const current = currentAccessor()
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
            <GlobalDialog
              open
              onOpenChange={(next) => {
                if (!next) closeDialog()
              }}
              variant={current.mode === "remove" ? "confirmation" : "form"}
              size="medium"
              tone={current.mode === "remove" ? "danger" : "brand"}
              title={dialogTitle(current.mode)}
              description={
                current.mode === "create"
                  ? language.t("sidebar.project.createHint")
                  : current.mode === "remove"
                    ? language.t("sidebar.project.removeHint", { project: current.project.name })
                    : undefined
              }
              icon={
                current.mode === "remove" ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 7H20M9 7V4.5H15V7M6.5 7L7.5 20H16.5L17.5 7"
                      stroke="currentColor"
                      stroke-width="1.7"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M3 7.5C3 6.4 3.9 5.5 5 5.5H9.2C9.7 5.5 10.2 5.7 10.6 6.1L12.4 7.9C12.8 8.3 13.3 8.5 13.8 8.5H19C20.1 8.5 21 9.4 21 10.5V17.5C21 18.6 20.1 19.5 19 19.5H5C3.9 19.5 3 18.6 3 17.5V7.5Z"
                      stroke="currentColor"
                      stroke-width="1.7"
                      stroke-linejoin="round"
                    />
                  </svg>
                )
              }
              dismissible={!busy()}
              footer={
                <>
                  <Button variant="secondary" onClick={closeDialog} disabled={busy()}>
                    {language.t("common.cancel")}
                  </Button>
                  <Button
                    type="submit"
                    form="project-dialog"
                    variant={current.mode === "remove" ? "danger" : "primary"}
                    loading={busy()}
                    disabled={(current.mode !== "remove" && !name().trim()) || isClean()}
                  >
                    {dialogAction(current.mode)}
                  </Button>
                </>
              }
            >
              <form id="project-dialog" onSubmit={submitDialog} class="flex flex-col gap-4">
                  <Show when={current.mode === "create" || current.mode === "rename" ? current : undefined}>
                    {(editableAccessor) => (
                      <>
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
                      <div class="flex flex-col gap-5">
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
                            <Button variant="outline" icon="plus" onClick={handleAddFolder}>
                              {language.t("project.folders.add")}
                            </Button>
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

                  </form>
            </GlobalDialog>
          )
        }}
      </Show>
        </div>
      </Show>

      <Show when={folderRequired()}>
        <ProjectFolderRequiredDialog
          onCancel={() => setFolderRequired(undefined)}
          onConfigure={folderConfiguration.configure}
          saving={folderConfiguration.saving()}
          error={folderConfiguration.error()}
        />
      </Show>

      {/* Delete Conversation Confirmation Dialog */}
      <Show when={deletingSession()} keyed>
        {(session) => (
          <ConfirmDialog
            open
            onOpenChange={(next) => {
              if (!next) setDeletingSession(undefined)
            }}
            title={language.t("sidebar.project.deleteConfirm", { title: conversationTitle(session) })}
            description={language.t("sidebar.project.deleteWarning")}
            details="All messages, attachments, and related data will be permanently removed."
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 7H20M9 7V4.5H15V7M6.5 7L7.5 20H16.5L17.5 7"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            }
            confirmLabel={language.t("sidebar.project.deleteConversation")}
            cancelLabel={language.t("common.cancel")}
            loading={busy()}
            onConfirm={() => void deleteConversationConfirmed()}
            onCancel={() => setDeletingSession(undefined)}
          />
        )}
      </Show>
      </aside>
  )
}
