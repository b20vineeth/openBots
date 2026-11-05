import { Icon } from "@openbots/ui/icon"
import { displayName } from "@openbots/ui/project-avatar"
import type { ProjectV2 } from "@openbots/schema/project-v2"
import { Skill } from "@openbots/schema/skill"
import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { ServerConnection } from "@/runtime/server/registry"
import { useServerCtx } from "@/runtime/server/runtime"
import type { LocalProject } from "@/shell/state/layout"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsList } from "@/settings/list"
import { SkillImportDialog } from "@/settings/extensions/skill-import-dialog"
import "./project.css"

/**
 * Project skills are assignments, not installations: each row points at a skill the project's folder
 * already discovers, so removing one leaves the skill installed for every other project.
 */
export const ProjectSkills: Component<{ project: LocalProject; server: ServerConnection.Any }> = (props) => {
  const language = useLanguage()
  const ctx = useServerCtx(() => props.server)
  const data = useData()

  const [record, { mutate }] = createResource(
    () => props.project.id,
    (projectID) =>
      ctx()
        .sdk.api.project.projectV2.get({ projectID })
        .catch(() => undefined),
  )

  const [installed, { refetch: refetchInstalled }] = createResource(
    () => (ctx().sdk.connection.status() === "connected" ? props.project.worktree : undefined),
    async () => {
      await data.location.skill.sync().catch(() => undefined)
      return data.location.skill.list() ?? []
    },
    { initialValue: [] },
  )

  const [adding, setAdding] = createSignal(false)
  const [importing, setImporting] = createSignal(false)
  const [draft, setDraft] = createSignal<readonly string[]>([])
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string>()

  // The generated API type predates project skill assignments, so the record is read as its schema type.
  const assignments = createMemo<readonly ProjectV2.SkillAssignment[]>(() => {
    const preferences = record()?.preferences as ProjectV2.Preferences | undefined
    return preferences?.skills ?? []
  })
  const assigned = createMemo(() => new Set<string>(assignments().map((item) => item.id)))
  const skillOf = (id: string) => installed().find((skill) => skill.id === id)

  async function save(next: readonly ProjectV2.SkillAssignment[]) {
    const projectID = props.project.id
    if (!projectID) return
    setSaving(true)
    setError(undefined)

    try {
      const preferences = { ...(record()?.preferences ?? { timelineDetail: null }), skills: [...next] }
      mutate(await ctx().sdk.api.project.projectV2.update({ projectID, preferences }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("project.settings.skills.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const add = (ids: readonly string[]) => {
    const existing = assigned()
    const added = ids.filter((id) => !existing.has(id)).map((id) => ({ id: Skill.ID.make(id), enabled: true }))

    return save([...assignments(), ...added])
  }

  const setEnabled = (id: string, enabled: boolean) =>
    save(assignments().map((item) => (item.id === id ? { ...item, enabled } : item)))

  const remove = (id: string) => save(assignments().filter((item) => item.id !== id))

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("project.settings.skills.tab")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t("project.settings.skills.description")}
            </span>
          </div>
          <div class="flex items-center gap-2">
            <SettingsButton
              variant="secondary"
              disabled={!props.project.worktree}
              onClick={() => setImporting(true)}
            >
              {language.t("settings.extensions.skill.import")}
            </SettingsButton>
            <SettingsButton variant="secondary" disabled={saving()} onClick={() => setAdding(true)}>
              {language.t("project.settings.skills.add")}
            </SettingsButton>
          </div>
        </div>
      </div>

      <div class="settings-tab-body" aria-busy={saving() || record.loading}>
        <Show when={error()}>
          <p role="alert" class="text-11-regular text-settings-state-error break-words">
            {error()}
          </p>
        </Show>

        <Show
          when={assignments().length > 0}
          fallback={
            <div class="project-settings-extension-section">
              <div class="project-settings-extension-section-copy">
                <span>{language.t("project.settings.skills.empty.title")}</span>
                <span class="project-settings-extension-empty-description">
                  {language.t("project.settings.skills.empty.description")}
                </span>
              </div>
            </div>
          }
        >
          <div class="project-settings-extension-section">
            <div class="project-settings-extension-section-header">
              <div class="project-settings-extension-section-copy">
                <span>{language.t("project.settings.skills.assigned")}</span>
              </div>
            </div>
            <SettingsList variant="catalog">
              <For each={assignments()}>
                {(assignment) => {
                  const skill = () => skillOf(assignment.id)

                  return (
                    <div class="settings-extension-row project-settings-extension-row">
                      <div class="settings-extension-lead">
                        <Icon name="post-skill" class="project-settings-extension-row-icon" />
                        <div class="project-settings-extension-row-copy">
                          <span class="project-settings-extension-row-name settings-extension-name">
                            {skill()?.name ?? assignment.id}
                          </span>
                          <Show when={skill()?.description}>
                            {(description) => (
                              <span class="project-settings-extension-row-description">{description()}</span>
                            )}
                          </Show>
                          <span class="settings-extension-path text-10-regular text-settings-text-muted break-all">
                            <Show when={skill()} fallback={language.t("project.settings.skills.notInstalled")}>
                              {(item) => <bdi dir="ltr">{item().path}</bdi>}
                            </Show>
                          </span>
                        </div>
                      </div>
                      <div class="flex items-center gap-2">
                        <span class="project-settings-extension-row-status">
                          {language.t(
                            assignment.enabled
                              ? "project.settings.skills.enabled"
                              : "project.settings.skills.disabled",
                          )}
                        </span>
                        <SettingsButton
                          size="sm"
                          variant="ghost"
                          disabled={saving() || !skill()}
                          onClick={() => void setEnabled(assignment.id, !assignment.enabled)}
                        >
                          {language.t(
                            assignment.enabled
                              ? "project.settings.skills.disable"
                              : "project.settings.skills.enable",
                          )}
                        </SettingsButton>
                        <SettingsButton
                          size="sm"
                          variant="ghost"
                          disabled={saving()}
                          onClick={() => void remove(assignment.id)}
                        >
                          {language.t("project.settings.skills.remove")}
                        </SettingsButton>
                      </div>
                    </div>
                  )
                }}
              </For>
            </SettingsList>
          </div>
        </Show>
      </div>

      <SettingsDialog
        open={adding()}
        onClose={() => setAdding(false)}
        title={language.t("project.settings.skills.add.title")}
        description={language.t("project.settings.skills.add.description")}
        maxWidth="lg"
        footer={
          <>
            <SettingsButton variant="ghost" onClick={() => setAdding(false)}>
              {language.t("project.settings.skills.add.cancel")}
            </SettingsButton>
            <SettingsButton
              variant="primary"
              loading={saving()}
              disabled={draft().length === 0}
              onClick={() => {
                void add(draft()).then(() => {
                  setDraft([])
                  setAdding(false)
                })
              }}
            >
              {language.t("project.settings.skills.add.save")}
            </SettingsButton>
          </>
        }
      >
        <Show
          when={installed().length > 0}
          fallback={
            <p class="text-11-regular text-settings-text-muted">{language.t("project.settings.skills.add.none")}</p>
          }
        >
          <div class="flex flex-col gap-2">
            <For each={installed()}>
              {(skill) => {
                const already = () => assigned().has(skill.id)
                const checked = () => already() || draft().includes(skill.id)

                return (
                  <label class="flex items-start gap-2 rounded-md px-1 py-1.5">
                    <input
                      type="checkbox"
                      class="mt-0.5"
                      checked={checked()}
                      disabled={already()}
                      aria-label={skill.name}
                      onChange={(event) =>
                        setDraft(
                          event.currentTarget.checked
                            ? [...draft(), skill.id]
                            : draft().filter((id) => id !== skill.id),
                        )
                      }
                    />
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span class="settings-extension-name">
                        {skill.name}
                        <Show when={already()}>
                          <span class="text-10-regular text-settings-text-muted">
                            {" "}
                            · {language.t("project.settings.skills.add.already")}
                          </span>
                        </Show>
                      </span>
                      <Show when={skill.description}>
                        {(description) => (
                          <span class="text-11-regular text-settings-text-muted break-words">{description()}</span>
                        )}
                      </Show>
                      <span class="settings-extension-path text-10-regular text-settings-text-muted break-all">
                        <bdi dir="ltr">{skill.path}</bdi>
                      </span>
                    </span>
                  </label>
                )
              }}
            </For>
          </div>
        </Show>
      </SettingsDialog>

      <Show when={importing()}>
        <SkillImportDialog
          projects={[{ name: displayName(props.project), directory: props.project.worktree ?? "" }]}
          initialScope="project"
          scopeLocked
          onClose={() => setImporting(false)}
          onImported={async () => {
            await refetchInstalled()
          }}
        />
      </Show>
    </>
  )
}
