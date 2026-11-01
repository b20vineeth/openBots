import { useI18n, type UiI18nOrdinaryKey } from "@openbots/ui/context/i18n"
import { Icon, type IconProps } from "@openbots/ui/icon"
import { For, Show, createMemo, createSignal, createUniqueId } from "solid-js"
import type { TodoPlanItem, TodoStatus } from "../message/current-tool-state"

const statusKeys: Record<TodoStatus, UiI18nOrdinaryKey> = {
  pending: "ui.sessionTodo.status.pending",
  in_progress: "ui.sessionTodo.status.inProgress",
  completed: "ui.sessionTodo.status.completed",
  failed: "ui.sessionTodo.status.failed",
  blocked: "ui.sessionTodo.status.blocked",
  cancelled: "ui.sessionTodo.status.cancelled",
}

const statusFallbacks: Record<TodoStatus, string> = {
  pending: "Pending",
  in_progress: "In progress",
  completed: "Completed",
  failed: "Failed",
  blocked: "Blocked",
  cancelled: "Cancelled",
}

const statusIcons: Partial<Record<TodoStatus, IconProps["name"]>> = {
  completed: "check",
  failed: "circle-exclamation",
  blocked: "lock",
  cancelled: "circle-xmark",
}

export function SessionTodoCard(props: { todos: readonly TodoPlanItem[] }) {
  const i18n = useI18n()
  const [open, setOpen] = createSignal(true)
  const listID = createUniqueId()

  // A locale without these labels yet falls back to English instead of an empty header.
  const text = (key: UiI18nOrdinaryKey, source: string, params?: Record<string, string | number>) =>
    i18n.t(key, params) || source

  const completed = createMemo(() => props.todos.filter((todo) => todo.status === "completed").length)
  const needsAttention = createMemo(() =>
    props.todos.some((todo) => todo.status === "failed" || todo.status === "blocked"),
  )
  const progress = createMemo(() => Math.round((completed() / props.todos.length) * 100))
  const statusLabel = (status: TodoStatus) => text(statusKeys[status], statusFallbacks[status])

  return (
    <section data-component="session-todo" data-open={open() ? "true" : "false"}>
      <button
        type="button"
        data-slot="session-todo-header"
        aria-expanded={open()}
        aria-controls={listID}
        onClick={() => setOpen(!open())}
      >
        <span data-slot="session-todo-heading">
          <span data-slot="session-todo-title">{text("ui.sessionTodo.title", "To-Dos")}</span>
          <span data-slot="session-todo-separator" aria-hidden="true">
            ·
          </span>
          <span data-slot="session-todo-progress-label">
            {text("ui.sessionTodo.progress", `${completed()}/${props.todos.length} completed`, {
              completed: completed(),
              total: props.todos.length,
            })}
          </span>
          <Show when={needsAttention()}>
            <span
              data-slot="session-todo-attention"
              role="img"
              aria-label={text("ui.sessionTodo.needsAttention", "Some tasks failed or are blocked")}
            >
              <Icon name="circle-exclamation" size="small" />
            </span>
          </Show>
        </span>
        <span data-slot="session-todo-bar" aria-hidden="true">
          <span data-slot="session-todo-bar-fill" style={{ width: `${progress()}%` }} />
        </span>
        <span data-slot="session-todo-chevron" aria-hidden="true">
          <Icon name="chevron-down" size="small" />
        </span>
      </button>
      <Show when={open()}>
        <ul data-slot="session-todo-list" id={listID}>
          <For each={props.todos}>
            {(todo) => (
              <li data-slot="session-todo-item" data-status={todo.status}>
                <span data-slot="session-todo-marker" role="img" aria-label={statusLabel(todo.status)}>
                  <Show when={statusIcons[todo.status]} fallback={<span data-slot="session-todo-dot" />}>
                    {(name) => <Icon name={name()} size="small" />}
                  </Show>
                </span>
                <span data-slot="session-todo-text">{todo.content}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  )
}
