import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { For, Show, type Component } from "solid-js"
import type { FolderAvailability, FolderError, FolderRow, FolderStatus } from "./project-folders"
import "./project.css"

export type ProjectFoldersLabels = {
  readonly title: string
  readonly description: string
  readonly count: (count: number) => string
  readonly empty: string
  readonly loading: string
  readonly unavailable: string
  readonly primary: string
  readonly makePrimary: string
  readonly reveal: string
  readonly revealUnsaved: string
  readonly folderUnavailable: string
  readonly reconnect: string
  readonly remove: (name: string) => string
  readonly add: string
  readonly saving: string
  readonly retry: string
  readonly error: Record<FolderError["code"], string>
}

export type ProjectFoldersViewProps = {
  readonly status: FolderStatus
  readonly rows: readonly FolderRow[]
  readonly saving: boolean
  readonly error?: FolderError
  readonly labels: ProjectFoldersLabels
  readonly onAdd: () => void
  readonly onReveal?: (directory: string) => void
  /** Reported availability, or undefined while it is unknown. */
  readonly folderState?: (directory: string) => FolderAvailability | undefined
  readonly onReconnect?: (directory: string) => void
  /** False for a folder that is still pending, because it is not yet part of the saved project. */
  readonly canReveal?: (directory: string) => boolean
  readonly onRemove: (directory: string) => void
  readonly onMakePrimary: (directory: string) => void
  /** Present when the last refused change can be attempted again. */
  readonly onRetry?: () => void
}

const errorText = (error: FolderError, labels: ProjectFoldersLabels) => {
  const base = labels.error[error.code]
  return "detail" in error && error.detail ? `${base} ${error.detail}` : base
}

export const ProjectFoldersView: Component<ProjectFoldersViewProps> = (props) => {
  const ready = () => props.status === "ready"
  const revealable = (directory: string) => (props.canReveal ? props.canReveal(directory) : true)

  return (
    <section data-component="project-folders" aria-labelledby="project-folders-title" class="project-folders">
      <div class="project-folders-header">
        <div class="project-folders-copy">
          <h3 id="project-folders-title" class="project-folders-title">
            {props.labels.title}
          </h3>
          <p class="project-folders-description">{props.labels.description}</p>
        </div>
        <Show when={ready()}>
          <span class="project-folders-count">{props.labels.count(props.rows.length)}</span>
        </Show>
      </div>

      <Show
        when={props.status !== "loading"}
        fallback={<p class="project-folders-empty">{props.labels.loading}</p>}
      >
        <ul role="list" class="project-folders-list">
          <For each={props.rows}>
            {(row) => {
              const state = () => props.folderState?.(row.directory)
              const unreachable = () => state() === "missing" || state() === "unavailable"

              return (
                <li
                  class="project-folders-row"
                  data-primary={row.primary}
                  data-availability={state() ?? "unknown"}
                  aria-busy={props.saving ? "true" : undefined}
                >
                  <Icon name="folder" class="project-folders-icon" aria-hidden="true" />
                  <div class="project-folders-row-copy">
                    <span class="project-folders-name">
                      <bdi dir="auto">{row.name}</bdi>
                    </span>
                    <span class="project-folders-path" title={row.directory}>
                      <bdi dir="ltr">{row.directory}</bdi>
                    </span>
                  </div>
                  <Show when={unreachable()}>
                    <span class="project-folders-warning">
                      <Icon name="outline-hexagonal-warning" size="small" aria-hidden="true" />
                      <span>{props.labels.folderUnavailable}</span>
                    </span>
                  </Show>
                  <Show when={ready() && unreachable() && props.onReconnect}>
                    <Button
                      size="small"
                      variant="ghost"
                      icon="refresh"
                      data-action="project-folder-reconnect"
                      disabled={props.saving}
                      onClick={() => props.onReconnect?.(row.directory)}
                    >
                      {props.labels.reconnect}
                    </Button>
                  </Show>
                  <Show when={props.onReveal}>
                    <IconButton
                      size="small"
                      variant="ghost-muted"
                      data-action="project-folder-reveal"
                      data-reveal-pending={!revealable(row.directory)}
                      disabled={props.saving || !revealable(row.directory)}
                      aria-label={revealable(row.directory) ? props.labels.reveal : props.labels.revealUnsaved}
                      title={revealable(row.directory) ? props.labels.reveal : props.labels.revealUnsaved}
                      icon={<Icon name="open-file" />}
                      onClick={() => revealable(row.directory) && props.onReveal?.(row.directory)}
                    />
                  </Show>
                  <Show when={row.primary}>
                    <span class="project-folders-primary">{props.labels.primary}</span>
                  </Show>
                  <Show when={ready() && !row.primary}>
                    <Button
                      size="small"
                      variant="ghost"
                      data-action="project-folder-primary"
                      disabled={props.saving}
                      onClick={() => props.onMakePrimary(row.directory)}
                    >
                      {props.labels.makePrimary}
                    </Button>
                    <IconButton
                      size="small"
                      variant="ghost-muted"
                      data-action="project-folder-remove"
                      disabled={props.saving}
                      aria-label={props.labels.remove(row.name)}
                      icon={<Icon name="close" />}
                      onClick={() => props.onRemove(row.directory)}
                    />
                  </Show>
                </li>
              )
            }}
          </For>
        </ul>
        <Show when={props.rows.length === 0}>
          <p class="project-folders-empty">{props.labels.empty}</p>
        </Show>
      </Show>

      <Show when={props.status === "missing"}>
        <p class="project-folders-note">{props.labels.unavailable}</p>
      </Show>

      <Show when={props.error}>
        {(error) => (
          <div role="alert" class="project-folders-error">
            <span>{errorText(error(), props.labels)}</span>
            <Show when={props.onRetry && error().code === "save"}>
              <Button size="small" variant="ghost" data-action="project-folders-retry" onClick={() => props.onRetry?.()}>
                {props.labels.retry}
              </Button>
            </Show>
          </div>
        )}
      </Show>

      <Show when={ready()}>
        <div class="project-folders-actions">
          <Button
            size="small"
            variant="outline"
            icon="plus"
            data-action="project-folder-add"
            disabled={props.saving}
            onClick={() => props.onAdd()}
          >
            {props.labels.add}
          </Button>
          <Show when={props.saving}>
            <span role="status" aria-live="polite" class="project-folders-saving">
              {props.labels.saving}
            </span>
          </Show>
        </div>
      </Show>
    </section>
  )
}
