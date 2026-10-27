import { Switch } from "@openbots/ui/switch"
import { useExtension } from "../sdk"
import type Review from "./index"

/** The narrow-screen diff wrap row of the host's General settings section, in the host's settings row markup. */
export default function WrapLinesRow() {
  const ctx = useExtension<typeof Review>()
  const mobileDiff = ctx.stores.mobileDiff

  return (
    <div data-component="settings-row">
      <div
        data-slot="settings-row-icon"
        class="settings-icon-badge settings-icon-badge--teal"
      >
        <svg
          role="img"
          aria-hidden="true"
          fill="none"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="shrink-0"
        >
          <line x1="3" x2="21" y1="6" y2="6" />
          <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
          <polyline points="16 16 14 18 16 20" />
          <line x1="3" x2="10" y1="18" y2="18" />
        </svg>
      </div>
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title">{ctx.t("settings.wrapLines.title")}</div>
        <div data-slot="settings-row-description">{ctx.t("settings.wrapLines.description")}</div>
      </div>
      <div data-slot="settings-row-control">
        <div data-action="settings-mobile-diff-wrap">
          <Switch
            aria-label={ctx.t("settings.wrapLines.title")}
            checked={mobileDiff.value.wrap}
            onChange={(checked) =>
              mobileDiff.update((draft) => {
                draft.wrap = checked
              })
            }
            hideLabel
          >
            {ctx.t("settings.wrapLines.title")}
          </Switch>
        </div>
      </div>
    </div>
  )
}
