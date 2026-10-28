import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { Menu } from "@openbots/ui/menu"
import type { IntegrationMethod } from "@openbots/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { type Component, For, Show } from "solid-js"

/**
 * Connect control for a provider card. Only methods the integration actually exposes (plus a
 * detected CLI adapter) become actions; unsupported connection methods are never rendered.
 */
export const ProviderConnectMenu: Component<{
  methods: IntegrationMethod[]
  cliAvailable: boolean
  cliLoading: boolean
  onKey: () => void
  onAccount: () => void
  onCli: () => void
}> = (props) => {
  const language = useLanguage()
  const key = () => props.methods.length === 0 || props.methods.some((method) => method.type === "key")
  const oauth = () => props.methods.filter((method) => method.type === "oauth")
  const actionable = () => props.cliAvailable || key() || oauth().length > 0

  return (
    <Show
      when={actionable()}
      fallback={
        <Button
          size="large"
          variant="outline"
          class="settings-provider-connect"
          icon="plug"
          onClick={props.onKey}
        >
          {language.t("common.connect")}
        </Button>
      }
    >
      <Menu placement="bottom-end" gutter={6}>
      <Menu.Trigger as={Button} size="large" variant="outline" class="settings-provider-connect">
        <Icon name="plug" size="small" />
        <span>{language.t("common.connect")}</span>
        <Icon name="chevron-down" size="small" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content class="settings-provider-method-menu">
          <Show when={props.cliAvailable}>
            <Menu.Item disabled={props.cliLoading} onSelect={props.onCli}>
              <Icon name="terminal" size="small" class="shrink-0" />
              {language.t("settings.providers.connect.cli")}
            </Menu.Item>
          </Show>
          <Show when={key()}>
            <Menu.Item onSelect={props.onKey}>
              <Icon name="key-round" size="small" class="shrink-0" />
              {language.t("settings.providers.connect.apiKey")}
            </Menu.Item>
          </Show>
          <For each={oauth()}>
            {(method) => (
              <Menu.Item onSelect={props.onAccount}>
                <Icon name="providers" size="small" class="shrink-0" />
                {method.label || language.t("settings.providers.connect.account")}
              </Menu.Item>
            )}
          </For>
        </Menu.Content>
      </Menu.Portal>
      </Menu>
    </Show>
  )
}
