import type { ProjectV2Info } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { GlobalDialog } from "@openbots/ui/global-dialog"
import { createSignal, Show, type Accessor } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerConnection } from "@/runtime/server/registry"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { conversationFolderUpdate } from "./sidebar-state"

/**
 * Saves the folder a project's chats run in, using the project's own folder list.
 *
 * Only the project record stores the answer, so a directory chosen here is written as the project's
 * primary root. Session creation, the server-side resolver and the file tools then all read the same
 * folder, and no new resolver is introduced.
 */
export function useProjectFolderConfiguration(props: {
  project: Accessor<ProjectV2Info | undefined>
  server: Accessor<ServerConnection.Any | undefined>
  save: (update: ReturnType<typeof conversationFolderUpdate>) => Promise<unknown>
  onConfigured: (projectID: string) => void
}) {
  const language = useLanguage()
  const picker = useDirectoryPicker()
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const configure = async () => {
    const project = props.project()
    const server = props.server()
    if (!project || !server || saving()) return
    setSaving(true)
    setError(undefined)

    try {
      const directory = await new Promise<string | undefined>((resolve) =>
        picker({
          server,
          title: language.t("project.workspaceRequired.choose"),
          onSelect: (result) => resolve(Array.isArray(result) ? result[0] : (result ?? undefined)),
        }),
      )

      // A cancelled picker changes nothing: the project keeps its folders and no chat is created.
      if (!directory) return

      await props.save(conversationFolderUpdate(project, directory))
      props.onConfigured(project.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setSaving(false)
    }
  }

  return { configure, saving, error }
}

/**
 * Tells the user a chat needs a folder before it can exist. Cancel leaves the project untouched, and
 * Configure Folder opens the same picker the project's settings use.
 */
export function ProjectFolderRequiredDialog(props: {
  onCancel: () => void
  onConfigure: () => void
  saving: boolean
  error?: string
}) {
  const language = useLanguage()

  return (
    <GlobalDialog
      open
      onOpenChange={(next) => {
        if (!next) props.onCancel()
      }}
      variant="warning"
      tone="warning"
      size="small"
      dataComponent="project-folder-required"
      title={language.t("project.workspaceRequired.title")}
      description={language.t("project.workspaceRequired.description")}
      footer={
        <>
          <Button variant="secondary" onClick={props.onCancel} disabled={props.saving}>
            {language.t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={props.onConfigure} loading={props.saving}>
            {language.t("project.workspaceRequired.configure")}
          </Button>
        </>
      }
    >
      <Show when={props.error}>
        {(message) => (
          <div
            role="alert"
            class="rounded-md bg-background-feedback-error px-2.5 py-1.5 text-xs text-text-feedback-error"
          >
            {message()}
          </div>
        )}
      </Show>
    </GlobalDialog>
  )
}
