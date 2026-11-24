import { createEffect, createMemo, createSignal, on, onCleanup, Show, type Accessor, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { Predicate } from "effect"
import { createAnimatedPresence } from "@/runtime/animated-presence"
import { SessionTaskPanel } from "./session-task-panel"
import { ConversationNavPanel } from "@openbots/session-ui/timeline/conversation-nav"
import { QuestionRail } from "@openbots/session-ui/components/question-rail"
import { ConversationNav } from "@openbots/session-ui/timeline/conversation-nav-model"
import { ConversationNavStore } from "@openbots/session-ui/timeline/conversation-nav-store"
import type { SessionUserActions } from "@openbots/session-ui/actions"
import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { InlineInput } from "@openbots/ui/inline-input"
import { Keybind } from "@openbots/ui/keybind"
import { Menu } from "@openbots/ui/menu"
import { TextShimmer } from "@openbots/ui/text-shimmer"
import { SessionProgressIndicatorV2 } from "@openbots/session-ui/v2/session-progress-indicator-v2"
import { resolveWorkingPhase, type WorkingPhase } from "./working-phase"
import type { BackgroundTask, MountedSession, SessionScreen } from "@openbots/gui-extensions/sdk"
import { ExtensionSlot } from "@/runtime/extension/render"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { Timeline } from "@openbots/session-ui/timeline/projection"
import { createSessionTimelineRowRenderer } from "@openbots/session-ui/timeline/row"
import { getReadyMarkdown, preloadMarkdown } from "@openbots/session-ui/markdown-cache"
import { createTimelineController, type TimelineController, type TimelineSessionSource } from "./controller"
import { createTimelineVirtualizer } from "./virtualizer"
import { containsDirectory } from "@openbots/util/path"
import { isWorkspaceDirectory } from "@/workspaces/paths"
import { parseCommentNote, readPromptPresentation } from "@/composer/comment-note"
import { parseVoiceDelegation } from "./voice-delegation"
import { useCommand } from "@/shell/commands/command"
import { SessionAncestorTrail, SessionProjectMenu, SessionTitleHeader } from "../session-identity-header"
import { SessionHeaderSpacer } from "@/session/header/session-header"
import { SessionRunningMenu } from "@/session/header/session-running-menu"
import { WelcomeScreen } from "./welcome-screen"
import { SelectionQuote } from "./selection-quote"
import { appendQuote } from "@/composer/quote-model"
import { useComposerState } from "@/composer/persistence"
import { base64Encode } from "@openbots/util/encode"
import { showToast } from "@/shell/notifications/toast"

type BlockingTask = { type: "shell" | "subagent"; partID: string; id?: string; label?: string }

type SessionBackground = {
  blocking: Accessor<BlockingTask[]>
  tasks: Accessor<readonly BackgroundTask[]>
  running: {
    sessionID: Accessor<string | undefined>
    blocking: Accessor<BlockingTask[]>
    tasks: Accessor<readonly BackgroundTask[]>
  }
  move: () => Promise<void>
}

export function BackgroundMoveHint(props: { keybind?: string[]; onMove?: () => void }) {
  const language = useLanguage()
  const command = useCommand()
  const keys = () => props.keybind ?? command.keybindParts("session.background")
  const keybind = () => props.keybind?.join("+") ?? command.keybind("session.background")

  return (
    <Button
      data-component="session-background-hint"
      type="button"
      variant="ghost-faint"
      size="small"
      class="max-w-full"
      aria-label={language.t("session.background.moveInline", { keybind: keybind() })}
      onClick={() => props.onMove?.()}
    >
      <span class="min-w-0 truncate">{language.t("session.background.moveRunning")}</span>
      <Keybind keys={keys()} variant="neutral" />
    </Button>
  )
}

type MessageTimelineProps = {
  hideHeader?: boolean
  active?: boolean
  session: TimelineSessionSource
  view: MountedSession
  screen: SessionScreen
  background: SessionBackground
  actions?: SessionUserActions
  scroll: { overflow: boolean; jump: boolean }
  onResumeScroll: () => void
  setScrollRef: (el: HTMLDivElement | undefined) => void
  onScheduleScrollState: (el: HTMLDivElement) => void
  onPin: () => void
  onUnpin: () => void
  onUserScroll: (target?: EventTarget | null) => void
  onHistoryScroll: () => void
  onSelectionInteraction: (event: MouseEvent) => void
  pinned: boolean
  centered: boolean
  reserveReviewToggle: boolean
  setContentRef: (el: HTMLDivElement) => void
  anchor: (id: string) => string
  setRevealMessage?: (fn: (id: string, partID?: string) => void) => void
  setScrollToEnd?: (fn: () => void) => void
  reveal?: { target: () => string | undefined; done: () => void }
  search?: JSX.Element
}

export function MessageTimeline(props: MessageTimelineProps) {
  const controller = createTimelineController({ session: props.session })
  const tail = props.pinned ? controller.data.projection.rows().at(-1) : undefined

  if (tail?._tag === "AssistantPart" && tail.group.type === "part") {
    const message = controller.data.projection.messageByID().get(tail.group.ref.messageID)

    if (message?.type === "assistant" && message.time.completed !== undefined) {
      const content = Timeline.resolveContent(message, tail.group.ref.partID)

      // Start the required worker job while the rest of the selected view is constructed.
      if (content?.type === "text" && content.text.trim()) {
        const preload = new AbortController()
        onCleanup(() => preload.abort())
        void preloadMarkdown(content.text, tail.group.ref.partID, preload.signal).catch(() => undefined)
      }
    }
  }

  return (
    <MessageTimelineView {...props} data={controller.data} action={controller.action} pending={controller.pending} />
  )
}

function MessageTimelineView(
  props: MessageTimelineProps & {
    data: TimelineController["data"]
    action: TimelineController["action"]
    pending: TimelineController["pending"]
  },
) {
  const language = useLanguage()
  const server = useServer()
  const data = server.ctx.data
  const sdk = useWorkspaceLocation()
  const sessionID = props.data.sessionID
  const sessionStatus = props.data.status
  const titleLabel = props.data.titleLabel
  const parentID = props.data.parentID
  const parentTitle = props.data.parentTitle
  const childTitle = props.data.childTitle
  const projection = props.data.projection
  const sessionDirectory = createMemo(() => props.session.data.info()?.location.directory ?? sdk().directory)

  const project = createMemo(() => {
    const session = props.session.data.info()
    const projects = server.ctx.sync.data.project

    return session
      ? server.ctx.projects.detailsForSession(session)
      : projects.find((item) => containsDirectory(item.worktree, sessionDirectory()))
  })

  const workspaceSession = createMemo(() => isWorkspaceDirectory(project(), sessionDirectory()))

  const headerProject = createMemo(() => {
    const session = props.session.data.info()

    if (!session) return

    return server.ctx.projects.forSession(session)
  })

  // A conversation is grouped by project, which can differ from the directory it runs in. The header
  // shows that project, falling back to the directory-derived name until the grouping resolves.
  const [groupedProjectName, setGroupedProjectName] = createSignal<string>()

  createEffect(() => {
    const projectID = props.session.data.info()?.projectV2ID

    if (!projectID) {
      setGroupedProjectName(undefined)

      return
    }

    let current = true
    onCleanup(() => (current = false))
    void server.ctx.sdk.api.project.projectV2
      .get({ projectID })
      .then((value) => current && setGroupedProjectName(value.name))
      .catch(() => current && setGroupedProjectName(undefined))
  })

  // An untitled conversation only has the generic placeholder, which the header omits.
  const childTitleLabel = createMemo(() => {
    const value = childTitle()

    return value && value !== language.t("session.tab.session") ? value : undefined
  })

  createEffect(() => {
    const directory = project()?.worktree

    if (!directory) return
    void data.location.vcs.sync({ directory }).catch(() => undefined)
  })
  const turnPadding = () => "px-4 md:px-6"
  const showHeader = createMemo(() => !props.hideHeader && (props.data.showHeader() || workspaceSession()))
  const pinned = createMemo(() => props.pinned)
  const messageByID = projection.messageByID

  // The navigation panel reads the same projected messages the timeline renders, so a bookmark can
  // never point at another conversation's message.
  type NavEntry = { id: string; role: "user" | "assistant" | "system"; text: string; at: number }

  const navMessages = createMemo((): NavEntry[] =>
    [...messageByID().values()]
      .flatMap((message): NavEntry[] => {
        const at = message.time.created

        if (message.type === "user") return [{ id: message.id, role: "user", text: message.text, at }]

        if (message.type === "assistant")
          return [
            {
              id: message.id,
              role: "assistant",
              text: message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
              at,
            },
          ]

        if (message.type === "system" || message.type === "synthetic")
          return [{ id: message.id, role: "system", text: message.text, at }]

        return []
      })
      .filter((message) => message.text.trim().length > 0),
  )

  const prompt = useComposerState()

  const QUOTE_LIMIT = 8
  const QUOTE_CHARS = 6_000
  // A whole message and a text selection share one quote list; both keep the exact source text and
  // append to the existing draft instead of replacing it.

  const addQuote = (source: { id: string; role: "user" | "assistant"; text: string }) => {
    const id = sessionID()

    if (!id) return
    // A quote belongs to the conversation it came from: address that draft explicitly so a route
    // switch in flight cannot write the excerpt into another conversation's composer.
    const target = prompt.capture({ dir: base64Encode(sdk().directory), id })

    const result = appendQuote(
      target.current(),
      { sessionID: id, messageID: source.id, role: source.role, text: source.text },
      { limit: QUOTE_LIMIT, chars: QUOTE_CHARS },
    )

    const focus = () =>
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-component="composer-editor"]')?.focus())

    if (result.outcome === "empty") return

    if (result.outcome === "duplicate") {
      focus()

      return
    }

    if (result.outcome === "limit") {
      showToast({ title: `You can quote up to ${QUOTE_LIMIT} messages at once.` })

      return
    }

    target.set(result.prompt, target.cursor())

    if (result.truncated)
      showToast({ title: "The quoted message was truncated to fit the context limit." })
    focus()
  }

  const quoteSelection = (selection: { messageID: string; role: "user" | "assistant"; text: string }) =>
    addQuote({ id: selection.messageID, role: selection.role, text: selection.text })

  // Keep the unread boundary at the newest assistant message the user has followed. While the
  // timeline is unpinned, newly projected assistant messages count as unread; streaming updates do
  // not add a second count because the message keeps its stable ID and created time.
  createEffect(() => {
    const id = sessionID()

    const latest = navMessages()
      .filter((message) => message.role === "assistant")
      .at(-1)?.at

    if (id && latest !== undefined && props.pinned) ConversationNavStore.markRead(id, latest)
  })

  const unread = createMemo(() => {
    const id = sessionID()

    if (!id || props.pinned) return 0

    return ConversationNav.unread(navMessages(), ConversationNavStore.readMark(id))
  })

  // Only user rows carry a stable DOM target, so an outline entry reveals the nearest earlier user
  // message. The virtualizer receives that stable ID and mounts the row when it is off-screen.
  let revealByID: ((messageID: string, partID?: string) => void) | undefined

  const jumpToMessage = (messageID: string) => {
    const list = navMessages()
    const index = list.findIndex((message) => message.id === messageID)
    const target = list.slice(0, index + 1).reverse().find((message) => message.role === "user") ?? list[index]

    if (target === undefined) return

    if (revealByID) {
      revealByID(target.id)

      return
    }

    document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(target.id)}"]`)?.scrollIntoView({ block: "center" })
  }

  const virtualized = createTimelineVirtualizer({
    active: () => props.active !== false,
    busy: () => sessionStatus().type === "busy",
    sessionKey: () => `${server.key}/${props.data.sessionID()}`,
    presentationKey: () => JSON.stringify(props.data.timelineDetail()),
    projection,
    showHeader,
    pinned,
    scroll: () => props.scroll,
    onResumeScroll: props.onResumeScroll,
    setScrollRef: props.setScrollRef,
    setContentRef: props.setContentRef,
    onScheduleScrollState: props.onScheduleScrollState,
    onPin: props.onPin,
    onUnpin: props.onUnpin,
    onSelectionInteraction: props.onSelectionInteraction,
    onUserScroll: props.onUserScroll,
    onHistoryScroll: props.onHistoryScroll,
    canRenderImmediately: (row, disclosure) => {
      if (
        Predicate.isTagged(row, "TurnGap") ||
        Predicate.isTagged(row, "TurnDivider") ||
        Predicate.isTagged(row, "CompactionQueued") ||
        Predicate.isTagged(row, "Activity")
      )
        return true

      if (Predicate.isTagged(row, "Notice")) {
        const message = messageByID().get(row.messageID)

        return (
          (message?.type === "system" || message?.type === "synthetic") &&
          (message.description ?? message.text).length <= 1024
        )
      }

      if (Predicate.isTagged(row, "UserMessage")) {
        const message = messageByID().get(row.userMessageID)

        if (
          message?.type !== "user" ||
          message.text.length > 1024 ||
          message.files?.length ||
          message.agents?.length ||
          message.quotes?.length
        )
          return false
        const presentation = readPromptPresentation(message.metadata)

        return (
          (presentation?.displayText ?? message.text).length <= 1024 &&
          !presentation?.comments?.length &&
          !presentation?.attachments.length &&
          !parseCommentNote(message.text)
        )
      }

      if (!Predicate.isTagged(row, "AssistantPart") || row.group.type !== "part") return false
      const message = messageByID().get(row.group.ref.messageID)

      if (message?.type !== "assistant" || message.time.completed === undefined) return false
      const content = Timeline.resolveContent(message, row.group.ref.partID)

      if (content?.type === "reasoning")
        return !(disclosure[row.group.ref.partID] ?? props.data.reasoningMode() === "full")

      return (
        content?.type === "text" &&
        content.text.length <= 1024 &&
        !!getReadyMarkdown({ raw: content.text, src: content.text }, `${row.group.ref.partID}:0:full`)
      )
    },
    unread,
    setRevealMessage: (reveal) => {
      revealByID = reveal
      props.setRevealMessage?.(reveal)
    },
    setScrollToEnd: props.setScrollToEnd,
    reveal: props.reveal,
  })

  const VirtualizedTimeline = virtualized.View

  const [title, setTitle] = createStore({
    draft: "",
    editing: false,
    menuOpen: false,
    pendingRename: false,
  })

  let titleRef: HTMLInputElement | undefined

  createEffect(
    on(
      props.data.sessionKey,
      () =>
        setTitle({
          draft: "",
          editing: false,
          menuOpen: false,
          pendingRename: false,
        }),
      { defer: true },
    ),
  )

  const openTitleEditor = () => {
    if (!sessionID() || parentID()) return
    setTitle({ editing: true, draft: titleLabel() ?? "" })
    requestAnimationFrame(() => {
      if (!titleRef) return
      titleRef.focus()
      titleRef.select()
    })
  }

  const closeTitleEditor = () => {
    if (props.pending.rename()) return
    setTitle("editing", false)
  }

  const saveTitleEditor = async () => {
    if (!title.editing || props.pending.rename()) return

    if (await props.action.rename(title.draft)) setTitle("editing", false)
  }

  createEffect(() => {
    if (props.active !== false) return
    setTitle({ draft: "", editing: false, menuOpen: false, pendingRename: false })
  })

  // A plan belongs to the turn that announced it, so its checklist renders inside that assistant
  // turn instead of following every later reply. A conversation that continues with a simple
  // question therefore shows no checklist for work that already finished.
  const planIDsFor = (userMessageID: string) =>
    projection.planIDsByUserMessageID().get(userMessageID) ?? []

  const checklistTurn = createMemo(
    () =>
      projection.rows().findLast(
        (row) => Predicate.isTagged(row, "UserMessage") && planIDsFor(row.userMessageID).length > 0,
      )?.userMessageID,
  )

  /**
   * A delegated plan turn can produce no assistant text at all: the planner records the plan and
   * dispatches its tasks instead of replying. The in-row slot rides under the turn's last text part,
   * so such a turn would own a plan nobody can see. Its checklist then closes the turn instead.
   */
  const floatingChecklist = createMemo(() => {
    const turn = checklistTurn()
    if (!turn || !sessionID()) return false
    return !(projection.assistantMessagesByParent().get(turn) ?? []).some((message) =>
      message.content.some((part) => part.type === "text" && part.text.trim().length > 0),
    )
  })

  const rowRenderer = createSessionTimelineRowRenderer({
    sessionID: () => sessionID()!,
    status: sessionStatus,
    projection,
    presentation: (message) => {
      const value = readPromptPresentation(message.metadata)
      const parsed = value ? undefined : parseCommentNote(message.text)
      const voice = parseVoiceDelegation(value?.displayText ?? message.text)

      return {
        displayText: voice ? (voice.framing ?? voice.instruction) : value?.displayText,
        comments: value?.comments ?? (parsed ? [parsed] : []),
        references: value?.attachments,
        voice: !!voice,
      }
    },
    actions: props.actions,
    reasoningMode: props.data.reasoningMode,
    shellToolDefaultOpen: props.data.shellToolPartsExpanded,
    editToolDefaultOpen: props.data.editToolPartsExpanded,
    timelineDetail: props.data.timelineDetail,
    disclosure: virtualized.disclosure,
    centered: () => props.centered,
    padding: turnPadding,
    anchor: props.anchor,
    taskPanel: (userMessageID) =>
      userMessageID === checklistTurn() ? (
        <SessionTaskPanel sessionID={sessionID()} planIDs={planIDsFor(userMessageID)} />
      ) : undefined,
  })

  const backgroundHintPartID = createMemo(() => {
    const blocking = new Set(props.background.blocking().map((task) => task.partID))

    if (blocking.size === 0) return

    return projection
      .rows()
      .flatMap((row) =>
        Predicate.isTagged(row, "AssistantPart") ? (row.group.type === "part" ? [row.group.ref] : row.group.refs) : [],
      )
      .findLast((ref) => blocking.has(ref.partID))?.partID
  })

  const [backgroundHintRef, setBackgroundHintRef] = createSignal<HTMLDivElement>()

  const backgroundHintPresence = createAnimatedPresence(
    backgroundHintPartID,
    () => backgroundHintRef() ?? null,
    sessionID,
    1000,
  )

  /**
   * What the reply is doing right now, from the existing execution state: a running tool, text the
   * model is streaming, or a step with neither yet. The label follows this, so "Thinking..." never
   * outlives the moment it describes.
   */
  const workingPhase = createMemo((): WorkingPhase | undefined => {
    const id = sessionID()

    if (!id) return
    const busy = sessionStatus().type === "busy"
    const blocked = !!(data.session.permission.list(id)?.length || data.session.form.list(id)?.length)
    const active = projection.activeMessageID()
    const assistant = active ? projection.assistantMessagesByParent().get(active)?.at(-1) : undefined
    // Pending steers still project under the previous response until delivery.
    // Its error must not hide feedback for a newly submitted prompt.
    const steered = data.session.pending.list(id).some((item) => item.type === "user" && item.delivery === "steer")
    const failed = assistant?.error !== undefined && !steered
    const content = assistant?.content.at(-1)

    const drafting = !!(
      assistant?.time.completed === undefined &&
      assistant?.time.streamed === undefined &&
      content?.type === "text" &&
      content.text.trim()
    )

    const background = new Set(props.background.tasks().map((task) => task.id))

    const running = projection.rows().some((row) => {
      if (row.userMessageID !== active) return false

      if (Predicate.isTagged(row, "Thinking")) return true

      if (Predicate.isTagged(row, "Notice")) {
        const message = messageByID().get(row.messageID)

        return message?.type === "compaction" && message.status === "running"
      }

      // Used and read groups keep the fallback, so each new read does not swap Working out for its short call.
      if (!Predicate.isTagged(row, "AssistantPart") || row.group.type === "context" || row.group.type === "read")
        return false

      return (row.group.type === "part" ? [row.group.ref] : row.group.refs).some((ref) => {
        const content = Timeline.resolveContent(messageByID().get(ref.messageID), ref.partID)

        if (content?.type !== "tool") return false

        if (content.state.status === "streaming" || content.state.status === "running") return true
        const taskID = content.state.metadata?.[content.name === "subagent" ? "sessionID" : "shellID"]

        return background.has(content.id) || (Predicate.isString(taskID) && background.has(taskID))
      })
    })

    const responding =
      assistant !== undefined &&
      assistant.time.completed === undefined &&
      assistant.time.streamed !== undefined &&
      assistant.content.some((part) => part.type === "text" && part.text.trim().length > 0)

    return resolveWorkingPhase({
      busy,
      blocked,
      active: active !== undefined,
      retried: assistant?.retry !== undefined,
      failed,
      drafting,
      running,
      responding,
    })
  })

  const workingLabel = () => {
    const phase = workingPhase()

    if (phase === "tools") return language.t("session.timeline.runningTools")

    if (phase === "responding") return language.t("session.timeline.responding")

    return language.t("session.timeline.thinking")
  }

  // Undelivered input waits below the work the model has seen, so live status moves into the row above it.
  const activityRow = createMemo(() => projection.rows().some((row) => Predicate.isTagged(row, "Activity")))

  const activity = () => (
    <Show when={!!workingPhase() || backgroundHintPresence.present()}>
      <div
        classList={{
          "min-w-0 w-full max-w-full": true,
          "md:max-w-session md:mx-auto": props.centered,
        }}
      >
        <div class={`flex h-9 items-center gap-2 pt-3 text-[13px] font-[530] leading-text-compact ${turnPadding()}`}>
          {/* The reply reports Responding inside its own card, so this row keeps the turn-wide work. */}
          <Show when={workingPhase() === "responding" ? undefined : workingPhase()}>
            {(phase) => (
              <div
                data-component="session-working"
                data-phase={phase()}
                role="status"
                aria-label={workingLabel()}
                class="flex min-w-0 items-center gap-2"
              >
                {/* The shared progress indicator already stops animating under reduced motion. */}
                <SessionProgressIndicatorV2 class="shrink-0 text-v2-icon-icon-muted" />
                <TextShimmer text={workingLabel()} active />
              </div>
            )}
          </Show>
          <Show when={backgroundHintPresence.present()}>
            <div
              ref={setBackgroundHintRef}
              data-component="session-background-hint-row"
              class="duration-150 motion-reduce:animate-none"
              classList={{
                "animate-in fade-in": backgroundHintPresence.animate() && backgroundHintPresence.show(),
                "animate-out fade-out fill-mode-forwards":
                  backgroundHintPresence.animate() && !backgroundHintPresence.show(),
              }}
            >
              <BackgroundMoveHint onMove={props.background.move} />
            </div>
          </Show>
        </div>
      </div>
    </Show>
  )

  const runningMenu = (title?: string) => (
    <SessionRunningMenu
      sessionID={sessionID()}
      owner={props.background.running.sessionID()}
      blocking={props.background.running.blocking()}
      tasks={props.background.running.tasks()}
      onReveal={virtualized.revealPart}
      title={title}
    />
  )

  const handleSelectStarterAction = (starterText: string) => {
    prompt.set([{ type: "text", content: starterText, start: 0, end: starterText.length }])
    const inputEl = document.querySelector<HTMLDivElement>('[data-component="composer-editor"]')
    inputEl?.focus()
  }

  const questions = createMemo(() =>
    navMessages()
      .filter((message) => message.role === "user")
      .map((message) => ({ id: message.id, text: message.text })),
  )

  return (
    <VirtualizedTimeline
      overlay={<QuestionRail questions={questions()} onJump={jumpToMessage} />}
      workspaceSession={workspaceSession}
      empty={<WelcomeScreen onSelectAction={handleSelectStarterAction} />}
      bottomSpacer={
        <>
          <Show when={floatingChecklist()}>
            <div
              classList={{
                "min-w-0 w-full max-w-full": true,
                "md:max-w-session md:mx-auto": props.centered,
              }}
            >
              <div class={turnPadding()}>
                <SessionTaskPanel sessionID={sessionID()} planIDs={planIDsFor(checklistTurn() ?? "")} />
              </div>
            </div>
          </Show>
          <Show when={!activityRow()}>{activity()}</Show>
          <SelectionQuote onQuote={quoteSelection} />
        </>
      }
      deferred={(row) => {
        if (!Predicate.isTagged(row, "AssistantPart") || row.group.type !== "part") return false
        const content = Timeline.resolveContent(messageByID().get(row.group.ref.messageID), row.group.ref.partID)

        return content?.type === "tool" && ["edit", "write"].includes(content.name)
      }}
      renderRow={(row, onSizeChange) => (
        <Show
          when={Predicate.isTagged(row(), "Activity")}
          fallback={<rowRenderer.Row row={row} onSizeChange={onSizeChange} />}
        >
          {activity()}
        </Show>
      )}
      header={
        <Show when={!props.hideHeader}>
          <SessionTitleHeader>
            <div class="h-12 w-full flex items-center justify-between gap-2">
              <div class="flex items-center gap-1 min-w-0 flex-1">
                <div class="flex items-center gap-0.5 min-w-0 flex-1 w-full">
                  <SessionProjectMenu
                    project={headerProject()}
                    name={groupedProjectName()}
                    directory={sessionDirectory()}
                    workspace={workspaceSession()}
                  />
                  <Show when={parentID()}>
                    {(id) => (
                      <SessionAncestorTrail
                        sessionID={sessionID() ?? ""}
                        parentID={id()}
                        parentTitle={parentTitle()}
                        trailing={!!(childTitleLabel() || title.editing)}
                      />
                    )}
                  </Show>
                  <Show when={parentID()}>{runningMenu(childTitle())}</Show>
                  <Show when={!parentID() && (childTitleLabel() || title.editing)}>
                    <Show
                      when={title.editing}
                      fallback={
                        <div class="flex items-center gap-1 group/rename max-w-[60%] min-w-0">
                          <h1
                            data-slot="session-title-child"
                            class="truncate text-[13px] font-[530] leading-4 tracking-[-0.04px] text-v2-text-text-base w-fit rounded-[6px] px-1 py-1 hover:bg-v2-overlay-simple-overlay-hover cursor-pointer"
                            onClick={openTitleEditor}
                            title={childTitle()}
                          >
                            {childTitle()}
                          </h1>
                          <IconButton
                            variant="ghost-muted"
                            size="small"
                            class="size-5 opacity-0 group-hover/rename:opacity-100 transition-opacity"
                            icon={<Icon name="edit" size="small" class="size-3 text-text-weaker" />}
                            aria-label={language.t("common.rename")}
                            onClick={openTitleEditor}
                          />
                        </div>
                      }
                    >
                      <InlineInput
                        ref={(el) => {
                          titleRef = el
                        }}
                        data-slot="session-title-child"
                        dir="auto"
                        value={title.draft}
                        disabled={props.pending.rename()}
                        class="block text-[13px] font-[530] leading-4 tracking-[-0.04px] text-v2-text-text-base field-sizing-content rounded-[6px] px-1 py-1"
                        classList={{ "max-w-[45%] shrink-0": !!parentID() }}
                        style={{
                          "--inline-input-shadow": "none",
                          "text-align": "start",
                        }}
                        onInput={(event) => setTitle("draft", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          event.stopPropagation()

                          if (event.isComposing || event.keyCode === 229) return

                          if (event.key === "Enter") {
                            event.preventDefault()
                            void saveTitleEditor()

                            return
                          }

                          if (event.key === "Escape") {
                            event.preventDefault()
                            closeTitleEditor()
                          }
                        }}
                        onBlur={() => void saveTitleEditor()}
                      />
                    </Show>
                  </Show>
                  <Show when={!parentID()}>{runningMenu()}</Show>
                  <Show when={!parentID() && sessionID()} keyed>
                    {(id) => (
                      <Menu
                        gutter={6}
                        placement="bottom-start"
                        open={title.menuOpen}
                        onOpenChange={(open) => setTitle("menuOpen", open)}
                      >
                        <Menu.Trigger
                          as={IconButton}
                          icon={<Icon name="outline-dots" />}
                          variant="ghost-muted"
                          size="large"
                          class="shrink-0"
                          aria-label={language.t("common.moreOptions")}
                          aria-expanded={title.menuOpen}
                        />
                        <Menu.Portal>
                          <Menu.Content
                            class="session-options-menu w-max"
                            style={{ "min-width": "0" }}
                            onCloseAutoFocus={(event) => {
                              if (!title.pendingRename) return
                              event.preventDefault()
                              setTitle("pendingRename", false)
                              openTitleEditor()
                            }}
                          >
                            <Show when={!parentID()}>
                              <Menu.Item
                                onSelect={() => {
                                  setTitle("pendingRename", true)
                                  setTitle("menuOpen", false)
                                }}
                              >
                                {language.t("common.rename")}
                              </Menu.Item>
                              <Menu.Item onSelect={() => void props.action.export(id)}>
                                {language.t("common.export")} JSON…
                              </Menu.Item>
                              <Menu.Item onSelect={() => void props.action.exportMarkdown(id)}>
                                {language.t("common.export")} Markdown…
                              </Menu.Item>
                            </Show>
                            <Show when={!parentID()}>
                              {/* TODO: Need a session archive API. */}
                              <Menu.Separator />
                              <Menu.Item onSelect={() => props.action.showDelete(id)}>
                                {language.t("common.delete")}…
                              </Menu.Item>
                            </Show>
                          </Menu.Content>
                        </Menu.Portal>
                      </Menu>
                    )}
                  </Show>
                </div>
              </div>
              <Show when={sessionID()} keyed>
                {(_id) => (
                  <div class="shrink-0 flex items-center gap-2">
                    <ConversationNavPanel sessionID={_id} messages={navMessages()} onJump={jumpToMessage} />
                    {props.search}
                    <ExtensionSlot
                      at="session.header"
                      input={{
                        get session() {
                          return props.view
                        },
                        get screen() {
                          return props.screen
                        },
                        get active() {
                          return props.active !== false
                        },
                      }}
                    />
                    <SessionHeaderSpacer visible={props.reserveReviewToggle} />
                  </div>
                )}
              </Show>
            </div>
          </SessionTitleHeader>
        </Show>
      }
    />
  )
}
