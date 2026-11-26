import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsTextInput } from "@/settings/components/SettingsInput"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { answerApproval } from "./approval"
import type { SkillProject } from "./skill-dialog"

type Method = "file" | "folder" | "zip" | "git"

const originKeys = {
  builtin: "settings.extensions.skill.origin.builtin",
  global: "settings.extensions.skill.origin.global",
  project: "settings.extensions.skill.origin.project",
  external: "settings.extensions.skill.origin.external",
} as const

type Source =
  | { readonly type: "file"; readonly path: string }
  | { readonly type: "folder"; readonly path: string }
  | { readonly type: "zip"; readonly path: string }
  | {
      readonly type: "git"
      readonly url: string
      readonly subdirectory?: string
      readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string }
    }

type Conflict = {
  readonly kind: "builtin" | "global" | "project" | "external"
  readonly location: string
  readonly replaceable: boolean
  readonly installed?: { readonly description?: string; readonly content: string; readonly files: readonly string[] }
}

type PreviewSkill = {
  readonly name: string
  readonly description?: string
  readonly directory: string
  readonly files: readonly string[]
  readonly content: string
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
  readonly references: readonly string[]
  readonly conflict?: Conflict
}

type Preview = {
  readonly source: { readonly type: Method; readonly location: string; readonly commit?: string }
  readonly skills: readonly PreviewSkill[]
  readonly warnings: readonly string[]
}

/**
 * The dialog only gathers a source, shows the server's preview, and confirms a scope. Detection,
 * validation, ZIP and Git handling, conflicts, and the atomic copy all live in the shared core
 * importer, so the renderer never reads a skill file from disk and never executes one.
 */
