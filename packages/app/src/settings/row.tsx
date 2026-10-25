import type { Component, JSX } from "solid-js"
import { SettingsIcon } from "./components/SettingsIcon"
import type { IconName } from "@opencode/ui/icons/catalog"
import { Show } from "solid-js"
import "@/settings/settings.css"

export interface SettingsRowProps {
  title: string | JSX.Element
  description: string | JSX.Element
  icon?: IconName | (string & {})
  badge?: JSX.Element
  span?: "full" | "half"
  variant?: "caution" | "default"
  class?: string
  children: JSX.Element
}

export const SettingsRow: Component<SettingsRowProps> = (props) => {
  return (
    <div
      data-component="settings-row"
      data-span={props.span}
      data-variant={props.variant}
      class={props.class}
    >
      <Show when={props.icon}>
        {(iconName) => (
          <div data-slot="settings-row-icon">
            <SettingsIcon name={iconName()} size="normal" />
          </div>
        )}
      </Show>
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title-row" class="flex items-center gap-2">
          <div data-slot="settings-row-title">{props.title}</div>
          <Show when={props.badge}>{props.badge}</Show>
        </div>
        <div data-slot="settings-row-description">{props.description}</div>
      </div>
      <div data-slot="settings-row-control">{props.children}</div>
    </div>
  )
}
