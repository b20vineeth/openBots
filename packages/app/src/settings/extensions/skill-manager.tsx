import { For, Show, createSignal, type Component } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { ExternalLink } from "@/runtime/platform/external-link"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsList } from "@/settings/list"

type SkillRow = {
  name: string
  description?: string
  path: string
  content: string
}

/**
 * Skills are read from existing discovery; this screen shows what is installed and lets a person read
 * the SKILL.md before use. Installing, enabling, and uninstalling skills have no server API yet, so no
 * controls are offered for them.
 */
export const SkillManager: Component = () => {
  const language = useLanguage()
  const data = useData()
  const sdk = useServerSDK()
  const [viewing, setViewing] = createSignal<SkillRow>()
  const [refreshing, setRefreshing] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const skills = () => data.location.skill.list() ?? []

  async function refresh() {
    setRefreshing(true)
    setError(undefined)

    try {
      await data.location.skill.sync()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRefreshing(false)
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
            disabled={sdk.connection.status() !== "connected"}
            onClick={() => void refresh()}
          >
            Refresh
          </SettingsButton>
          <ExternalLink class="settings-extension-link text-13-regular" href="https://opencode.ai/v2/docs/skills">
            {language.t("settings.extensions.addSkills")}
          </ExternalLink>
        </div>
      </div>

      <Show when={error()}>
        <p role="alert" class="text-11-regular text-settings-state-error break-words">
          {error()}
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
            {(skill) => (
              <div class="settings-extension-row">
                <div class="settings-extension-lead">
                  <div class="settings-extension-icon-wrap">
                    <Icon name="post-skill" class="text-v2-icon-icon-base shrink-0" />
                  </div>
                  <div class="flex min-w-0 flex-col gap-1">
                    <span class="settings-extension-name truncate">{skill.name}</span>
                    <Show when={skill.description}>
                      {(description) => (
                        <span class="text-11-regular text-settings-text-muted break-words">{description()}</span>
                      )}
                    </Show>
                    <span class="settings-extension-path text-10-regular text-settings-text-muted break-all">
                      {skill.path}
                    </span>
                  </div>
                </div>
                <SettingsButton size="sm" variant="secondary" onClick={() => setViewing(skill)}>
                  View SKILL.md
                </SettingsButton>
              </div>
            )}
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
    </div>
  )
}
