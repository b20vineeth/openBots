import { Icon } from "@openbots/ui/icon"
import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton, SettingsIconButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsIcon } from "@/settings/components/SettingsIcon"
import { SettingsList } from "@/settings/list"
import { SkillDialog, type SkillProject, type SkillRow, type SkillSaveInput } from "./skill-dialog"
import { SkillImportDialog } from "./skill-import-dialog"

type Draft = { mode: "create" | "duplicate"; skill?: SkillRow }
type Editing = { skill: SkillRow; instructions: string; revision: string }

const originKeys = {
  builtin: "settings.extensions.skill.origin.builtin",
  global: "settings.extensions.skill.origin.global",
  project: "settings.extensions.skill.origin.project",
  external: "settings.extensions.skill.origin.external",
} as const

/**
 * Skills are read from existing discovery. Creation writes to the global or a project's OpenBots
 * skill folder, while editing and deletion are offered only for sources the server reports as
 * writable, so built-in and externally installed skills stay intact.
 */
export const SkillManager: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const data = useData()
  const sdk = useServerSDK()
  const [viewing, setViewing] = createSignal<SkillRow>()
  const [draft, setDraft] = createSignal<Draft>()
  const [importing, setImporting] = createSignal(false)
  const [editing, setEditing] = createSignal<Editing>()
  const [removing, setRemoving] = createSignal<SkillRow>()
  const [refreshing, setRefreshing] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [error, setError] = createSignal<string>()
  const [notice, setNotice] = createSignal<string>()

  const allSkills = () => data.location.skill.list() ?? []
  // Built-in and externally installed skills are read-only here, but they stay visible so users can
  // inspect or export them. Only the OpenBots-owned global and project folders are writable.
  const skills = () => allSkills()
  const writable = (skill: SkillRow) =>
    skill.editable === true && (skill.origin === "global" || skill.origin === "project")
  const connected = () => sdk.connection.status() === "connected"
  const directory = () => data.location.default()?.directory ?? ""
  const location = () => (directory() ? { location: { directory: directory() } } : {})

  // Directory-backed projects are the ones that can own a `.openbots` skill folder. V2 records without a
  // folder have no place to write, so they are not offered. The current location is always selectable.
  const projects = createMemo<SkillProject[]>(() => {
    const seen = new Set<string>()
    const result: SkillProject[] = []
    const add = (name: string, root: string | undefined) => {
      if (!root || seen.has(root)) return
      seen.add(root)
      result.push({ name, directory: root })
    }

    for (const project of data.project.list())
      add(project.name || project.canonical.split(/[\\/]/).pop() || project.canonical, project.canonical)
    add(directory().split(/[\\/]/).pop() || directory(), directory())
    return result
  })

  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))

  // The form dialog has no trigger for Kobalte to restore, so closing it returns focus to the action that opened it.
  const closeDraft = () => {
    setDraft(undefined)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-action="settings-skill-create"]')?.focus())
  }

  async function refresh() {
    setRefreshing(true)
    setError(undefined)

    try {
      await data.location.skill.sync()
    } catch (cause) {
      report(cause)
    } finally {
      setRefreshing(false)
    }
  }

  const save = async (input: SkillSaveInput) => {
    if (input.path && input.revision) {
      await sdk.api.skill.update({
        path: input.path,
        revision: input.revision,
        name: input.name,
        description: input.description,
        instructions: input.instructions,
        ...location(),
      })
    } else {
      await sdk.api.skill.create({
        scope: input.scope,
        name: input.name,
        description: input.description,
        instructions: input.instructions,
        ...(input.scope === "project" && input.directory ? { location: { directory: input.directory } } : {}),
      })
    }

    await refresh()
    setDraft(undefined)
    setEditing(undefined)
  }

  const openEdit = async (skill: SkillRow) => {
    setBusy(skill.path)
    setError(undefined)

    try {
      const content = await sdk.api.skill.read({ path: skill.path, ...location() })
      setEditing({ skill, instructions: content.content, revision: content.revision })
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(undefined)
    }
  }

  const exportSkill = async (skill: SkillRow) => {
    if (platform.platform !== "desktop") {
      report(new Error(language.t("settings.extensions.skill.export.desktopOnly")))
      return
    }

    setBusy(skill.path)
    setError(undefined)
    setNotice(undefined)

    try {
      const picked = await platform.openDirectoryPickerDialog({
        title: language.t("settings.extensions.skill.export.chooseFolder"),
        multiple: false,
      })
      const destination = Array.isArray(picked) ? picked[0] : picked
      if (!destination) return
      const result = await sdk.api.skill.export({ path: skill.path, destination, ...location() })
      setNotice(language.t("settings.extensions.skill.export.success", { name: result.name, location: result.location }))
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(undefined)
    }
  }

  const remove = async (skill: SkillRow) => {
    setBusy(skill.path)
    setError(undefined)

    try {
      await sdk.api.skill.delete({ path: skill.path, ...location() })
      await refresh()
      setRemoving(undefined)
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div class="settings-section">
      <div class="flex items-center justify-between gap-3">
        <span class="settings-extension-heading text-13-medium">{language.t("settings.extensions.availableAll")}</span>
        <div class="flex items-center gap-3">
          <SettingsButton
            size="sm"
            variant="ghost"
            loading={refreshing()}
            disabled={!connected()}
            onClick={() => void refresh()}
          >
            Refresh
          </SettingsButton>
          <SettingsButton size="sm" variant="secondary" disabled={!connected()} onClick={() => setImporting(true)}>
            {language.t("settings.extensions.skill.import")}
          </SettingsButton>
          <SettingsButton
            size="sm"
            variant="primary"
            data-action="settings-skill-create"
            disabled={!connected()}
            onClick={() => setDraft({ mode: "create" })}
          >
            {language.t("settings.extensions.skill.create")}
          </SettingsButton>
        </div>
      </div>

      <Show when={error()}>
        <p role="alert" class="text-11-regular text-settings-state-error break-words">
          {error()}
        </p>
      </Show>

      <Show when={notice()}>
        <p role="status" class="text-11-regular text-settings-text-muted break-words">
          {notice()}
        </p>
      </Show>

      <Show
        when={skills().length > 0}
        fallback={
          <div class="flex flex-col gap-1 py-3">
            <span class="text-13-regular text-settings-text-secondary">
              {language.t("settings.extensions.empty.skills.title")}
            </span>
            <span class="text-11-regular text-settings-text-muted">
              {language.t("settings.extensions.empty.skills.description")}
            </span>
          </div>
        }
      >
        <SettingsList variant="catalog">
          <For each={skills()}>
            {(skill) => {
              const origin = () => skill.origin ?? "external"

              return (
                <div class="settings-extension-row" data-slot="skill-row" data-origin={origin()}>
                  <div class="settings-extension-lead">
                    <div class="settings-extension-icon-wrap">
                      <Icon name="post-skill" class="text-v2-icon-icon-base shrink-0" />
                    </div>
                    <div class="flex min-w-0 flex-col gap-1">
                      <div class="flex min-w-0 flex-wrap items-center gap-2">
                        <span class="settings-extension-name truncate">{skill.name}</span>
                        <SettingsBadge size="sm" variant="outline">
                          {language.t(originKeys[origin()])}
                        </SettingsBadge>
                        <Show when={!writable(skill)}>
                          <SettingsBadge size="sm" variant="outline">
                            {language.t("settings.extensions.skill.readOnly")}
                          </SettingsBadge>
                        </Show>
                      </div>
                      <Show when={skill.description}>
                        {(description) => (
                          <span class="settings-extension-description text-settings-text-muted" tabIndex={0}>
                            {description()}
                          </span>
                        )}
                      </Show>
                      <span class="settings-extension-path text-settings-text-muted" title={skill.path}>
                        {skill.path}
                      </span>
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center justify-end gap-2">
                    <SettingsButton size="sm" variant="secondary" onClick={() => setViewing(skill)}>
                      {language.t("settings.extensions.skill.action.view")}
                    </SettingsButton>
                    <SettingsButton
                      size="sm"
                      variant="ghost"
                      disabled={busy() === skill.path}
                      onClick={() => void exportSkill(skill)}
                    >
                      {language.t("settings.extensions.skill.action.export")}
                    </SettingsButton>
                    <SettingsButton
                      size="sm"
                      variant="ghost"
                      disabled={busy() === skill.path}
                      onClick={() => setDraft({ mode: "duplicate", skill })}
                    >
                      {language.t("settings.extensions.skill.action.duplicate")}
                    </SettingsButton>
                    <Show when={writable(skill)}>
                      <SettingsButton
                        size="sm"
                        variant="secondary"
                        disabled={busy() === skill.path}
                        loading={busy() === skill.path}
                        onClick={() => void openEdit(skill)}
                      >
                        {language.t("settings.extensions.skill.action.edit")}
                      </SettingsButton>
                      <SettingsIconButton
                        label={language.t("settings.extensions.skill.action.delete")}
                        size="sm"
                        variant="ghost"
                        disabled={busy() === skill.path}
                        onClick={() => setRemoving(skill)}
                      >
                        <SettingsIcon name="outline-trash" size="small" />
                      </SettingsIconButton>
                    </Show>
                  </div>
                </div>
              )
            }}
          </For>
        </SettingsList>
      </Show>

      <SettingsDialog
        open={viewing() !== undefined}
        onClose={() => setViewing(undefined)}
        title={viewing()?.name}
        description={viewing()?.path}
        maxWidth="lg"
      >
        <pre class="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-settings-surface-elevated p-3 font-mono text-11-regular leading-relaxed text-settings-text-secondary">
          {viewing()?.content}
        </pre>
      </SettingsDialog>

      <Show when={draft()}>
        {(state) => (
          <SkillDialog
            mode={state().mode}
            skill={state().skill}
            initial={
              state().skill
                ? {
                    name: `${state().skill!.id}-copy`,
                    description: state().skill!.description ?? "",
                    instructions: state().skill!.content,
                  }
                : undefined
            }
            projects={projects()}
            taken={skills().map((skill) => skill.id)}
            onClose={closeDraft}
            onSave={save}
          />
        )}
      </Show>

      <Show when={importing()}>
        <SkillImportDialog projects={projects()} onClose={() => setImporting(false)} onImported={refresh} />
      </Show>

      <Show when={editing()}>
        {(state) => (
          <SkillDialog
            mode="edit"
            skill={state().skill}
            revision={state().revision}
            initial={{ name: state().skill.id, description: state().skill.description ?? "", instructions: state().instructions }}
            projects={projects()}
            taken={skills().filter((skill) => skill.id !== state().skill.id).map((skill) => skill.id)}
            onClose={() => setEditing(undefined)}
            onSave={save}
          />
        )}
      </Show>

      <Show when={removing()}>
        {(skill) => (
          <SettingsDialog
            open
            maxWidth="sm"
            onClose={() => setRemoving(undefined)}
            title={language.t("settings.extensions.skill.delete.title", { name: skill().name })}
            description={language.t("settings.extensions.skill.delete.description")}
            footer={
              <>
                <SettingsButton variant="ghost" disabled={busy() === skill().path} onClick={() => setRemoving(undefined)}>
                  {language.t("common.cancel")}
                </SettingsButton>
                <SettingsButton
                  variant="danger"
                  loading={busy() === skill().path}
                  onClick={() => void remove(skill())}
                >
                  {language.t("settings.extensions.skill.action.delete")}
                </SettingsButton>
              </>
            }
          >
            <p class="text-11-regular text-settings-text-muted">{language.t("settings.extensions.skill.delete.note")}</p>
          </SettingsDialog>
        )}
      </Show>
    </div>
  )
}
