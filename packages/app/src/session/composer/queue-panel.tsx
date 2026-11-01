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
import type { SessionQueueView } from "./queue"

// Pullout above the composer listing the prompts queued behind the current
// turn. The panel slides under the composer card (negative margin, opaque
// composer background) so the two read as one attached surface.
export function SessionQueuePanel(props: { queue: SessionQueueView }) {
  const language = useLanguage()
  const dialog = useDialog()
  const [collapsed, setCollapsed] = createSignal(false)
  const count = () => props.queue.rows().length
  const ids = () => props.queue.rows().map((row) => row.id)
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
        classList={{ "pb-3": !collapsed() && count() > 4, "pb-[18px]": collapsed() || count() <= 4 }}
      >
        <div data-slot="session-queue-header" class="flex h-7 items-center justify-between gap-2 ps-1.5 pe-1">
          <div class="flex min-w-0 items-baseline gap-1.5 text-[11px] font-[530] uppercase leading-[var(--line-height-tight)] tracking-[0.05px] text-v2-text-text-muted [font-variant-numeric:tabular-nums]">
            <span class="truncate">{language.t("session.queue.title")}</span>
            <span aria-hidden="true">·</span>
            <span data-slot="session-queue-count">{language.plural("session.queue.count", count())}</span>
          </div>
          <div class="flex shrink-0 items-center gap-1">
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
            {/* Four 32px rows, four 1px gaps, and half a row hint at more queued prompts. */}
            <div
              ref={listRef}
              id="session-queue-list"
              class="flex flex-col gap-px"
              classList={{ "max-h-[148px] overflow-y-auto": count() > 4 }}
              style={{
                "mask-image":
                  count() > 4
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

function SessionQueueRow(props: {
  queue: SessionQueueView
  id: string
  index: number
  count: number
  onCopy: (text: string) => void
  onMove: (index: number, offset: -1 | 1) => void
}) {
  const language = useLanguage()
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
          class="group/queue-row flex h-8 shrink-0 items-center justify-between gap-2 rounded-md py-1 ps-1 pe-2"
          classList={{
            "bg-v2-overlay-simple-overlay-hover": editing(),
            "opacity-60": sortable.isDragSource(),
          }}
        >
          <div class="flex min-w-0 flex-1 items-center gap-2">
            {/* The position doubles as the drag handle, so the order is readable without hovering. */}
            <button
              ref={sortable.handleRef}
              type="button"
              data-slot="session-queue-position"
              class="grid size-5 shrink-0 cursor-grab touch-none place-items-center rounded-sm text-[11px] font-[530] tabular-nums leading-none text-v2-text-text-faint hover:text-v2-text-text-muted"
              aria-label={language.t("session.queue.reorder")}
            >
              {props.index + 1}
            </button>
            <div class="flex min-w-0 items-center gap-4">
              <button
                type="button"
                data-action="session-queue-edit"
                dir="auto"
                disabled={props.queue.busy()}
                class="max-w-full min-w-0 self-start truncate rounded-sm text-start text-[13px] font-[440] leading-[var(--line-height-compact)]"
                classList={{
                  "text-v2-text-text-faint": editing(),
                  "cursor-text text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover": !editing(),
                }}
                onClick={() => props.queue.edit(props.id)}
              >
                {entry.text ||
                  (entry.attachments ? language.plural("session.queue.attachments", entry.attachments) : "")}
              </button>
              <Show when={entry.attachments && entry.text}>
                <span class="shrink-0 whitespace-nowrap text-[13px] font-[440] leading-[var(--line-height-compact)] text-v2-text-text-muted">
                  {language.plural("session.queue.attachments", entry.attachments)}
                </span>
              </Show>
            </div>
          </div>
          <div
            data-slot="session-queue-actions"
            class="flex shrink-0 items-center gap-1.5"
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
      )}
    </Show>
  )
}
