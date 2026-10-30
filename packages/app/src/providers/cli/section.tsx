import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import { SettingsList } from "@/settings/list"
import { type Component, For, Show } from "solid-js"
import { statusIconName, statusLabelKey, statusTone, type CliInfo } from "./presentation"
import type { CliProviders } from "./state"
import "./cli.css"

/**
 * Local CLI connections on the Providers page. Kept separate from provider credential rows so a
 * CLI login never reads as an API connection.
 */
export const CliProviderSection: Component<{
  cli: CliProviders
  onOpen: (info: CliInfo) => void
  onModels: (info: CliInfo) => void
}> = (props) => {
  const language = useLanguage()
  const dialog = useDialog()

  return (
    <div class="settings-section" data-component="cli-providers-section">
      <div class="settings-section-head">
        <h3 class="settings-section-title">{language.t("settings.providers.section.cli")}</h3>
        <Button
          size="small"
          variant="ghost"
          icon="plus"
          onClick={() =>
            void import("./create").then((module) =>
              dialog.show(() => <module.DialogCliCreate cli={props.cli} />),
            )
          }
        >
          {language.t("cli.custom.add")}
        </Button>
      </div>
      <Show when={props.cli.error()}>
        {(error) => (
          <p class="cli-alert" role="alert">
            <Icon name="alert-circle" size="small" />
            <span>{error()}</span>
          </p>
        )}
      </Show>
      <SettingsList variant="catalog">
        <Show
          when={props.cli.items().length > 0}
          fallback={
            <div class="settings-provider-empty">
              {language.t(props.cli.ready() ? "settings.providers.cli.empty" : "common.loading")}
            </div>
          }
        >
          <For each={props.cli.items()}>
            {(info) => (
              <div class="settings-provider-row" data-component="cli-provider-row" data-cli={info.id}>
                <div class="settings-provider-lead">
                  <ProviderBrandIcon provider={{ id: info.providerID, name: info.name }} />
                  <div class="settings-provider-copy">
                    <div class="settings-provider-main">
                      <span class="settings-provider-name truncate">{info.name}</span>
                      <Badge>{language.t("cli.badge")}</Badge>
                    </div>
                    <p class="settings-provider-description">
                      <span class="cli-row-executable">{info.executable}</span>
                      <Show when={info.version}>
                        {(version) => <span class="cli-row-version">{version()}</span>}
                      </Show>
                      <span
                        class="cli-status"
                        data-tone={statusTone(info.status)}
                        data-component="cli-row-status"
                      >
                        <Icon name={statusIconName(info.status)} size="small" />
                        {language.t(statusLabelKey(info.status))}
                      </span>
                    </p>
                  </div>
                </div>
                <div class="settings-provider-actions">
                  <Show when={info.status === "connected"}>
                    <Tooltip value={language.t("settings.providers.actions.viewModels")}>
                      <IconButton
                        variant="ghost-muted"
                        size="normal"
                        icon={<Icon name="layers" />}
                        aria-label={language.t("settings.providers.actions.viewModels")}
                        onClick={() => props.onModels(info)}
                      />
                    </Tooltip>
                    <Tooltip value={language.t("settings.providers.actions.manage", { provider: info.name })}>
                      <IconButton
                        variant="ghost-muted"
                        size="normal"
                        icon={<Icon name="settings-2" />}
                        aria-label={language.t("settings.providers.actions.manage", { provider: info.name })}
                        onClick={() => props.onOpen(info)}
                      />
                    </Tooltip>
                  </Show>
                  <Show when={info.status !== "connected"}>
                    <Button
                      size="normal"
                      variant="outline"
                      icon={info.installed ? "terminal" : "plug"}
                      onClick={() => props.onOpen(info)}
                    >
                      {language.t(info.installed ? "settings.providers.cli.connect" : "settings.providers.cli.learn")}
                    </Button>
                    <Tooltip value={language.t("cli.dialog.recheck")}>
                      <IconButton
                        variant="ghost-muted"
                        size="normal"
                        icon={<Icon name="refresh-cw" />}
                        aria-label={language.t("cli.dialog.recheck")}
                        disabled={props.cli.loading()}
                        onClick={() => void props.cli.refresh()}
                      />
                    </Tooltip>
                  </Show>
                </div>
              </div>
            )}
          </For>
        </Show>
      </SettingsList>
    </div>
  )
}
