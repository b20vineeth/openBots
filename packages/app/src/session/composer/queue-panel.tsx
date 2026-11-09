import { createMemo, createSignal, For, Show } from "solid-js"
import { DragDropProvider, PointerSensor } from "@dnd-kit/solid"
import { isSortable, useSortable } from "@dnd-kit/solid/sortable"
import { AutoScroller, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { RestrictToElement } from "@dnd-kit/dom/modifiers"
import { arrayMove } from "@dnd-kit/helpers"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { OpenBotsDialog } from "@openbots/ui/openbots-dialog"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import type { RunningPromptRow, SessionQueueView } from "./queue"

// The Message Queue above the composer: the prompt the conversation is working on and the prompts
// waiting behind it, in the order they will run. The panel slides under the composer card (negative
// margin, opaque composer background) so the two read as one attached surface.
export function SessionQueuePanel(props: { queue: SessionQueueView }) {
  const language = useLanguage()
  const dialog = useDialog()
  const [collapsed, setCollapsed] = createSignal(false)
  const count = () => props.queue.rows().length
  const ids = () => props.queue.rows().map((row) => row.id)
  const running = () => props.queue.running()
  const total = () => count() + (running() ? 1 : 0)
  let listRef!: HTMLDivElement

  const clear = () => {
    const waiting = count()

    if (!waiting) return
    void dialog.show(() => (
      <OpenBotsDialog
        type="delete"
        title={language.t("session.queue.clearTitle")}
        description={language.plural("session.queue.clearBody", waiting)}
        confirmLabel={language.t("session.queue.clearConfirm")}
        cancelLabel={language.t("common.cancel")}
        onConfirm={() => {
          void props.queue.clear()
          dialog.close()
        }}
        onCancel={() => dialog.close()}
      />
    ))
  }

  const copy = (text: string) => {
    if (!text) return
    void navigator.clipboard.writeText(text).then(
      () => showToast({ title: language.t("session.queue.copied") }),
      () => showToast({ title: language.t("common.requestFailed") }),
    )
  }

  // A pointer drag and these buttons share one reorder path, so the queue order stays the single
  // source of truth and keyboard users move prompts without a drag.
  const move = (index: number, offset: -1 | 1) => {
    const order = [...ids()]
    const target = index + offset

    if (target < 0 || target >= order.length) return
    ;[order[index], order[target]] = [order[target], order[index]]
    void props.queue.reorder(order)
  }

  return (
    <Show when={count() > 0}>
      <div
        data-component="session-queue-panel"
        class="relative z-0 -mb-3 rounded-xl bg-v2-background-bg-base px-1.5 pt-1.5 shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
        // Match the composer overlap so the scroll crop meets the input edge.
        classList={{ "pb-3": !collapsed() && total() > 3, "pb-[18px]": collapsed() || total() <= 3 }}
      >
        <div data-slot="session-queue-header" class="flex h-8 items-center justify-between gap-2 ps-1.5 pe-1">
          <div class="flex min-w-0 items-center gap-2">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class="size-3.5 shrink-0 text-v2-text-text-muted">
              <path
                d="M8 2.25 14 5.25 8 8.25 2 5.25 8 2.25Z"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
              <path
                d="m2.5 8.5 5.5 3 5.5-3"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span
              data-slot="session-queue-title"
              class="truncate text-[13px] font-[530] leading-[var(--line-height-compact)] text-v2-text-text-base"
            >
              {language.t("session.queue.title")}
            </span>
            <span
              data-slot="session-queue-count"
              class="shrink-0 rounded-md bg-v2-overlay-simple-overlay-hover px-1.5 py-0.5 text-[11px] font-[530] leading-none text-v2-text-text-muted [font-variant-numeric:tabular-nums]"
            >
              {language.plural("session.queue.count", count())}
            </span>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <Show when={running()}>
              <span
                data-slot="session-queue-running-status"
                class="me-1 flex items-center gap-1 text-[11px] font-[530] leading-none text-v2-state-fg-info [font-variant-numeric:tabular-nums]"
              >
                <Icon name="status-active" size="small" />
                {language.plural("session.queue.running", 1)}
              </span>
            </Show>
            <Show when={count() > 1}>
              <Tooltip placement="top" value={language.t("session.queue.clear")}>
                <IconButton
                  data-action="session-queue-clear"
                  type="button"
                  size="small"
                  variant="ghost-muted"
                  icon={<Icon name="outline-trash" />}
                  disabled={props.queue.busy()}
                  aria-label={language.t("session.queue.clear")}
                  onClick={clear}
                />
              </Tooltip>
            </Show>
            <Tooltip
              placement="top"
              value={language.t(collapsed() ? "session.queue.expand" : "session.queue.collapse")}
            >
              <IconButton
                data-action="session-queue-collapse"
                type="button"
                size="small"
                variant="ghost-muted"
                icon={
                  <span class={collapsed() ? undefined : "rotate-180"}>
                    <Icon name="outline-chevron-down" />
                  </span>
                }
                aria-label={language.t(collapsed() ? "session.queue.expand" : "session.queue.collapse")}
                aria-expanded={!collapsed()}
                aria-controls="session-queue-list"
                onClick={() => setCollapsed(!collapsed())}
              />
            </Tooltip>
          </div>
        </div>
        {/* Collapsing unmounts the sortable list, so no drag can survive into a hidden panel. */}
        <Show when={!collapsed()}>
          <Show when={running()} keyed>
            {(entry) => <SessionQueueRunningRow entry={entry} stop={props.queue.stop} />}
          </Show>
          <DragDropProvider
            sensors={(defaults) => [
              ...defaults.filter((sensor) => sensor !== PointerSensor),
              PointerSensor.configure({
                activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })],
              }),
            ]}
            modifiers={[RestrictToVerticalAxis, RestrictToElement.configure({ element: () => listRef })]}
            plugins={(defaults) => [
              ...defaults.filter((plugin) => plugin !== AutoScroller && plugin !== Feedback),
              AutoScroller.configure({ acceleration: 8, threshold: { x: 0, y: 0.05 } }),
              Feedback.configure({ dropAnimation: null }),
            ]}
            onDragEnd={(event) => {
              const source = event.operation.source

              if (event.canceled || !isSortable(source)) return

              if (source.initialIndex === source.index) return
              void props.queue.reorder(
                arrayMove(
                  props.queue.rows().map((row) => row.id),
                  source.initialIndex,
                  source.index,
                ),
              )
            }}
          >
            {/* Keyed on row IDs so store updates move row elements instead of
                remounting them, which would kill an in-flight drag. */}
            {/* Three two-line rows, three 1px gaps, and half a row hint at more queued prompts. */}
            <div
              ref={listRef}
              id="session-queue-list"
              class="flex flex-col gap-px"
              classList={{ "max-h-[188px] overflow-y-auto": total() > 3 }}
              style={{
                "mask-image":
                  total() > 3
                    ? "linear-gradient(to bottom, transparent, black 8px, black calc(100% - 12px), transparent)"
                    : undefined,
              }}
            >
              <For each={props.queue.rows().map((row) => row.id)}>
                {(id, index) => (
                  <SessionQueueRow
                    queue={props.queue}
                    id={id}
                    index={index()}
                    count={count()}
                    onCopy={copy}
                    onMove={move}
                  />
                )}
              </For>
            </div>
          </DragDropProvider>
        </Show>
      </div>
    </Show>
  )
}

