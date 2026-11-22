import type {
  SessionMessageAssistant,
  SessionMessageInfo,
  SessionMessageUser,
  SessionStatus,
} from "@openbots/client/promise"
import { useI18n } from "@openbots/ui/context/i18n"
import { Option, Predicate, Schema } from "effect"
import { For, Show, createEffect, createMemo, onCleanup, onMount, type Accessor, type JSX } from "solid-js"
import { DiffChanges } from "@openbots/ui/diff-changes"
import { Icon } from "@openbots/ui/icon"
import { BrandLockup } from "@openbots/ui/brand"
import { Dynamic } from "solid-js/web"
import type { SessionUserActions, SessionUserAttachmentReference, SessionUserComment } from "../actions"
import { useData } from "../context"
import { useApprovalPending } from "../context/approval"
import { TimelineSeparator } from "../components/timeline-separator"
import {
  SessionAssistantContent,
  SessionContextToolGroup,
  SessionFileToolGroup,
  SessionReadToolGroup,
  SessionShellMessage,
  SessionUserMessage,
  currentContentDefaultOpen,
} from "../message/current-message"
import {
  AssistantReasoningContent,
  SessionCompactionMessage,
  SessionCompactionQueued,
} from "../message/message-content"
import { ToolRegistry, type ContextGroupPart } from "../tools/tool-renderer"
import { GenericTool } from "../components/basic-tool"
import { AgentActivityTimeline } from "./agent-activity-timeline"
import { projectActivities } from "./activity-projection"
import { projectFileActivity, type FileActivityTool } from "./file-activity-model"
import { ResponseChangesSummary } from "./response-changes"
import { responseChanges } from "./response-changes-model"
import { SessionRetry } from "../components/session-retry"
import { SessionError } from "../components/session-error"
import { timelineCategory, type TimelineDetail } from "./detail"
import { currentToolFailed } from "../message/current-tool-state"
import {
  createReactiveTimelineProjection,
  Timeline,
  TimelineRow,
  unwrapErrorMessage,
  type PartRef,
  type ReasoningMode,
} from "./projection"
import { ConversationMessageActions } from "./conversation-message-actions"
import { TextShimmer } from "@openbots/ui/text-shimmer"
import { SessionProgressIndicatorV2 } from "../v2/components/session-progress-indicator-v2"

const emptyAssistantMessages: SessionMessageAssistant[] = []

// Past this many files, the rest of a turn's changes wait behind "Show all".
const turnDiffFileLimit = 5

const decodeMetadataFile = Schema.decodeUnknownOption(Schema.Struct({ file: Schema.String }))
const decodeMetadataFiles = Schema.decodeUnknownOption(
  Schema.Struct({
    files: Schema.Array(
      Schema.Struct({
        file: Schema.String,
        additions: Schema.optional(Schema.Number),
        deletions: Schema.optional(Schema.Number),
        status: Schema.optional(Schema.String),
        patch: Schema.optional(Schema.String),
      }),
    ),
  }),
)

type Projection = ReturnType<typeof createReactiveTimelineProjection>

type FramedTimelineRow = Exclude<TimelineRow.TimelineRow, TimelineRow.TurnGap>

export type SessionUserPresentation = {
  displayText?: string
  comments?: SessionUserComment[]
  references?: SessionUserAttachmentReference[]
  /** A voice call's agent sent it on the user's behalf. */
  voice?: boolean
}

