import { Show, createMemo, createSignal, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { SettingsTextarea, SettingsTextInput } from "@/settings/components/SettingsInput"

export type SkillProject = { name: string; directory: string }

/** The list and read routes return plain strings, so the form accepts the structurally identical row. */
export type SkillRow = {
  id: string
  name: string
  description?: string
  path: string
  content: string
  origin?: "builtin" | "global" | "project" | "external" | null
  editable?: boolean | null
}

export type SkillSaveInput = {
  scope: "global" | "project"
  directory?: string
  name: string
  description: string
  instructions: string
  path?: string
  revision?: string
}

type Field = "name" | "description" | "instructions" | "project"

const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * One form for creating, editing, and duplicating a skill. The name becomes the folder name, so it is
 * fixed while editing; the editor works on the markdown body and the caller supplies the revision that
 * protects against overwriting a concurrent change.
 */
export const SkillDialog: Component<{
  mode: "create" | "edit" | "duplicate"
  skill?: SkillRow
  revision?: string
  initial?: { name: string; description: string; instructions: string }
  projects: readonly SkillProject[]
  taken: readonly string[]
  onClose: () => void
  onSave: (input: SkillSaveInput) => Promise<void>
}> = (props) => {
  const language = useLanguage()
  const editing = () => props.mode === "edit"

  const [name, setName] = createSignal(props.initial?.name ?? props.skill?.name ?? "")
  const [description, setDescription] = createSignal(props.initial?.description ?? props.skill?.description ?? "")
  const [instructions, setInstructions] = createSignal(props.initial?.instructions ?? "")
  const [scope, setScope] = createSignal<"global" | "project">("global")
  const [directory, setDirectory] = createSignal(props.projects[0]?.directory ?? "")
  const [submitted, setSubmitted] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const errors = createMemo(() => {
    const result: Partial<Record<Field, string>> = {}
    const value = name().trim().toLowerCase()

    if (!editing()) {
      if (value.length === 0 || value.length > 64 || !namePattern.test(value))
        result.name = "settings.extensions.skill.validation.name"
      else if (props.taken.some((item) => item.toLowerCase() === value))
        result.name = "settings.extensions.skill.validation.duplicate"
    }
    if (!description().trim()) result.description = "settings.extensions.skill.validation.description"
    if (!instructions().trim()) result.instructions = "settings.extensions.skill.validation.instructions"
    if (scope() === "project" && !directory()) result.project = "settings.extensions.skill.validation.project"

    return result
  })

  const fieldError = (field: Field) => {
    const key = submitted() ? errors()[field] : undefined

    return key ? language.t(key) : undefined
  }

  const submit = async () => {
    if (busy()) return
    setSubmitted(true)
    if (Object.keys(errors()).length > 0) return

    setBusy(true)
    setError(undefined)

    try {
      await props.onSave({
        scope: scope(),
        ...(scope() === "project" ? { directory: directory() } : {}),
        name: name().trim().toLowerCase(),
        description: description().trim(),
        instructions: instructions().trim(),
        ...(editing() && props.skill && props.revision
          ? { path: props.skill.path, revision: props.revision }
          : {}),
      })
      props.onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const title = () =>
    editing()
      ? language.t("settings.extensions.skill.edit.title", { name: props.skill?.name ?? "" })
      : props.mode === "duplicate"
        ? language.t("settings.extensions.skill.duplicate.title", { name: props.skill?.name ?? "" })
        : language.t("settings.extensions.skill.create.title")

  return (
    <SettingsDialog
      open
      onClose={props.onClose}
      class="skill-dialog"
      maxWidth="lg"
      title={title()}
      description={language.t(
        editing() ? "settings.extensions.skill.edit.description" : "settings.extensions.skill.create.description",
      )}
      footer={
        <>
          <SettingsButton variant="ghost" disabled={busy()} onClick={props.onClose}>
            {language.t("common.cancel")}
          </SettingsButton>
          <SettingsButton variant="primary" disabled={busy()} loading={busy()} onClick={() => void submit()}>
            {editing()
              ? language.t("settings.extensions.skill.action.save")
              : props.mode === "duplicate"
                ? language.t("settings.extensions.skill.duplicate")
                : language.t("settings.extensions.skill.create")}
          </SettingsButton>
        </>
      }
    >
      {/* The dialog body owns scrolling, so the header and footer stay visible on a short window. */}
      <div class="flex flex-col gap-4">
        <Show when={error()}>
          {(message) => (
            <p
              role="alert"
              class="rounded-lg border border-current px-3 py-2 text-11-regular text-settings-state-error break-words"
            >
              {message()}
            </p>
          )}
        </Show>
        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.extensions.skill.field.name")}
          </span>
          <SettingsTextInput
            size="md"
            autofocus={!editing()}
            value={name()}
            disabled={editing()}
            error={!!fieldError("name")}
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <Show when={fieldError("name")} fallback={
            <span class="text-11-regular text-settings-text-muted">
              {language.t(editing() ? "settings.extensions.skill.edit.nameLocked" : "settings.extensions.skill.field.nameHint")}
            </span>
          }>
            {(message) => (
              <span role="alert" class="text-11-regular text-settings-state-error">
                {message()}
              </span>
            )}
          </Show>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.extensions.skill.field.description")}
          </span>
          <SettingsTextInput
            size="md"
            value={description()}
            error={!!fieldError("description")}
            placeholder={language.t("settings.extensions.skill.field.descriptionHint")}
            onInput={(event) => setDescription(event.currentTarget.value)}
          />
          <Show when={fieldError("description")}>
            {(message) => (
              <span role="alert" class="text-11-regular text-settings-state-error">
                {message()}
              </span>
            )}
          </Show>
        </label>

        <Show when={!editing()}>
          <div class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">
              {language.t("settings.extensions.skill.field.scope")}
            </span>
            <SettingsSelect
              options={[
                { value: "global" as const, label: language.t("settings.extensions.skill.scope.global") },
                { value: "project" as const, label: language.t("settings.extensions.skill.scope.project") },
              ]}
              current={scope()}
              onSelect={(value) => setScope(value)}
            />
            <span class="text-11-regular text-settings-text-muted">
              {language.t(
                scope() === "project"
                  ? "settings.extensions.skill.scope.projectHint"
                  : "settings.extensions.skill.scope.globalHint",
              )}
            </span>
          </div>
        </Show>

        <Show when={!editing() && scope() === "project"}>
          <div class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">
              {language.t("settings.extensions.skill.field.project")}
            </span>
            <Show
              when={props.projects.length > 0}
              fallback={
                <span role="alert" class="text-11-regular text-settings-state-error">
                  {language.t("settings.extensions.skill.validation.project")}
                </span>
              }
            >
              <SettingsSelect
                options={props.projects.map((project) => ({ value: project.directory, label: project.name }))}
                current={directory()}
                onSelect={(value) => setDirectory(value)}
              />
            </Show>
            <Show when={fieldError("project")}>
              {(message) => (
                <span role="alert" class="text-11-regular text-settings-state-error">
                  {message()}
                </span>
              )}
            </Show>
          </div>
        </Show>

        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.extensions.skill.field.instructions")}
          </span>
          <SettingsTextarea
            class="min-h-[160px] resize-y font-mono leading-relaxed"
            value={instructions()}
            error={!!fieldError("instructions")}
            placeholder={"# " + (name() || "skill") + "\n\nDescribe the workflow step by step."}
            onInput={(event) => setInstructions(event.currentTarget.value)}
          />
          <Show when={fieldError("instructions")} fallback={
            <span class="text-11-regular text-settings-text-muted">
              {language.t("settings.extensions.skill.field.instructionsHint")}
            </span>
          }>
            {(message) => (
              <span role="alert" class="text-11-regular text-settings-state-error">
                {message()}
              </span>
            )}
          </Show>
        </label>
      </div>
    </SettingsDialog>
  )
}
