import type { Component, ComponentProps, JSX } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { Show } from "solid-js"
import "@/settings/settings.css"

export interface SettingsRowProps {
  title: string | JSX.Element
  description: string | JSX.Element
  icon?: ComponentProps<typeof Icon>["name"]
  children: JSX.Element
}

export const SettingsRow: Component<SettingsRowProps> = (props) => {
  return (
    <div data-component="settings-row">
      <Show when={props.icon}>
        {(iconName) => (
          <div data-slot="settings-row-icon">
            <Icon name={iconName()} size="normal" />
          </div>
        )}
      </Show>
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title">{props.title}</div>
        <div data-slot="settings-row-description">{props.description}</div>
      </div>
      <div data-slot="settings-row-control">{props.children}</div>
    </div>
  )
}