export const SkillImportDialog: Component<{
  projects: readonly SkillProject[]
  initialScope?: "global" | "project"
  scopeLocked?: boolean
  onClose: () => void
  onImported: () => Promise<void>
}> = (props) => {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()

  const [method, setMethod] = createSignal<Method>("file")
  const [source, setSource] = createSignal<Source>()
  const [preview, setPreview] = createSignal<Preview>()
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set())
  const [scope, setScope] = createSignal<"global" | "project">(props.initialScope ?? "global")
  const [directory, setDirectory] = createSignal(props.projects[0]?.directory ?? "")
  const [gitUrl, setGitUrl] = createSignal("")
  const [confirming, setConfirming] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const location = () => (scope() === "project" && directory() ? { location: { directory: directory() } } : {})
  const sourceLabel = () => {
    const current = source()
    if (!current) return ""
    return current.type === "git" ? current.url : current.path
  }
  const desktop = () => platform.platform === "desktop"
  const conflicts = createMemo(() =>
    (preview()?.skills ?? []).filter((skill) => skill.conflict?.replaceable && selected().has(skill.name)),
  )
  const blocked = createMemo(() =>
    (preview()?.skills ?? []).some((skill) => selected().has(skill.name) && skill.errors.length > 0),
  )
  const canImport = () => !!preview() && selected().size > 0 && !blocked() && !busy()
  const methods = createMemo<{ value: Method; label: string }[]>(() => [
    { value: "file", label: language.t("settings.extensions.skill.import.method.file") },
    { value: "folder", label: language.t("settings.extensions.skill.import.method.folder") },
    { value: "zip", label: language.t("settings.extensions.skill.import.method.zip") },
    { value: "git", label: language.t("settings.extensions.skill.import.method.git") },
  ])

  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))

  const clear = () => {
    setSource(undefined)
    setPreview(undefined)
    setSelected(new Set<string>())
    setError(undefined)
    setConfirming(false)
  }

  const choose = (next: Method) => {
    setMethod(next)
    clear()
    if (next === "folder") void chooseFolder()
    if (next === "file" || next === "zip") chooseArchive(next)
  }

  const inspect = async (next: Source) => {
    setSource(next)
    setPreview(undefined)
    setSelected(new Set<string>())
    setError(undefined)
    setBusy(true)

    try {
      const result = await sdk.api.skill.importPreview({ source: next, scope: scope(), ...location() })
      setPreview(result)
      // Conflicting skills are never pre-selected, so replacing always takes a deliberate action.
      setSelected(
        new Set(
          result.skills
            .filter((skill) => !skill.errors.length && !skill.conflict)
            .map((skill) => skill.name),
        ),
      )
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(false)
    }
  }

  function chooseArchive(kind: "file" | "zip") {
    const open = platform.openAttachmentPickerDialog
    if (!open) {
      setError(language.t("settings.extensions.skill.import.readOnlySource"))
      return
    }
    void open(
      {
        title: language.t(
          kind === "file"
            ? "settings.extensions.skill.import.chooseFile"
            : "settings.extensions.skill.import.chooseZip",
        ),
        multiple: false,
        extensions: [kind === "file" ? "md" : "zip"],
      },
      async (file) => {
        const path = platform.getPathForFile?.(file)
        if (path) await inspect({ type: kind, path })
      },
    )
  }

  async function chooseFolder() {
    if (platform.platform !== "desktop") {
      setError(language.t("settings.extensions.skill.import.readOnlySource"))
      return
    }
    const picked = await platform.openDirectoryPickerDialog({
      title: language.t("settings.extensions.skill.import.chooseFolder"),
      multiple: false,
    })
    const path = Array.isArray(picked) ? picked[0] : picked
    if (path) await inspect({ type: "folder", path })
  }

  const toggle = (name: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const selectScope = (next: "global" | "project") => {
    setScope(next)
    // Conflicts are computed against the destination, so a scope change invalidates the preview.
    setPreview(undefined)
    setSelected(new Set<string>())
  }

  const submit = async () => {
    if (!canImport()) return
    if (conflicts().length) {
      setConfirming(true)
      return
    }
    await install([])
  }

  const install = async (replace: readonly string[]) => {
    const current = source()
    if (!current) return
    setBusy(true)
    setError(undefined)

    try {
      // The import is recorded as a backend approval bound to this source, revision, scope and
      // selection, then spent by the install that follows.
      const requested = await sdk.api.skill.importApproval({
        source: current,
        scope: scope(),
        names: [...selected()],
        ...location(),
      })
      // The answer carries a signature only the protected surface can produce, over the exact record
      // and content the server inspected.
      const proof = await answerApproval(
        platform,
        {
          approvalID: requested.data.id,
          fingerprint: requested.data.fingerprint,
          target: requested.data.request.target,
        },
        () => sdk.api["server.extension"].approval.cancel({ approvalID: requested.data.id, ...location() }),
      )

      if (proof === undefined) return
      await sdk.api["server.extension"].approval.decide({
        approvalID: requested.data.id,
        decision: "approve",
        ...(proof === "unsigned" ? {} : { proof }),
        ...location(),
      })
      await sdk.api.skill.importInstall({
        source: current,
        scope: scope(),
        names: [...selected()],
        replace: [...replace],
        approval: requested.data.id,
        ...location(),
      })
      await props.onImported()
      props.onClose()
    } catch (cause) {
      report(cause)
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  const difference = (skill: PreviewSkill) => {
    const before = new Set(skill.conflict?.installed?.files ?? [])
    const after = new Set(skill.files)
    return {
      added: [...after].filter((file) => !before.has(file)),
      removed: [...before].filter((file) => !after.has(file)),
    }
  }

  return (
    <SettingsDialog
      open
      onClose={props.onClose}
      maxWidth="lg"
      title={language.t("settings.extensions.skill.import.title")}
      description={language.t("settings.extensions.skill.import.description")}
      footer={
        <>
          <SettingsButton variant="ghost" disabled={busy()} onClick={props.onClose}>
            {language.t("common.cancel")}
          </SettingsButton>
          <SettingsButton variant="primary" disabled={!canImport()} loading={busy()} onClick={() => void submit()}>
            {conflicts().length
              ? language.t("settings.extensions.skill.import.action.replace")
              : language.t("settings.extensions.skill.import.action")}
          </SettingsButton>
        </>
      }
    >
      <div class="flex max-h-[62vh] flex-col gap-4 overflow-y-auto pe-1">
        <div class="grid grid-cols-2 gap-2">
          <For each={methods()}>
            {(item) => (
              <SettingsButton
                size="sm"
                variant={method() === item.value ? "primary" : "secondary"}
                onClick={() => choose(item.value)}
              >
                {item.label}
              </SettingsButton>
            )}
          </For>
        </div>

        <Show when={method() === "file" || method() === "folder" || method() === "zip"}>
          <div class="flex flex-col gap-1">            <Show when={source()}>
              <span class="text-11-regular text-settings-text-muted break-all">
                {language.t("settings.extensions.skill.import.source")}: {sourceLabel()}
              </span>
            </Show>
            <span class="text-11-regular text-settings-text-muted">
              {language.t("settings.extensions.skill.import.select")}
            </span>
          </div>
        </Show>

        <Show when={method() === "git"}>
          <div class="flex flex-col gap-2">
            <label class="flex flex-col gap-1">
              <span class="text-11-medium text-settings-text-secondary">
                {language.t("settings.extensions.skill.import.gitUrl")}
              </span>
              <SettingsTextInput
                size="md"
                value={gitUrl()}
                placeholder={language.t("settings.extensions.skill.import.gitPlaceholder")}
                onInput={(event) => setGitUrl(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && gitUrl().trim()) void inspect({ type: "git", url: gitUrl().trim() })
                }}
              />
            </label>
            <div class="flex items-center gap-2">
              <SettingsButton
                size="sm"
                variant="secondary"
                disabled={!gitUrl().trim() || busy()}
                onClick={() => void inspect({ type: "git", url: gitUrl().trim() })}
              >
                {language.t("settings.extensions.skill.import.inspect")}
              </SettingsButton>
              <span class="text-11-regular text-settings-text-muted">
                {language.t("settings.extensions.skill.import.select")}
              </span>
            </div>
          </div>
        </Show>

        <div class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.extensions.skill.import.scope")}
          </span>
          <Show
            when={!props.scopeLocked}
            fallback={
              <span class="text-11-regular text-settings-text-secondary break-all">
                {language.t("settings.extensions.skill.scope.project")} ·{" "}
                {props.projects.find((project) => project.directory === directory())?.name ?? directory()}
              </span>
            }
          >
            <SettingsSelect
              options={[
                { value: "global" as const, label: language.t("settings.extensions.skill.scope.global") },
                { value: "project" as const, label: language.t("settings.extensions.skill.scope.project") },
              ]}
              current={scope()}
              onSelect={(value) => selectScope(value)}
            />
            <Show when={scope() === "project"}>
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
                  onSelect={(value) => {
                    setDirectory(value)
                    setPreview(undefined)
                    setSelected(new Set<string>())
                  }}
                />
              </Show>
            </Show>
          </Show>
          <span class="text-11-regular text-settings-text-muted">
            {language.t(
              scope() === "project"
                ? "settings.extensions.skill.scope.projectHint"
                : "settings.extensions.skill.scope.globalHint",
            )}
          </span>
        </div>

        <Show when={preview()}>
          {(value) => (
            <div class="flex flex-col gap-2">
              <div class="flex flex-col gap-1">
                <span class="text-12-medium text-settings-text-primary">
                  {language.t("settings.extensions.skill.import.preview")}
                </span>
                <span class="text-11-regular text-settings-text-muted break-all">
                  {value().source.location}
                  <Show when={value().source.commit}>{(commit) => ` (${commit()})`}</Show>
                </span>
              </div>

              <Show
                when={value().skills.length > 0}
                fallback={
                  <div class="flex flex-col gap-1 py-2">
                    <span class="text-11-regular text-settings-text-muted">
                      {language.t("settings.extensions.skill.import.empty")}
                    </span>
                    <For each={value().warnings}>
                      {(warning) => <span class="text-11-regular text-settings-text-muted">{warning}</span>}
                    </For>
                  </div>
                }
              >
                <For each={value().skills}>
                  {(skill) => {
                    const diff = () => difference(skill)
                    const disabled = () => skill.errors.length > 0 || (!!skill.conflict && !skill.conflict.replaceable)

                    return (
                      <div class="flex flex-col gap-2 rounded-lg border border-settings-border-subtle p-3">
                        <label class="flex items-start gap-2">
                          <input
                            type="checkbox"
                            class="mt-0.5 accent-settings-action-primary"
                            checked={selected().has(skill.name)}
                            disabled={disabled()}
                            onChange={() => toggle(skill.name)}
                          />
                          <span class="flex min-w-0 flex-1 flex-col gap-1">
                            <span class="flex flex-wrap items-center gap-2">
                              <span class="text-12-medium text-settings-text-primary break-all">{skill.name}</span>
                              <Show when={skill.conflict}>
                                {(conflict) => (
                                  <SettingsBadge size="sm" variant="outline">
                                    {language.t(originKeys[conflict().kind])}
                                  </SettingsBadge>
                                )}
                              </Show>
                              <Show when={skill.errors.length === 0} fallback={
                                <SettingsBadge size="sm">{language.t("settings.extensions.skill.import.blocked")}</SettingsBadge>
                              }>
                                <SettingsBadge size="sm">{language.t("settings.extensions.skill.import.ready")}</SettingsBadge>
                              </Show>
                            </span>
                            <Show when={skill.description}>
                              {(description) => (
                                <span class="text-11-regular text-settings-text-muted break-words">{description()}</span>
                              )}
                            </Show>
                          </span>
                        </label>

                        <For each={skill.errors}>
                          {(message) => (
                            <p role="alert" class="text-11-regular text-settings-state-error break-words">
                              {message}
                            </p>
                          )}
                        </For>

                        <Show when={skill.references.length > 0}>
                          <p class="text-11-regular text-settings-state-warning break-words">
                            {language.t("settings.extensions.skill.import.references", {
                              files: skill.references.join(", "),
                            })}
                          </p>
                        </Show>

                        <For each={skill.warnings.filter((warning) => !warning.includes("references files"))}>
                          {(warning) => (
                            <p class="text-11-regular text-settings-text-muted break-words">{warning}</p>
                          )}
                        </For>

                        <Show when={skill.conflict}>
                          {(conflict) => (
                            <div class="flex flex-col gap-1 rounded-md bg-settings-surface-elevated p-2">
                              <span class="text-11-regular text-settings-text-secondary break-words">
                                {language.t("settings.extensions.skill.import.conflict", { name: skill.name })}
                              </span>
                              <Show
                                when={conflict().replaceable}
                                fallback={
                                  <span class="text-11-regular text-settings-state-error">
                                    {language.t("settings.extensions.skill.import.conflict.readOnly")}
                                  </span>
                                }
                              >
                                <span class="text-11-regular text-settings-text-muted">
                                  {language.t("settings.extensions.skill.import.conflict.note")}
                                </span>
                              </Show>
                              <Show when={conflict().installed}>
                                {(installed) => (
                                  <div class="flex flex-col gap-1 text-11-regular text-settings-text-muted">
                                    <span>
                                      {language.t("settings.extensions.skill.import.conflict.installed")} ·{" "}
                                      {language.t("settings.extensions.skill.import.conflict.incoming")}
                                    </span>
                                    <span>
                                      {conflict().installed?.description ?? skill.description ?? ""}
                                    </span>
                                    <Show when={diff().added.length > 0}>
                                      <span class="break-words">
                                        {language.t("settings.extensions.skill.import.conflict.added", {
                                          files: diff().added.join(", "),
                                        })}
                                      </span>
                                    </Show>
                                    <Show when={diff().removed.length > 0}>
                                      <span class="break-words">
                                        {language.t("settings.extensions.skill.import.conflict.removed", {
                                          files: diff().removed.join(", "),
                                        })}
                                      </span>
                                    </Show>
                                    <Show when={installed().content.trim() === skill.content.trim()}>
                                      <span>{language.t("settings.extensions.skill.import.conflict.identical")}</span>
                                    </Show>
                                  </div>
                                )}
                              </Show>
                            </div>
                          )}
                        </Show>

                        <details class="rounded-md border border-settings-border-subtle">
                          <summary class="cursor-pointer px-2 py-1 text-11-medium text-settings-text-secondary">
                            {language.t("settings.extensions.skill.import.files")} ({skill.files.length})
                          </summary>
                          <ul class="flex flex-col gap-0.5 px-3 pb-2 font-mono text-10-regular text-settings-text-muted">
                            <For each={skill.files}>{(file) => <li class="break-all">{file}</li>}</For>
                          </ul>
                        </details>

                        <details class="rounded-md border border-settings-border-subtle">
                          <summary class="cursor-pointer px-2 py-1 text-11-medium text-settings-text-secondary">
                            {language.t("settings.extensions.skill.import.instructions")}
                          </summary>
                          <pre class="max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 pb-2 font-mono text-10-regular leading-relaxed text-settings-text-muted">
                            {skill.content}
                          </pre>
                        </details>
                      </div>
                    )
                  }}
                </For>
              </Show>
            </div>
          )}
        </Show>

        <Show when={error()}>
          {(message) => (
            <p role="alert" class="text-11-regular text-settings-state-error break-words">
              {message()}
            </p>
          )}
        </Show>
      </div>

      <Show when={confirming()}>
        <SettingsDialog
          open
          maxWidth="sm"
          onClose={() => setConfirming(false)}
          title={language.t("settings.extensions.skill.import.confirm.title", {
            name: conflicts().map((skill) => skill.name).join(", "),
          })}
          description={language.t("settings.extensions.skill.import.confirm.description")}
          footer={
            <>
              <SettingsButton variant="ghost" disabled={busy()} onClick={() => setConfirming(false)}>
                {language.t("common.cancel")}
              </SettingsButton>
              <SettingsButton
                variant="danger"
                loading={busy()}
                onClick={() => void install(conflicts().map((skill) => skill.name))}
              >
                {language.t("settings.extensions.skill.import.action.replace")}
              </SettingsButton>
            </>
          }
        >
          <div class="flex flex-col gap-2">
            <For each={conflicts()}>
              {(skill) => (
                <div class="flex flex-col gap-1 rounded-md bg-settings-surface-elevated p-2">
                  <span class="text-11-medium text-settings-text-primary break-all">{skill.name}</span>
                  <span class="text-11-regular text-settings-text-muted break-all">
                    {skill.conflict?.location}
                  </span>
                  <span class="text-11-regular text-settings-text-muted">
                    {language.t("settings.extensions.skill.import.conflict.added", {
                      files: difference(skill).added.join(", ") || "—",
                    })}
                  </span>
                  <span class="text-11-regular text-settings-text-muted">
                    {language.t("settings.extensions.skill.import.conflict.removed", {
                      files: difference(skill).removed.join(", ") || "—",
                    })}
                  </span>
                </div>
              )}
            </For>
          </div>
        </SettingsDialog>
      </Show>

      <Show when={!desktop()}>
        <p class="text-11-regular text-settings-text-muted">
          {language.t("settings.extensions.skill.import.readOnlySource")}
        </p>
      </Show>
    </SettingsDialog>
  )
}
