import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { RadioGroup, RadioItem } from "@openbots/ui/radio"
import { Select } from "@openbots/ui/select"
import { Permission } from "@openbots/schema/permission"
import { For, Show, createMemo, createSignal, onMount, type Component } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerConnection } from "@/runtime/server/registry"
import { useServerCtx } from "@/runtime/server/runtime"
import type { LocalProject } from "@/shell/state/layout"
import { showToast } from "@/shell/notifications/toast"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import {
  blankPermissions,
  permissionsWarning,
  samePermissions,
  type PermissionDraft as Draft,
} from "./project-permissions-draft"
import "./project.css"

const modes = ["ask", "allow", "custom"] as const

const categoryOptions = ["ask", "allow", "deny"] as const

const categoryKeys = {
  file_delete: { title: "project.settings.permissions.category.file_delete.title", description: "project.settings.permissions.category.file_delete.description" },
  folder_delete: { title: "project.settings.permissions.category.folder_delete.title", description: "project.settings.permissions.category.folder_delete.description" },
  bulk_delete: { title: "project.settings.permissions.category.bulk_delete.title", description: "project.settings.permissions.category.bulk_delete.description" },
  sensitive_overwrite: { title: "project.settings.permissions.category.sensitive_overwrite.title", description: "project.settings.permissions.category.sensitive_overwrite.description" },
  destructive_git: { title: "project.settings.permissions.category.destructive_git.title", description: "project.settings.permissions.category.destructive_git.description" },
  destructive_shell: { title: "project.settings.permissions.category.destructive_shell.title", description: "project.settings.permissions.category.destructive_shell.description" },
  database_change: { title: "project.settings.permissions.category.database_change.title", description: "project.settings.permissions.category.database_change.description" },
  project_worktree_delete: { title: "project.settings.permissions.category.project_worktree_delete.title", description: "project.settings.permissions.category.project_worktree_delete.description" },
  mcp_operation: { title: "project.settings.permissions.category.mcp_operation.title", description: "project.settings.permissions.category.mcp_operation.description" },
  external_cli_operation: { title: "project.settings.permissions.category.external_cli_operation.title", description: "project.settings.permissions.category.external_cli_operation.description" },
  browser_action: { title: "project.settings.permissions.category.browser_action.title", description: "project.settings.permissions.category.browser_action.description" },
  security_credential_change: { title: "project.settings.permissions.category.security_credential_change.title", description: "project.settings.permissions.category.security_credential_change.description" },
} as const satisfies Record<Permission.CriticalCategory, { title: string; description: string }>

/** The localization key naming one category, shared with the activity list. */
export function categoryTitleKey(category: Permission.CriticalCategory) {
  return categoryKeys[category].title
}

/**
 * The project's own approval policy. The server stores it and enforces it for every conversation in
 * the project, including worktrees; this page only edits the value and never answers a pending
 * request.
 */
