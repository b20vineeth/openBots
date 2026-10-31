import type { JSX } from "solid-js"
// The pairing page renders inside the app's settings page, which brings these styles.
import "@/settings/settings.css"

/** Wraps the pairing page in the settings screen shell its host provides. */
export function PairingHost(props: { children: JSX.Element }) {
  return (
    <div class="settings-screen" style={{ "max-width": "820px", padding: "32px", margin: "0 auto" }}>
      {props.children}
    </div>
  )
}
