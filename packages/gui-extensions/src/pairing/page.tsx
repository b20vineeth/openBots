import { useExtension } from "../sdk"
import type definition from "./index"

/**
 * The pairing settings page. Pairing is being redeveloped, so the page is a placeholder: it reads static copy and
 * starts no tunnel, code request, poll or transport.
 */
export default function PairingPage() {
  const ctx = useExtension<typeof definition>()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{ctx.t("title")}</h2>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <section class="settings-section" aria-label={ctx.t("title")}>
          <p class="text-12-regular text-v2-text-text-muted">{ctx.t("development")}</p>
        </section>
      </div>
    </>
  )
}
