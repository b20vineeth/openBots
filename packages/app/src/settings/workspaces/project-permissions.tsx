import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { RadioGroup, RadioItem } from "@openbots/ui/radio"
import { Tooltip } from "@openbots/ui/tooltip"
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
  "extension.install": { title: "project.settings.permissions.category.extension.install.title", description: "project.settings.permissions.category.extension.install.description" },
  "extension.uninstall": { title: "project.settings.permissions.category.extension.uninstall.title", description: "project.settings.permissions.category.extension.uninstall.description" },
  "extension.update": { title: "project.settings.permissions.category.extension.update.title", description: "project.settings.permissions.category.extension.update.description" },
  "extension.source": { title: "project.settings.permissions.category.extension.source.title", description: "project.settings.permissions.category.extension.source.description" },
  "extension.execute": { title: "project.settings.permissions.category.extension.execute.title", description: "project.settings.permissions.category.extension.execute.description" },
  "extension.dependencies": { title: "project.settings.permissions.category.extension.dependencies.title", description: "project.settings.permissions.category.extension.dependencies.description" },
  "extension.credentials": { title: "project.settings.permissions.category.extension.credentials.title", description: "project.settings.permissions.category.extension.credentials.description" },
  "extension.submodules": { title: "project.settings.permissions.category.extension.submodules.title", description: "project.settings.permissions.category.extension.submodules.description" },
} as const satisfies Record<Permission.CriticalCategory, { title: string; description: string }>

/** The localization key naming one category, shared with the activity list. */
export function categoryTitleKey(category: Permission.CriticalCategory) {
  return categoryKeys[category].title
}

/** The editable half of a stored policy; the revision travels beside it, never inside it. */
const draftOf = (policy: Permission.ApprovalPolicy): Draft => ({
  mode: policy.mode,
  categories: policy.categories,
})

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
    /** The revision this page read, sent back so a save cannot overwrite a newer policy. */
    revision: Permission.ApprovalDefaultRevision,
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
    const policy = await context.sdk.api.project.approval.get({ projectID }).catch(() => undefined)
    if (!policy) {
      setState({ loading: false, error: language.t("project.settings.permissions.loadFailed") })
      return
    }
    const stored = draftOf(policy)
    setSaved(stored)
    setState({ draft: structuredClone(stored), revision: policy.revision, loading: false })
  })

  const cancel = () => setState({ draft: structuredClone(saved()), error: undefined })

  const persist = async () => {
    const context = serverCtx()
    const projectID = props.project.id
    if (!context || !projectID) return
    setState("saving", true)
    const expected = state.revision
    const updated = await context.sdk.api.project.approval
      .update({ projectID, ...state.draft, expectedRevision: expected })
      .catch(() => undefined)
    setState("saving", false)
    if (!updated) {
      // A refused save is either a transport failure or a policy that moved on. The newer policy is
      // adopted as the saved baseline and the draft is kept, so the user's edit is neither lost nor
      // written over a change it never saw.
      const current = await context.sdk.api.project.approval.get({ projectID }).catch(() => undefined)
      if (current && current.revision !== expected) {
        setSaved(draftOf(current))
        setState({ revision: current.revision, error: language.t("project.settings.permissions.conflict") })
        return
      }
      setState("error", language.t("project.settings.permissions.saveFailed"))
      return
    }
    const stored = draftOf(updated)
    setSaved(stored)
    setState({ draft: structuredClone(stored), revision: updated.revision, error: undefined })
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
                    label={
                      <span class="project-permissions-mode-label">
                        {language.t(`project.settings.permissions.mode.${mode}.title`)}
                        <Show when={mode === "allow"}>
                          <Icon
                            name="outline-hexagonal-warning"
                            aria-hidden="true"
                            class="project-permissions-mode-warning"
                          />
                        </Show>
                      </span>
                    }
                    description={language.t(`project.settings.permissions.mode.${mode}.description`)}
                  />
                )}
              </For>
            </RadioGroup>
          </SettingsRow>

        </SettingsList>

        {/* The table only edits answers; the stored policy keeps them while another mode is selected. */}
        <Show when={state.draft.mode === "custom"}>
          <section class="project-permissions-categories" aria-labelledby="project-permissions-categories-title">
            <div class="project-permissions-categories-copy">
              <h3 id="project-permissions-categories-title" class="project-permissions-categories-title">
                {language.t("project.settings.permissions.categories.title")}
              </h3>
              <p class="project-permissions-description">
                {language.t("project.settings.permissions.categories.description")}
              </p>
            </div>
            <div class="project-permissions-table-scroll">
              <table class="project-permissions-table">
                <thead>
                  <tr>
                    <th scope="col">{language.t("project.settings.permissions.categories.action")}</th>
                    <For each={categoryOptions}>
                      {(option) => (
                        <th scope="col" class="project-permissions-table-answer">
                          {language.t(`project.settings.permissions.answer.${option}`)}
                        </th>
                      )}
                    </For>
                  </tr>
                </thead>
                <tbody>
                  <For each={[...Permission.CriticalCategories]}>
                    {(category) => (
                      <tr data-action={`settings-project-permission-${category}`}>
                        <th scope="row">
                          <div class="project-permissions-table-category">
                            <span class="project-permissions-table-category-name">
                              {language.t(categoryKeys[category].title)}
                            </span>
                            <Tooltip
                              value={language.t(categoryKeys[category].description)}
                              placement="top-start"
                              contentClass="max-w-[calc(100vw-32px)]"
                            >
                              <button
                                type="button"
                                class="project-permissions-table-info"
                                aria-label={language.t("project.settings.permissions.categories.info", {
                                  category: language.t(categoryKeys[category].title),
                                })}
                              >
                                <Icon name="info" aria-hidden="true" />
                              </button>
                            </Tooltip>
                          </div>
                        </th>
                        <For each={categoryOptions}>
                          {(option) => (
                            <td class="project-permissions-table-answer">
                              <RadioGroup
                                class="project-permissions-table-choice"
                                aria-label={language.t(categoryKeys[category].title)}
                                value={state.draft.categories[category] ?? "ask"}
                                onChange={(value) => setCategory(category, value as Permission.CategoryPermission)}
                              >
                                <RadioItem
                                  value={option}
                                  hideLabel
                                  label={language.t(`project.settings.permissions.answer.${option}`)}
                                />
                              </RadioGroup>
                            </td>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </section>
        </Show>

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