export function createSessionTimelineRowRenderer(input: {
  sessionID: Accessor<string>
  status: Accessor<SessionStatus>
  projection: Projection
  presentation: (message: SessionMessageUser) => SessionUserPresentation | undefined
  actions?: SessionUserActions
  reasoningMode: Accessor<ReasoningMode>
  shellToolDefaultOpen: Accessor<boolean>
  editToolDefaultOpen: Accessor<boolean>
  timelineDetail?: Accessor<TimelineDetail>
  disclosure: {
    value: (key: string) => boolean | undefined
    set: (key: string, open: boolean) => void
    patchGroupKeys?: Map<string, string>
  }
  centered?: Accessor<boolean>
  padding?: Accessor<string>
  anchor?: (messageID: string) => string | undefined
  /** The read-only task checklist for a turn, rendered with the assistant's reply. */
  taskPanel?: (userMessageID: string) => JSX.Element | undefined
}) {
  const i18n = useI18n()
  const data = useData()
  const approvalPending = useApprovalPending()
  // Cached timelines retain file-change subgroup identities alongside their disclosure choices.
  const patchGroupKeys = input.disclosure.patchGroupKeys ?? new Map<string, string>()
  const patchPartKeys = new WeakMap<SessionMessageAssistant["content"][number], string>()

  const patchOwners = createMemo(() => {
    const owners = new Map<string, string>()
    const rows = input.projection.rows()
    // Track status changes before a group is first opened: a failed file change can
    // split an existing group without changing the projection's row identities.
    rows.forEach((row) => {
      if (!Predicate.isTagged(row, "AssistantPart") || row.group.type !== "context") return
      row.group.refs.forEach((ref) => {
        const content = Timeline.resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

        if (
          content?.type !== "tool" ||
          !["edit", "write", "patch"].includes(content.name) ||
          content.state.status === "error"
        )
          return
        const part = `${ref.messageID}:${ref.partID}`
        const key = patchGroupKeys.get(part)

        if (key && !owners.has(key)) owners.set(key, part)
      })
    })

    return owners
  })

  const workingTurn = (messageID: string) =>
    input.status().type !== "idle" && input.projection.activeMessageID() === messageID

  const duration = (messageID: string) => {
    const user = input.projection.messageByID().get(messageID)

    if (user?.type !== "user") return null

    const completed = (input.projection.assistantMessagesByParent().get(messageID) ?? emptyAssistantMessages).reduce<
      number | undefined
    >((latest, message) => {
      if (message.time.completed === undefined) return latest

      return latest === undefined ? message.time.completed : Math.max(latest, message.time.completed)
    }, undefined)

    if (completed === undefined || completed < user.time.created) return undefined

    return completed - user.time.created
  }

  const copyContentID = (messageID: string) => {
    if (workingTurn(messageID)) return null

    const message = input.projection
      .assistantMessagesByParent()
      .get(messageID)
      ?.findLast((message) => message.content.some((content) => content.type === "text" && !!content.text.trim()))

    return message
      ? Timeline.contentEntries(message).findLast(
          (entry) => entry.content.type === "text" && !!entry.content.text.trim(),
        )?.id
      : undefined
  }

  const padding = () => input.padding?.() ?? "px-4 md:px-6"

  const timeFormat = createMemo(() => new Intl.DateTimeFormat(i18n.locale(), { timeStyle: "short" }))

  // A row that only carries execution notices is activity, never a reply: it neither opens a card
  // nor claims the author line that belongs to the reply it describes.
  const noticesOnly = (row: TimelineRow.AssistantPart) =>
    row.group.type === "context" &&
    row.group.refs.every((ref) => {
      const message = input.projection.messageByID().get(ref.messageID)

      return !!message && message.type !== "assistant" && message.type !== "user" && message.type !== "shell"
    })

  // One reply is one card even when the turn ran as several model steps, so only its first row opens
  // the card and author line. A new user prompt starts a new turn and therefore a new card.
  const assistantCards = createMemo(() => {
    const cards = new Map<string, boolean>()
    const startedTurns = new Set<string>()

    input.projection.rows().forEach((row) => {
      // A grouped notice can open a card above its user prompt. The prompt starts a fresh card, so
      // the reply below it is not marked as a continuation of that notice.
      if (Predicate.isTagged(row, "UserMessage")) {
        startedTurns.delete(row.userMessageID)
        return
      }

      if (!Predicate.isTagged(row, "AssistantPart")) return
      cards.set(TimelineRow.key(row), startedTurns.has(row.userMessageID))
      if (noticesOnly(row)) return
      startedTurns.add(row.userMessageID)
    })

    return cards
  })

  /** The author line that opens a message card: avatar, name, and the time it was sent. */
  function MessageHeading(props: { role: "user" | "assistant"; at: number }) {
    return (
      <div data-slot="session-turn-message-header" data-role={props.role}>
        <span data-slot="session-turn-avatar" aria-hidden="true">
          <Show
            when={props.role === "user"}
            fallback={<BrandLockup variant="icon" imageClass="size-5" class="gap-0" />}
          >
            <Icon name="user" size="small" />
          </Show>
        </span>
        <span data-slot="session-turn-author">{props.role === "user" ? "You" : "OpenBots"}</span>
        <span data-slot="session-turn-time">{timeFormat().format(props.at)}</span>
      </div>
    )
  }

  // The panel belongs to the turn's last text part, whether the turn is still streaming or done.
  const lastTextContentID = (userMessageID: string) => {
    const message = input.projection
      .assistantMessagesByParent()
      .get(userMessageID)
      ?.findLast((message) => message.content.some((content) => content.type === "text" && !!content.text.trim()))

    return message
      ? Timeline.contentEntries(message).findLast(
          (entry) => entry.content.type === "text" && !!entry.content.text.trim(),
        )?.id
      : undefined
  }

  /** The final part of the turn, used when a tool-only turn has no text part to anchor its panels. */
  const lastTurnContentID = (userMessageID: string) => {
    const message = input.projection
      .assistantMessagesByParent()
      .get(userMessageID)
      ?.findLast((message) => message.content.length > 0)

    return message ? Timeline.contentEntries(message).at(-1)?.id : undefined
  }

  const indexGroupContents = (refs: PartRef[]) => {
    const result = new Map<string, Map<string, SessionMessageAssistant["content"][number]>>()
    refs.forEach((ref) => {
      if (result.has(ref.messageID)) return
      const contents = new Map<string, SessionMessageAssistant["content"][number]>()
      const message = input.projection.messageByID().get(ref.messageID)

      if (message?.type === "assistant") {
        Timeline.contentEntries(message).forEach((entry) => {
          // Match resolveContent's first entry when content IDs repeat.
          if (!contents.has(entry.id)) contents.set(entry.id, entry.content)
        })
      }

      result.set(ref.messageID, contents)
    })

    return result
  }

  const renderAssistant = (row: Accessor<TimelineRow.AssistantPart>, onSizeChange?: () => void) => {
    if (row().group.type === "context") {
      const parts = createMemo(() => {
        const group = row().group

        if (group.type !== "context") return []
        const contents = indexGroupContents(group.refs)
        const lastAssistant = input.projection.assistantMessagesByParent().get(row().userMessageID)?.at(-1)

        return group.refs.flatMap<ContextGroupPart>((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          if (content?.type === "tool") {
            patchPartKeys.set(content, `${ref.messageID}:${ref.partID}`)

            return [content]
          }

          if (content?.type === "reasoning")
            return [
              {
                ...content,
                id: ref.partID,
                streaming:
                  workingTurn(row().userMessageID) &&
                  input.status().type === "busy" &&
                  lastAssistant?.id === ref.messageID &&
                  lastAssistant.time.completed === undefined &&
                  !lastAssistant.error &&
                  !lastAssistant.retry &&
                  lastAssistant.content.at(-1) === content &&
                  content.time?.completed === undefined,
              },
            ]
          const message = input.projection.messageByID().get(ref.messageID)

          if (ref.messageID !== ref.partID || !message) return []

          if (message.type === "shell")
            return [{ type: "shell", id: ref.partID, render: () => <Shell messageID={ref.messageID} grouped /> }]

          if (message.type !== "assistant" && message.type !== "user")
            return [{ type: "notice", id: ref.partID, render: () => <Notice messageID={ref.messageID} grouped /> }]

          return []
        })
      })

      // The group that owns the live work opens itself; a finished group stays folded behind its
      // summary until someone asks to see the events.
      const running = createMemo(
        () =>
          workingTurn(row().userMessageID) &&
          input.projection.lastAssistantGroupKey().get(row().userMessageID) === row().group.key,
      )

      const key = () => `context:${row().group.key}`

      return (
        <Show when={parts().length > 0}>
        <div class="contents" data-notices-only={parts().every((part) => part.type === "notice") ? "" : undefined}>
          <SessionContextToolGroup
            parts={parts()}
            sessionID={input.sessionID()}
            patchGroupKey={(tools) => {
              const parts = tools.map((tool) => patchPartKeys.get(tool)!)

              // After a split, only the subgroup with the earliest surviving member keeps the old anchor.
              const key =
                parts
                  .map((part) => patchGroupKeys.get(part))
                  .find((key) => key !== undefined && parts.includes(patchOwners().get(key)!)) ?? parts[0]!

              parts.forEach((part) => patchGroupKeys.set(part, key))

              return key
            }}
            reasoningDefaultOpen={
              input.timelineDetail
                ? input.timelineDetail().thinking.details === "expanded"
                : input.reasoningMode() === "full"
            }
            reasoningOpen={(id) => input.disclosure.value(id)}
            onReasoningOpenChange={(id, open) => input.disclosure.set(id, open)}
            toolDefaultOpen={(tool) => (input.timelineDetail ? contentDefaultOpen(tool) : false)}
            toolOpen={(id) => input.disclosure.value(`${row().group.key}:tool:${id}`)}
            onToolOpenChange={(id, open) => input.disclosure.set(`${row().group.key}:tool:${id}`, open)}
            fileOpen={(path) =>
              input.disclosure.value(`patch:${path}`) ?? input.timelineDetail?.().edit.details === "expanded"
            }
            onFileOpenChange={(path, open) => input.disclosure.set(`patch:${path}`, open)}
            open={input.disclosure.value(key()) ?? running()}
            busy={running()}
            onOpenChange={(open) => input.disclosure.set(key(), open)}
            onSizeChange={onSizeChange}
          />
        </div>
        </Show>
      )
    }

    if (row().group.type === "read") {
      const tools = createMemo(() => {
        const group = row().group

        if (group.type !== "read") return []
        const contents = indexGroupContents(group.refs)

        return group.refs.flatMap((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          return content?.type === "tool" ? [content] : []
        })
      })

      return (
        <SessionReadToolGroup
          tools={tools()}
          open={input.disclosure.value(row().group.key)}
          onOpenChange={(open) => input.disclosure.set(row().group.key, open)}
          onSizeChange={onSizeChange}
        />
      )
    }

    if (row().group.type === "file") {
      const tools = createMemo(() => {
        const group = row().group

        if (group.type !== "file") return []
        const contents = indexGroupContents(group.refs)

        return group.refs.flatMap((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          return content?.type === "tool" ? [content] : []
        })
      })

      const firstPath = createMemo(() => {
        const tool = tools()[0]

        if (!tool || !("metadata" in tool.state)) return undefined
        const files = tool.state.metadata?.files

        if (!Array.isArray(files)) return undefined

        return Option.getOrUndefined(decodeMetadataFile(files[0]))?.file
      })

      return (
        <SessionFileToolGroup
          tools={tools()}
          fileOpen={(path) => {
            const open = input.disclosure.value(`${row().group.key}:file:${path}`)

            if (open !== undefined) return open

            if (input.timelineDetail) return input.timelineDetail().edit.details === "expanded"

            if (tools()[0]?.name !== "edit" || path !== firstPath()) return false

            return input.disclosure.value(row().group.key) ?? input.editToolDefaultOpen()
          }}
          onFileOpenChange={(path, open) => input.disclosure.set(`${row().group.key}:file:${path}`, open)}
          onSizeChange={onSizeChange}
        />
      )
    }

    const ref = createMemo(() => {
      const group = row().group

      return group.type === "part" ? group.ref : undefined
    })

    const message = createMemo(() => {
      const current = ref()
      const message = current ? input.projection.messageByID().get(current.messageID) : undefined

      return message?.type === "assistant" ? message : undefined
    })

    const content = createMemo(() => {
      const current = ref()

      return current ? Timeline.resolveContent(message(), current.partID) : undefined
    })

    const defaultOpen = createMemo(() => {
      const item = content()

      return item ? contentDefaultOpen(item) : undefined
    })

    const disclosureKey = () => (content()?.type === "reasoning" ? ref()!.partID : row().group.key)

    return (
      <Show when={message()}>
        {(message) => (
          <Show when={content()}>
            {(content) => (
              <div
                style={{ display: "contents" }}
                data-quote-message-id={message().id}
                data-quote-role="assistant"
              >
              <SessionAssistantContent
                message={message()}
                content={content()}
                contentID={ref()!.partID}
                sessionID={input.sessionID()}
                // The floating message toolbar owns Copy; the legacy inline copy row reserved height
                // after every reply and pushed attached content (like the checklist) away from it.
                showAssistantCopyPartID={undefined}
                turnDurationMs={duration(row().userMessageID)}
                defaultOpen={defaultOpen()}
                toolOpen={input.disclosure.value(disclosureKey()) ?? defaultOpen()}
                onToolOpenChange={(open) => input.disclosure.set(disclosureKey(), open)}
                onContentRendered={onSizeChange}
              />
              <Show
                when={
                  content().type === "text" && copyContentID(row().userMessageID) === ref()!.partID
                }
              >
                <ConversationMessageActions
                  sessionID={input.sessionID()}
                  message={{
                    id: message().id,
                    role: "assistant",
                    text: message()
                      .content.flatMap((part) => (part.type === "text" ? [part.text] : []))
                      .join("\n"),
                    at: message().time.created,
                  }}
                />
              </Show>
              <Show
                when={
                  content().type === "text" &&
                  lastTextContentID(row().userMessageID) === ref()!.partID &&
                  input.taskPanel
                }
              >
                <TaskPanelSlot userMessageID={row().userMessageID} onSizeChange={onSizeChange} />
              </Show>
              <Show
                when={
                  // Tool-only turns (some providers return a call without prose) still need their
                  // Response Changes summary; anchor it to the final part instead of dropping it.
                  content().type === "text"
                    ? lastTextContentID(row().userMessageID) === ref()!.partID
                    : lastTextContentID(row().userMessageID) === undefined &&
                      lastTurnContentID(row().userMessageID) === ref()!.partID
                }
              >
                <FileActivitySlot userMessageID={row().userMessageID} onSizeChange={onSizeChange} />
              </Show>
              </div>
            )}
          </Show>
        )}
      </Show>
    )
  }

  /**
   * The files this turn read and changed, below its checklist. It reads the turn's own tool parts and
   * the host's turn-diff cache, so nothing is inferred from the assistant's prose.
   */
  function FileActivitySlot(props: { userMessageID: string; onSizeChange?: () => void }) {
    let element: HTMLDivElement | undefined
    const turn = () => ({ sessionID: input.sessionID(), from: props.userMessageID })
    const tools = createMemo<FileActivityTool[]>(() =>
      (input.projection.assistantMessagesByParent().get(props.userMessageID) ?? []).flatMap((message) =>
        message.content.flatMap((part): FileActivityTool[] => {
          if (part.type !== "tool") return []
          const metadata =
            part.state && typeof part.state === "object" && "metadata" in part.state
              ? part.state.metadata
              : undefined
          const files = Option.getOrUndefined(decodeMetadataFiles(metadata))?.files

          return [
            {
              name: part.name,
              input:
                part.state && typeof part.state === "object" && "input" in part.state && typeof part.state.input === "object" && part.state.input
                  ? (part.state.input as Record<string, unknown>)
                  : {},
              status: part.state.status === "streaming" ? "running" : part.state.status,
              files,
            },
          ]
        }),
      ),
    )
    const activity = createMemo(() => projectFileActivity(tools(), data.turnDiff?.get(turn())))
    const changes = createMemo(() => responseChanges(activity()))

    // A running turn's snapshot is empty, and the cache keeps the first answer: wait for the turn to finish.
    createEffect(() => {
      if (activity().operations > 0 && input.status().type === "idle") data.turnDiff?.load(turn())
    })

    onMount(() => {
      if (!element) return
      const observer = new ResizeObserver(() => props.onSizeChange?.())
      observer.observe(element)
      onCleanup(() => observer.disconnect())
    })

    return (
      <Show when={changes().files.length > 0}>
        <div ref={(value) => (element = value)} data-slot="session-turn-file-activity" class="w-full">
          <ResponseChangesSummary
            changes={changes()}
            onOpen={() => data.fileActivity?.openChanges?.({ turnID: props.userMessageID, changes: changes() })}
          />
        </div>
      </Show>
    )
  }

  /** The panel loads persisted plan state after mount, so it reports its grown height back. */
  function TaskPanelSlot(props: { userMessageID: string; onSizeChange?: () => void }) {
    let element: HTMLDivElement | undefined

    onMount(() => {
      if (!element) return
      const observer = new ResizeObserver(() => props.onSizeChange?.())
      observer.observe(element)
      onCleanup(() => observer.disconnect())
    })

    return (
      <div ref={(value) => (element = value)} data-slot="session-turn-task-panel" class="w-full">
        {input.taskPanel?.(props.userMessageID)}
      </div>
    )
  }

  function contentDefaultOpen(item: SessionMessageAssistant["content"][number]) {
    if (input.timelineDetail) {
      const category = timelineCategory(item)

      if (
        category &&
        input.timelineDetail()[category].placement === "hidden" &&
        item.type === "tool" &&
        currentToolFailed(item)
      )
        return true

      if (category === "shell" || category === "edit" || category === "thinking")
        return input.timelineDetail()[category].details === "expanded"
    }

    if (item.type === "reasoning") return input.reasoningMode() === "full"

    return currentContentDefaultOpen(item, input.shellToolDefaultOpen(), input.editToolDefaultOpen())
  }

  const notice = (message: SessionMessageInfo) => {
    if (message.type === "agent-switched")
      return {
        label: i18n.t("ui.sessionTimeline.notice.agentChanged"),
        data: message.previous
          ? `${capitalizeAgent(message.previous)} → ${capitalizeAgent(message.agent)}`
          : capitalizeAgent(message.agent),
      }

    if (message.type === "model-switched") return undefined

    if (message.type === "skill") return { label: i18n.t("ui.tool.skill"), data: message.name }

    if (message.type === "system") {
      const sources = Array.isArray(message.metadata?.instructionSources)
        ? message.metadata.instructionSources.filter(Predicate.isString)
        : undefined

      if (message.metadata?.notice === "instructions" && sources?.length)
        return { label: i18n.t("ui.sessionTimeline.notice.instructionsUpdated"), items: sources }
      const prefix = "Instructions updated: "

      if (message.description?.startsWith(prefix)) {
        const keys = message.description
          .slice(prefix.length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)

        return {
          label: i18n.t("ui.sessionTimeline.notice.instructionsUpdated"),
          items: keys,
        }
      }

      return { label: message.description ?? message.text }
    }

    if (message.type !== "synthetic") return undefined

    if (message.metadata?.notice === "restart") return { label: i18n.t("ui.sessionTimeline.notice.restart") }

    if (message.description === "Continuing after restart")
      return { label: i18n.t("ui.sessionTimeline.notice.restart") }
    const source = message.metadata?.source

    if (source === "subagent" || source === "shell") {
      const agent = message.metadata?.agent

      const actor =
        source === "shell"
          ? i18n.t("ui.tool.shell")
          : Predicate.isString(agent)
            ? agent
            : i18n.t("ui.tool.agent.default")

      const state = message.metadata?.state

      return {
        label: i18n.t(outcomeNoticeKey(Predicate.isString(state) ? state : undefined), { actor }),
        data: message.description,
      }
    }

    return { label: message.description ?? message.text }
  }

  const Frame = (props: {
    row: FramedTimelineRow
    joined?: boolean
    noticesOnly?: boolean
    children: JSX.Element
  }) => (
    <div
      id={Predicate.isTagged(props.row, "UserMessage") ? input.anchor?.(props.row.userMessageID) : undefined}
      data-message-id={props.row.userMessageID}
      data-timeline-row={props.row._tag}
      data-assistant-joined={props.joined ? "" : undefined}
      data-assistant-notices-only={props.noticesOnly ? "" : undefined}
      data-previous-assistant-part={
        Predicate.isTagged(props.row, "AssistantPart") && props.row.previousAssistantPart ? "" : undefined
      }
      data-timeline-spacing={Predicate.isTagged(props.row, "AssistantPart") ? props.row.spacing : undefined}
      classList={{
        "min-w-0 w-full max-w-full": true,
        "md:max-w-session md:mx-auto": input.centered?.(),
      }}
    >
      <div data-component="session-turn" class="min-w-0 w-full relative" style={{ height: "auto" }}>
        {props.children}
      </div>
    </div>
  )

  function Notice(props: { messageID: string; grouped?: boolean }) {
    const inset = () => (props.grouped ? "" : padding())
    const message = createMemo(() => input.projection.messageByID().get(props.messageID))

    const compaction = createMemo(() => {
      const value = message()

      return value?.type === "compaction" ? value : undefined
    })

    const compactionError = createMemo(() => {
      const value = compaction()

      if (value?.status !== "failed") return ""

      return unwrapErrorMessage(value.error.message)
    })

    const moved = createMemo(() => {
      const value = message()

      return value?.type === "location-switched" ? value : undefined
    })

    const model = createMemo(() => {
      const value = message()

      if (value?.type !== "model-switched") return undefined
      const match = data.store.provider?.all?.get(value.model.providerID)
      const variantOnly = value.previous?.providerID === value.model.providerID && value.previous.id === value.model.id
      const variant = value.model.variant ?? "default"

      return {
        providerID: value.model.providerID,
        variant: variantOnly ? undefined : value.model.variant,
        label: variantOnly
          ? variant === "default"
            ? i18n.t("ui.sessionTimeline.notice.variantDefault")
            : i18n.t("ui.sessionTimeline.notice.variantSwitched", { variant })
          : i18n.t("ui.sessionTimeline.notice.modelSwitched", {
              model: match?.models?.[value.model.id]?.name ?? value.model.id,
            }),
      }
    })

    const content = createMemo(() => {
      const value = message()

      return value ? notice(value) : undefined
    })

    const childID = createMemo(() => {
      const value = message()

      if (value?.type !== "synthetic" || value.metadata?.source !== "subagent") return
      const id = value.metadata.childID

      if (Predicate.isString(id) && id) return id
    })

    const href = createMemo(() => {
      const id = childID()

      if (id) return data.sessionHref?.(id)
    })

    const clickable = createMemo(() => !!(childID() && (data.navigateToSession || href())))

    const open = () => {
      const id = childID()

      if (id) data.navigateToSession?.(id)
    }

    const navigate = (event: MouseEvent) => {
      if (!childID() || !data.navigateToSession) return

      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      open()
    }

    const navigateKey = (event: KeyboardEvent) => {
      if (!clickable() || href()) return

      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      open()
    }

    return (
      <>
        <Show when={compaction()}>
          {(message) => (
            <div data-slot="session-turn-message-container" class={`w-full ${inset()}`}>
              <div data-slot="session-turn-compaction">
                <SessionCompactionMessage message={message()} error={compactionError()} />
              </div>
            </div>
          )}
        </Show>
        <Show
          when={moved()}
          fallback={
            <Show
              when={model()}
              fallback={
                <Show when={content()}>
                  {(content) => (
                    <Show
                      when={content().items?.length}
                      fallback={
                        <Dynamic
                          component={href() ? "a" : "div"}
                          data-slot="session-timeline-notice"
                          class={`block w-full truncate ${props.grouped ? "py-1" : "pt-3 pb-1"} text-13-regular leading-text-compact text-text-weak ${inset()}`}
                          classList={{ "cursor-pointer": clickable() }}
                          href={href()}
                          role={clickable() && !href() ? "link" : undefined}
                          tabIndex={clickable() && !href() ? 0 : undefined}
                          onClick={navigate}
                          onKeyDown={navigateKey}
                        >
                          <bdi
                            dir="auto"
                            class="font-[530]"
                            classList={{ "text-v2-text-text-faint": message()?.type === "agent-switched" }}
                          >
                            {content().label}
                          </bdi>
                          <Show when={content().data}>
                            {(data) => (
                              <span classList={{ "ms-2": message()?.type === "agent-switched" }}>
                                <Show when={message()?.type !== "agent-switched"}>{" · "}</Show>
                                <bdi dir="auto">{data()}</bdi>
                              </span>
                            )}
                          </Show>
                        </Dynamic>
                      }
                    >
                      <div data-slot="session-timeline-notice" class={`w-full py-1 ${inset()}`}>
                        <div class="flex min-h-5 min-w-0 items-center gap-2 overflow-hidden">
                          <bdi
                            dir="auto"
                            class="shrink-0 text-[13px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
                          >
                            {content().label}
                          </bdi>
                          <For each={content().items}>
                            {(item) => (
                              <bdi
                                dir="auto"
                                class="min-w-0 truncate text-[13px] font-[440] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
                              >
                                {item}
                              </bdi>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>
                  )}
                </Show>
              }
            >
              {(model) => (
                <div data-slot="session-timeline-notice" data-type="model-switched" class={`w-full py-2 ${inset()}`}>
                  <TimelineSeparator label={model().label} providerID={model().providerID} variant={model().variant} />
                </div>
              )}
            </Show>
          }
        >
          {(message) => (
            <div data-slot="session-timeline-notice" data-type="location-switched" class={`w-full py-2 ${inset()}`}>
              <TimelineSeparator
                label={i18n.t("ui.sessionTimeline.notice.movedTo")}
                value={message().location.directory}
                tooltip={i18n.t("ui.sessionTimeline.notice.movedTooltip")}
              />
            </div>
          )}
        </Show>
      </>
    )
  }

  function Shell(props: { messageID: string; grouped?: boolean }) {
    const message = createMemo(() => {
      const value = input.projection.messageByID().get(props.messageID)

      return value?.type === "shell" ? value : undefined
    })

    const defaultOpen = createMemo(() => {
      if (!input.timelineDetail) return input.shellToolDefaultOpen()
      const value = message()

      return (
        input.timelineDetail().shell.details === "expanded" ||
        (input.timelineDetail().shell.placement === "hidden" &&
          (value?.status === "timeout" || (value?.status === "exited" && value.exit !== undefined && value.exit !== 0)))
      )
    })

    return (
      <Show when={message()}>
        {(message) => (
          <div data-slot="session-turn-message-container" class={`w-full ${props.grouped ? "" : padding()}`}>
            <SessionShellMessage
              message={message()}
              defaultOpen={defaultOpen()}
              open={input.disclosure.value(message().id) ?? (input.timelineDetail ? defaultOpen() : undefined)}
              onOpenChange={(open) => input.disclosure.set(message().id, open)}
            />
          </div>
        )}
      </Show>
    )
  }

  function TurnDiff(props: { row: TimelineRow.TurnDiff; onSizeChange?: () => void }) {
    const render = ToolRegistry.render("patch") ?? GenericTool
    // Until the diff loads, list the paths the turn's steps recorded, without change counts.
    const turn = () => ({ sessionID: input.sessionID(), from: props.row.from })
    const diffs = () => data.turnDiff?.get(turn())
    const paths = () => diffs()?.map((diff) => diff.file) ?? props.row.files
    const showAllKey = () => `turn-diff:${props.row.messageID}`
    const showAll = () => input.disclosure.value(showAllKey()) === true
    const limit = <T,>(items: readonly T[]) => (showAll() ? items : items.slice(0, turnDiffFileLimit))
    const overflow = () => paths().length > turnDiffFileLimit
    const fileKey = (path: string) => `turn-diff:${props.row.messageID}:file:${path}`

    createEffect(() => data.turnDiff?.load(turn()))

    return (
      <Show when={data.turnDiff && paths().length > 0}>
        <div data-slot="session-turn-diffs" class="flex flex-col gap-2 pt-4">
          <div class="flex h-6 min-w-0 items-center gap-2">
            <span class="text-14-medium text-text-strong tabular-nums">
              {i18n.plural("ui.sessionTurn.diffs.changed", paths().length)}
            </span>
            <DiffChanges changes={[...(diffs() ?? [])]} />
            <Show when={overflow()}>
              <button
                type="button"
                class="ml-auto text-14-regular text-text-interactive-base"
                onClick={() => input.disclosure.set(showAllKey(), !showAll())}
              >
                {showAll() ? i18n.t("ui.sessionTurn.diffs.showLess") : i18n.t("ui.sessionTurn.diffs.showAll")}
              </button>
            </Show>
          </div>
          <Dynamic
            component={render}
            tool="patch"
            input={{}}
            metadata={{ files: limit(diffs() ?? []) }}
            pendingFiles={diffs() ? undefined : limit(props.row.files)}
            status="completed"
            fileOpen={(path: string) => input.disclosure.value(fileKey(path))}
            onFileOpenChange={(path: string, open: boolean) => input.disclosure.set(fileKey(path), open)}
            deferContent
            virtualizeDiff={false}
            onContentRendered={props.onSizeChange}
          />
        </div>
      </Show>
    )
  }

  const render = (row: Accessor<TimelineRow.TimelineRow>, onSizeChange?: () => void) => {
    if (Predicate.isTagged(row(), "TurnGap")) return <div data-timeline-row="TurnGap" aria-hidden="true" />

    if (Predicate.isTagged(row(), "Activity")) {
      const current = () => {
        const value = row()
        if (!Predicate.isTagged(value, "Activity")) throw new Error("Expected an activity timeline row")
        return value
      }
      const activityProjection = createMemo(() => {
        const msgs = input.projection.assistantMessagesByParent().get(current().userMessageID) ?? []
        return projectActivities(msgs, input.status())
      })
      const group = () => activityProjection().activeGroup ?? activityProjection().groups[0]
      return (
        <Show when={group()}>
          {(g) => (
            <Frame row={current()}>
              <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
                <AgentActivityTimeline group={g()} />
              </div>
            </Frame>
          )}
        </Show>
      )
    }

    if (Predicate.isTagged(row(), "UserMessage")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "UserMessage")) throw new Error("Expected a user-message timeline row")

        return value
      }

      const message = createMemo(() => {
        const value = input.projection.messageByID().get(current().userMessageID)

        return value?.type === "user" ? value : undefined
      })

      const context = createMemo(() => input.projection.userContextByID().get(current().userMessageID))

      return (
        <Frame row={current()}>
          <Show when={message()}>
            {(message) => {
              const presentation = () => input.presentation(message())

              return (
                <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
                  <div
                    data-slot="session-turn-message-content"
                    data-quote-message-id={message().id}
                    data-quote-role="user"
                    aria-live="off"
                  >
                    <MessageHeading role="user" at={message().time.created} />
                    <SessionUserMessage
                      sessionID={input.sessionID()}
                      message={message()}
                      displayText={presentation()?.displayText}
                      comments={presentation()?.comments}
                      references={presentation()?.references}
                      voice={presentation()?.voice}
                      historicalAgent={context()?.agent ?? ""}
                      historicalModel={context()?.model ?? { id: "", providerID: "" }}
                      actions={input.actions}
                    />
                    <ConversationMessageActions
                      sessionID={input.sessionID()}
                      message={{
                        id: message().id,
                        role: "user",
                        text: presentation()?.displayText ?? message().text,
                        at: message().time.created,
                      }}
                    />
                  </div>
                </div>
              )
            }}
          </Show>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Shell")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Shell")) throw new Error("Expected a shell timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <Shell messageID={current().messageID} />
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Notice")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Notice")) throw new Error("Expected a notice timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <Notice messageID={current().messageID} />
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "TurnDivider")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "TurnDivider")) throw new Error("Expected a turn-divider timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-compaction">
              <div class="py-2">
                <TimelineSeparator label={i18n.t("ui.message.interrupted")} />
              </div>
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "CompactionQueued")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "CompactionQueued")) throw new Error("Expected a queued-compaction timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-compaction">
              <SessionCompactionQueued />
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "AssistantPart")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "AssistantPart")) throw new Error("Expected an assistant-part timeline row")

        return value
      }

      // Construct once per row key, not inside JSX that reruns when group refs change.
      const content = renderAssistant(current, onSizeChange)
      const joined = () => assistantCards().get(TimelineRow.key(current())) ?? false
      const activity = () => noticesOnly(current())
      const createdAt = createMemo(() => {
        const group = current().group
        const messageID = group.type === "part" ? group.ref.messageID : group.refs[0]?.messageID
        const message = messageID ? input.projection.messageByID().get(messageID) : undefined

        return message?.time.created
      })

      // While the model writes, the reply carries its own status line. A completed, cancelled or
      // failed message stops it, because its timing and error already say what happened.
      const responding = createMemo(() => {
        const group = current().group
        const messageID = group.type === "part" ? group.ref.messageID : group.refs[0]?.messageID
        const message = messageID ? input.projection.messageByID().get(messageID) : undefined
        const part = group.type === "part" && message ? Timeline.resolveContent(message, group.ref.partID) : undefined

        if (!message || message.type !== "assistant" || message.error) return false
        if (part?.type !== "text" || !part.text.trim()) return false
        // Text exists and the message is not complete: the model is writing the rest of that text.
        if (message.time.completed !== undefined) return false

        return (
          workingTurn(current().userMessageID) &&
          input.projection.lastAssistantGroupKey().get(current().userMessageID) === group.key
        )
      })

      return (
        <Frame row={current()} joined={joined()} noticesOnly={activity()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div
              data-slot="session-turn-assistant-content"
              aria-hidden={workingTurn(current().userMessageID) && !approvalPending()}
            >
              <Show when={!joined() && !activity() && createdAt()}>
                {(at) => <MessageHeading role="assistant" at={at()} />}
              </Show>
              {content}
              <Show when={responding()}>
                <div
                  data-slot="session-turn-responding"
                  role="status"
                  aria-label={i18n.t("ui.sessionTurn.status.responding")}
                >
                  <SessionProgressIndicatorV2 class="shrink-0" />
                  <TextShimmer text={i18n.t("ui.sessionTurn.status.responding")} active />
                </div>
              </Show>
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Thinking")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Thinking")) throw new Error("Expected a thinking timeline row")

        return value
      }

      const content = createMemo(() => {
        const ref = current().ref
        const content = Timeline.resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

        return content?.type === "reasoning" ? content : undefined
      })

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-thinking-row">
              <Show when={content()}>
                {(content) => (
                  <AssistantReasoningContent
                    id={current().ref.partID}
                    content={content()}
                    streaming
                    defaultOpen={
                      input.timelineDetail
                        ? input.timelineDetail().thinking.details === "expanded"
                        : input.reasoningMode() === "full"
                    }
                    open={
                      input.disclosure.value(current().ref.partID) ??
                      (input.timelineDetail ? input.timelineDetail().thinking.details === "expanded" : undefined)
                    }
                    onOpenChange={(open) => input.disclosure.set(current().ref.partID, open)}
                    onContentRendered={onSizeChange}
                  />
                )}
              </Show>
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "TurnDiff")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "TurnDiff")) throw new Error("Expected a turn-diff timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <TurnDiff row={current()} onSizeChange={onSizeChange} />
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Retry")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Retry")) throw new Error("Expected a retry timeline row")

        return value
      }

      const status = createMemo(() => {
        const retry = (
          input.projection.assistantMessagesByParent().get(current().userMessageID) ?? emptyAssistantMessages
        ).at(-1)?.retry

        if (!retry) return input.status()

        return { type: "retry" as const, attempt: retry.attempt, message: retry.error.message, next: retry.at }
      })

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <SessionRetry status={status()} show={input.projection.activeMessageID() === current().userMessageID} />
          </div>
        </Frame>
      )
    }

    const current = () => {
      const value = row()

      if (!Predicate.isTagged(value, "Error")) throw new Error("Expected an error timeline row")

      return value
    }

    const freeLimit = createMemo(() => {
      if (current().kind !== "free-limit") return
      const at = current().resetAt

      if (at === undefined || !Number.isFinite(at) || Number.isNaN(new Date(at).getTime()))
        return i18n.t("ui.sessionTurn.freeLimit.title")

      const now = Date.now()
      const sameDay = new Date(at).toDateString() === new Date(now).toDateString() && at - now < 86_400_000

      const time = new Intl.DateTimeFormat(
        i18n.locale(),
        sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
      ).format(at)

      return i18n.t("ui.sessionTurn.freeLimit.lineReset", { time })
    })

    return (
      <Frame row={current()}>
        <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
          <Show when={freeLimit()} fallback={<SessionError message={current().text} />}>
            {(text) => (
              <div
                role="status"
                class="text-[13px] font-[440] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted"
              >
                {text()}
              </div>
            )}
          </Show>
        </div>
      </Frame>
    )
  }

  function Row(props: { row: Accessor<TimelineRow.TimelineRow>; onSizeChange?: () => void }) {
    return (
      <Show when={TimelineRow.key(props.row())} keyed>
        {(_key) => render(props.row, props.onSizeChange)}
      </Show>
    )
  }

  return { Row }
}

function capitalizeAgent(agent: string) {
  return agent.slice(0, 1).toUpperCase() + agent.slice(1)
}

function outcomeNoticeKey(state: string | undefined) {
  if (state === "error") return "ui.sessionTimeline.notice.failed"

  if (state === "cancelled") return "ui.sessionTimeline.notice.cancelled"

  return "ui.sessionTimeline.notice.finished"
}
