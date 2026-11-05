import { Show, type Component } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { LocalProject } from "@/shell/state/layout"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useRevealProject } from "@/home/projects/reveal"

export const ProjectOptions: Component<{
  server: ServerConnection.Any
  project: LocalProject
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onOpenSettings?: () => void
  onRename?: () => void
  onRemove?: () => void
  onClose?: () => void
  class?: string
  size?: "small" | "normal" | "large"
}> = (props) => {
  const language = useLanguage()
  const global = useGlobal()
  const platform = usePlatform()
  const revealProject = useRevealProject()
  const context = () => global.ensureServerCtx(props.server)

  const directories = () => [props.project.worktree, ...(props.project.sandboxes ?? [])]

  const hasUnread = () => directories().some((directory) => context().notification.project.hasUnread(directory))

  const clearNotifications = () => {
    const notification = context().notification
    directories().forEach((directory) => notification.project.markViewed(directory))
  }

  const close = () => {
    context().projects.close(props.project.worktree)
    props.onClose?.()
  }

  return (
    <Menu
      gutter={4}
      modal={false}
      placement="bottom-end"
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <Menu.Trigger
        as={IconButton}
        variant="ghost-muted"
        size={props.size ?? "small"}
        class={props.class}
        icon={<Icon name="outline-dots" />}
        aria-label={language.t("common.moreOptions")}
      />
      <Menu.Portal>
        <Menu.Content>
          <Show when={props.onOpenSettings} keyed>
            {(settings) => <Menu.Item onSelect={settings}>{language.t("sidebar.project.settings")}</Menu.Item>}
          </Show>
          <Show when={props.onRename} keyed>
            {(rename) => <Menu.Item onSelect={rename}>{language.t("common.rename")}</Menu.Item>}
          </Show>
          <Show when={revealProject.available(props.server)}>
            <Menu.Item onSelect={() => revealProject.reveal(props.server, props.project)}>{language.t(fileManagerApp(platform.os ?? "unknown").actionLabel)}</Menu.Item>
          </Show>
          <Menu.Item disabled={!hasUnread()} onSelect={clearNotifications}>
            {language.t("sidebar.project.clearNotifications")}
          </Menu.Item>
          <Show when={props.onRemove} keyed>
            {(remove) => (
              <>
                <Menu.Separator />
                <Menu.Item
                  onSelect={remove}
                  class="data-[highlighted]:bg-background-feedback-error data-[highlighted]:text-text-feedback-error"
                >
                  {language.t("sidebar.project.remove")}
                </Menu.Item>
              </>
            )}
          </Show>
          <Menu.Separator />
          <Menu.Item onSelect={close}>{language.t("common.close")}</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}
