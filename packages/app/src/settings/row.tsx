import type { Component, JSX } from "solid-js"
import { SettingsIcon } from "./components/SettingsIcon"
import type { IconName } from "@openbots/ui/icons/catalog"
import { Show } from "solid-js"
import "@/settings/settings.css"

export interface SettingsRowProps {
  title: string | JSX.Element
  description: string | JSX.Element
  icon?: IconName | JSX.Element | (string & {})
  category?: string | JSX.Element
  badge?: JSX.Element
  warning?: JSX.Element
  footer?: JSX.Element
  span?: "full" | "half"
  variant?: "caution" | "default"
  class?: string
  children: JSX.Element
}

export const SettingsRow: Component<SettingsRowProps> = (props) => {
  const isStringIcon = () => typeof props.icon === "string"
  const isCustomIcon = () => !!props.icon && typeof props.icon !== "string"

  return (
    <div
      data-component="settings-row"
      data-span={props.span}
      data-variant={props.variant}
      class={props.class}
    >
      <Show when={props.category} fallback={
        <>
          <Show when={isStringIcon()}>
            <div data-slot="settings-row-icon">
              <SettingsIcon name={props.icon as any} size="normal" />
            </div>
          </Show>
          <Show when={isCustomIcon()}>
            {props.icon as JSX.Element}
          </Show>
        </>
      }>
        <div data-slot="settings-row-kicker">
          <Show when={isStringIcon()}>
            <div data-slot="settings-row-icon">
              <SettingsIcon name={props.icon as any} size="normal" />
            </div>
          </Show>
          <Show when={isCustomIcon()}>
            {props.icon as JSX.Element}
          </Show>
          <Show when={props.category}>
            <div data-slot="settings-row-category">{props.category}</div>
          </Show>
        </div>
      </Show>
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title-row" class="flex items-center gap-2">
          <div data-slot="settings-row-title">{props.title}</div>
          <Show when={props.badge}>{props.badge}</Show>
        </div>
        <div data-slot="settings-row-description">{props.description}</div>
      </div>
      <Show when={props.warning}>
        <div data-slot="settings-row-warning">{props.warning}</div>
      </Show>
      <div data-slot="settings-row-control">{props.children}</div>
      <Show when={props.footer}>
        <div data-slot="settings-row-footer">{props.footer}</div>
      </Show>
    </div>
  )
}