// The prompt being executed right now. It reports progress through the existing running state and
// stops through the existing interruption path; it never offers queue actions the backend cannot
// perform on delivered work.
function SessionQueueRunningRow(props: { entry: RunningPromptRow; stop: () => void }) {
  const language = useLanguage()

  return (
    <div
      data-component="session-queue-running-row"
      class="flex items-start justify-between gap-2 rounded-md bg-v2-overlay-simple-overlay-hover px-1.5 py-1.5"
    >
      <div class="flex min-w-0 flex-1 items-start gap-2">
        <span class="mt-0.5 shrink-0 text-v2-state-fg-info">
          <Icon name="status-active" />
        </span>
        <div class="min-w-0 flex-1">
          <p
            data-slot="session-queue-running-text"
            class="line-clamp-2 text-[13px] font-[440] leading-[var(--line-height-compact)] text-v2-text-text-base [overflow-wrap:anywhere]"
          >
            {props.entry.text ||
              (props.entry.attachments
                ? language.plural("session.queue.attachments", props.entry.attachments)
                : "")}
          </p>
          <Show when={props.entry.attachments > 0 && props.entry.text}>
            <p class="mt-0.5 text-[11px] leading-none text-v2-text-text-faint">
              {language.plural("session.queue.attachments", props.entry.attachments)}
            </p>
          </Show>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span
          data-slot="session-queue-running-badge"
          class="rounded-md bg-v2-state-bg-info px-1.5 py-0.5 text-[11px] font-[530] leading-none text-v2-state-fg-info"
        >
          {language.t("session.queue.state.running")}
        </span>
        <Button
          data-action="session-queue-stop"
          type="button"
          size="small"
          variant="ghost-faint"
          class="![font-weight:530]"
          onClick={props.stop}
        >
          {language.t("session.queue.stop")}
        </Button>
      </div>
    </div>
  )
}