export const SettingsProjectPermissions: Component<{ project: LocalProject; server: ServerConnection.Any }> = (
  props,
) => {
  const language = useLanguage()
  const serverCtx = useServerCtx(() => props.server)
  const dialog = useDialog()
  const [saved, setSaved] = createSignal<Draft>(blankPermissions())
  const [state, setState] = createStore({
    draft: blankPermissions(),
    loading: true,
    saving: false,
    error: undefined as string | undefined,
  })

  const dirty = createMemo(() => !samePermissions(state.draft, saved()))
  const update = (patch: Partial<Draft>) => setState("draft", (draft) => ({ ...draft, ...patch }))

  onMount(async () => {
    const context = serverCtx()
    const projectID = props.project.id
    if (!context || !projectID) {
      setState({ loading: false, error: language.t("project.settings.permissions.loadFailed") })
      return
    }
    const settings = await context.sdk.api.project.approval.get({ projectID }).catch(() => undefined)
    if (!settings) {
      setState({ loading: false, error: language.t("project.settings.permissions.loadFailed") })
      return
    }
    setSaved(settings)
    setState({ draft: structuredClone(settings), loading: false })
  })

  const cancel = () => setState({ draft: structuredClone(saved()), error: undefined })

  const persist = async () => {
    const context = serverCtx()
    const projectID = props.project.id
    if (!context || !projectID) return
    setState("saving", true)
    const updated = await context.sdk.api.project.approval
      .update({ projectID, ...state.draft })
      .catch(() => undefined)
    setState("saving", false)
    if (!updated) {
      setState("error", language.t("project.settings.permissions.saveFailed"))
      return
    }
    setSaved(updated)
    setState({ draft: structuredClone(updated), error: undefined })
    showToast({ variant: "success", title: language.t("project.settings.permissions.saved") })
  }

  // Allowing critical actions is a security decision, so it needs more than a click on a radio.
  const requestSave = () => {
    const warning = permissionsWarning(saved(), state.draft)
    if (!warning) return void persist()
    const categories = warning.kind === "categories" ? warning.categories : undefined
    dialog.show(() => <DialogAllowWarning categories={categories} onConfirm={() => void persist()} />)
  }

  const setCategory = (category: Permission.CriticalCategory, value: Permission.CategoryPermission) =>
    update({ categories: { ...state.draft.categories, [category]: value } })

  return (
    <>
      <div class="settings-tab-header">
        <div class="flex min-w-0 flex-col gap-1">
          <h2 class="settings-tab-title">{language.t("project.settings.permissions.title")}</h2>
          <p class="project-permissions-description">{language.t("project.settings.permissions.description")}</p>
        </div>
      </div>

      <div class="settings-tab-body project-permissions" aria-busy={state.loading || state.saving}>
        <SettingsList>
          <SettingsRow
            title={language.t("project.settings.permissions.mode.title")}
            description={language.t("project.settings.permissions.mode.description")}
          >
            <RadioGroup
              class="project-permissions-modes"
              aria-label={language.t("project.settings.permissions.mode.title")}
              value={state.draft.mode}
              onChange={(mode) => update({ mode: mode as Permission.ApprovalMode })}
            >
              <For each={modes}>
                {(mode) => (
                  <RadioItem
                    value={mode}
                    label={language.t(`project.settings.permissions.mode.${mode}.title`)}
                    description={language.t(`project.settings.permissions.mode.${mode}.description`)}
                  />
                )}
              </For>
            </RadioGroup>
          </SettingsRow>

          <Show when={state.draft.mode === "custom"}>
            <For each={[...Permission.CriticalCategories]}>
              {(category) => (
                <SettingsRow
                  title={language.t(categoryKeys[category].title)}
                  description={language.t(categoryKeys[category].description)}
                >
                  <Select
                    data-action={`settings-project-permission-${category}`}
                    options={[...categoryOptions]}
                    current={state.draft.categories[category] ?? "ask"}
                    value={(option) => option}
                    label={(option) => language.t(`project.settings.permissions.answer.${option}`)}
                    placement="bottom-end"
                    gutter={6}
                    onSelect={(option) => option && setCategory(category, option)}
                  />
                </SettingsRow>
              )}
            </For>
          </Show>
        </SettingsList>

        <Show when={state.error}>{(error) => <p class="project-permissions-error">{error()}</p>}</Show>

        <div class="project-permissions-actions">
          <Button variant="ghost" disabled={!dirty() || state.saving} onClick={cancel}>
            {language.t("project.settings.permissions.cancel")}
          </Button>
          <Button variant="submit" disabled={!dirty() || state.saving} onClick={requestSave}>
            {language.t("project.settings.permissions.save")}
          </Button>
        </div>
      </div>
    </>
  )
}

const DialogAllowWarning: Component<{
  /** The categories the draft newly allows; omitted when the whole project is turning Allow on. */
  categories?: ReadonlyArray<Permission.CriticalCategory>
  onConfirm: () => void
}> = (props) => {
  const language = useLanguage()
  const dialog = useDialog()
  const names = () =>
    (props.categories ?? []).map((category) => language.t(categoryKeys[category].title)).join(", ")

  return (
    <Dialog fit>
      <DialogHeader>
        <DialogTitleGroup
          title={language.t(
            props.categories ? "project.settings.permissions.categoryWarning.title" : "project.settings.permissions.allowWarning.title",
          )}
          description={
            props.categories
              ? language.t("project.settings.permissions.categoryWarning.description", { categories: names() })
              : language.t("project.settings.permissions.allowWarning.description")
          }
        />
      </DialogHeader>
      <DialogBody>
        <p class="project-permissions-description">
          {language.t("project.settings.permissions.allowWarning.detail")}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={() => dialog.close()}>
          {language.t("project.settings.permissions.allowWarning.cancel")}
        </Button>
        <Button
          variant="warning"
          onClick={() => {
            dialog.close()
            props.onConfirm()
          }}
        >
          {language.t(
            props.categories ? "project.settings.permissions.categoryWarning.confirm" : "project.settings.permissions.allowWarning.confirm",
          )}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
