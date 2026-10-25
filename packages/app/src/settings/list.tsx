import type { Component, JSX } from "solid-js"
import "@/settings/settings.css"

export const SettingsList: Component<{ children: JSX.Element; variant?: "catalog"; layout?: "cards" }> = (props) => {
  return (
    <div data-component="settings-list" data-variant={props.variant} data-layout={props.layout}>
      {props.children}
    </div>
  )
}