function SessionQueueRow(props: {
  queue: SessionQueueView
  id: string
  index: number
  count: number
  onCopy: (text: string) => void
  onMove: (index: number, offset: -1 | 1) => void
}) {
  const language = useLanguage()
  const [expanded, setExpanded] = createSignal(false)
  const row = createMemo(() => props.queue.rows().find((entry) => entry.id === props.id))
  const editing = () => props.queue.editing() === props.id
  // While the turn is stopped the queue stays parked, so the first prompt
  // shows its actions without hover and its label reads Send: that is how a
  // parked queue resumes.
  const active = () => !props.queue.working() && props.index === 0

  const sortable = useSortable({
    get id() {
      return props.id
    },
    get index() {
      return props.index
    },
    get disabled() {
      return props.queue.busy()
    },
  })

  return (
    <Show when={row()} keyed>
      {(entry) => (
        <div
          ref={sortable.ref}
          data-component="session-queue-row"
          class="group/queue-row flex shrink-0 items-start justify-between gap-2 rounded-md py-1.5 ps-1 pe-1.5"
          classList={{
            "bg-v2-overlay-simple-overlay-hover": editing(),
            "opacity-60": sortable.isDragSource(),
          }}
        >
          <div class="flex min-w-0 flex-1 items-start gap-2">
            {/* The position doubles as the drag handle, so the order is readable without hovering. */}
            <button
              ref={sortable.handleRef}
              type="button"
              data-slot="session-queue-position"
              class="mt-[3px] grid size-5 shrink-0 cursor-grab touch-none place-items-center rounded-sm text-[11px] font-[530] tabular-nums leading-none text-v2-text-text-faint before:content-['#'] hover:text-v2-text-text-muted"
              aria-label={language.t("session.queue.reorder")}
            >
              {props.index + 1}
            </button>
            <div class="min-w-0 flex-1">
              <button
                type="button"
                data-action="session-queue-edit"
                dir="auto"
                disabled={props.queue.busy()}
                class="w-full min-w-0 rounded-sm text-start text-[13px] font-[440] leading-[var(--line-height-compact)]"
                classList={{
                  "text-v2-text-text-faint": editing(),
                  "cursor-text text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover [overflow-wrap:anywhere]":
                    !editing(),
                  "line-clamp-2": !expanded(),
                  "whitespace-pre-wrap": expanded(),
                }}
                onClick={() => props.queue.edit(props.id)}
              >
                {entry.text ||
                  (entry.attachments ? language.plural("session.queue.attachments", entry.attachments) : "")}
              </button>
              <div class="mt-0.5 flex items-center gap-2">
                <Show when={entry.attachments > 0 && !!entry.text}>
                  <span class="text-[11px] leading-none text-v2-text-text-faint">
                    {language.plural("session.queue.attachments", entry.attachments)}
                  </span>
                </Show>
                <Show when={entry.text.length > 160 || entry.text.includes("\n")}>
                  <button
                    type="button"
                    data-action="session-queue-details"
                    class="flex items-center gap-0.5 rounded-sm text-[11px] leading-none text-v2-text-text-faint hover:text-v2-text-text-muted"
                    aria-expanded={expanded()}
                    aria-label={language.t(expanded() ? "session.queue.detailsHide" : "session.queue.details")}
                    onClick={() => setExpanded(!expanded())}
                  >
                    <span class={expanded() ? "rotate-180" : undefined}>
                      <Icon name="outline-chevron-down" size="small" />
                    </span>
                  </button>
                </Show>
              </div>
            </div>
          </div>
          <div class="flex shrink-0 items-start gap-1.5">
            <div
              data-slot="session-queue-secondary-actions"
              class="flex items-center gap-1"
              classList={{
                "opacity-0 focus-within:opacity-100 group-hover/queue-row:opacity-100 [@media(hover:none)]:opacity-100":
                  !active() && !editing(),
                "pointer-events-none": props.queue.busy(),
              }}
            >
              <Show when={!editing() && props.count > 1}>
                <Tooltip placement="top" value={language.t("session.queue.moveUp")}>
                  <IconButton
                    data-action="session-queue-move-up"
                    type="button"
                    size="small"
                    variant="ghost-muted"
                    icon={
                      <span class="rotate-180">
                        <Icon name="outline-chevron-down" />
                      </span>
                    }
                    disabled={props.queue.busy() || props.index === 0}
                    aria-label={language.t("session.queue.moveUp")}
                    onClick={() => props.onMove(props.index, -1)}
                  />
                </Tooltip>
                <Tooltip placement="top" value={language.t("session.queue.moveDown")}>
                  <IconButton
                    data-action="session-queue-move-down"
                    type="button"
                    size="small"
                    variant="ghost-muted"
                    icon={<Icon name="outline-chevron-down" />}
                    disabled={props.queue.busy() || props.index === props.count - 1}
                    aria-label={language.t("session.queue.moveDown")}
                    onClick={() => props.onMove(props.index, 1)}
                  />
                </Tooltip>
              </Show>
              <Show when={!editing()}>
                <Tooltip
                  placement="top"
                  inactive={!props.queue.working()}
                  value={language.t("session.queue.steerTooltip")}
                >
                  <Button
                    data-action="session-queue-steer"
                    type="button"
                    size="small"
                    variant="ghost-faint"
                    icon="arrow-up"
                    disabled={props.queue.busy()}
                    class="![font-weight:530]"
                    onClick={() => void props.queue.steer(props.id)}
                  >
                    {props.queue.working() ? language.t("session.queue.steer") : language.t("session.queue.send")}
                  </Button>
                </Tooltip>
                <Show when={entry.text}>
                  <Tooltip placement="top" value={language.t("session.queue.copy")}>
                    <IconButton
                      data-action="session-queue-copy"
                      type="button"
                      size="small"
                      variant="ghost-muted"
                      icon={<Icon name="outline-copy" />}
                      aria-label={language.t("session.queue.copy")}
                      onClick={() => props.onCopy(entry.text)}
                    />
                  </Tooltip>
                </Show>
                <Tooltip placement="top" value={language.t("session.queue.undo")}>
                  <IconButton
                    data-action="session-queue-undo"
                    type="button"
                    size="small"
                    variant="ghost-muted"
                    icon={<Icon name="outline-undo" />}
                    disabled={props.queue.busy()}
                    aria-label={language.t("session.queue.undo")}
                    onClick={() => props.queue.undo(props.id)}
                  />
                </Tooltip>
              </Show>
            </div>
            <span
              data-slot="session-queue-queued-badge"
              class="mt-0.5 rounded-md bg-v2-overlay-simple-overlay-hover px-1.5 py-0.5 text-[11px] font-[530] leading-none text-v2-text-text-muted"
            >
              {language.t("session.queue.state.queued")}
            </span>
            <div class="flex items-center gap-1" classList={{ "pointer-events-none": props.queue.busy() }}>
              <Tooltip placement="top" value={language.t("session.queue.edit")}>
                <IconButton
                  data-action="session-queue-edit-button"
                  type="button"
                  size="small"
                  variant="ghost-muted"
                  icon={<Icon name="edit" />}
                  disabled={props.queue.busy()}
                  aria-label={language.t("session.queue.edit")}
                  onClick={() => void props.queue.edit(props.id)}
                />
              </Tooltip>
              <Tooltip placement="top" value={language.t("session.queue.remove")}>
                <IconButton
                  data-action="session-queue-remove"
                  type="button"
                  size="small"
                  variant="ghost-muted"
                  icon={<Icon name="outline-xmark" />}
                  disabled={props.queue.busy()}
                  aria-label={language.t("session.queue.remove")}
                  onClick={() => void props.queue.remove(props.id)}
                />
              </Tooltip>
            </div>
          </div>
        </div>
      )}
    </Show>
  )
}
