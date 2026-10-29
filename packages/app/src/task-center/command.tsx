import { useNavigate } from "@solidjs/router"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand, type CommandOption } from "@/shell/commands/command"
import { useLayout } from "@/shell/state/layout"
import { tasksHref } from "@/shell/routes/session"
import { taskCenterServerKey } from "./target"

/**
 * Palette entry for the Task Center (M-9). It navigates only: the screen owns its own request and its
 * lifecycle subscription, so opening it from here cannot start, cancel or duplicate any work.
 */
export function useTaskCenterCommand() {
  const command = useCommand()
  const layout = useLayout()
  const servers = useServers()
  const navigate = useNavigate()
  const language = useLanguage()

  command.register("tasks", (): CommandOption[] => [
    {
      id: "tasks.open",
      title: language.t("command.tasks.open"),
      category: language.t("command.category.view"),
      section: "navigation",
      onSelect: () => {
        const server = taskCenterServerKey({
          route: layout.route(),
          selection: layout.home.selection().server,
          visible: servers.visible.map(ServerConnection.key),
        })

        if (server) navigate(tasksHref(server))
      },
    },
  ])
}
