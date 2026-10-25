import type { Component, JSX } from "solid-js"
import "@/settings/settings.css"

export const SettingsList: Component<{
  children: JSX.Element
  variant?: "catalog"
  layout?: "cards"
  class?: string
}> = (props) => {
  return (
    <div
      data-component="settings-list"
      data-variant={props.variant}
      data-layout={props.layout}
      class={props.class}
    >
      {props.children}
    </div>
  )
}


